// State transitions of a questionnaire. Every function is pure: it returns a new questionnaire or a
// refusal with a reason and never mutates its input. Time, nonce and device data are arguments
// (gathered by the io layer), so sealing is deterministic and testable.
import { describeCondition } from './conditions';
import { dateOrderProblems, type DateOrderProblem } from './dateOrder';
import { canonicalize } from './jcs';
import { Decoder } from './decode';
import { quotedValue } from './display';
import {
  activeInfoBlocks,
  fieldStates,
  fieldsById,
  fieldsOfRole,
  infoBlocksOfRole,
  initialData,
  missingRequired,
  noticeHash,
  ownerOfField,
  proposedAsToday,
  roleLabel,
  roleOf,
  sealableData,
  takenOverValue,
  visibility,
  signerName,
  triggerRoleOf,
  typedNameIsPlausible,
  TYPED_NAME_MAX,
} from './form';
import type { RegisteredForm } from './formRegistry';
import { SHA256_HEX } from './hash';
import type { IssueCode } from './issues';
import { mergeHashOf } from './mergeRecord';
import type {
  FieldDefinition,
  FieldId,
  FieldValue,
  FormDefinition,
  Part,
  PresetSource,
  Questionnaire,
  Receipt,
  ReceivedPart,
  RoleId,
  SealPayload,
  SealSignature,
  SystemNote,
} from './model';
import { CANON_VERSION, normalizeFieldValue, normalizeText } from './normalize';
import { isUnanswered } from './payrollTable';
import {
  FORMAT,
  FORMAT_VERSION,
  QUESTIONNAIRE_ID,
  decodeReceipt,
  decodeReceivedPart,
  decodeSystemNote,
} from './questionnaireFile';
import { NONCE_PATTERN, SEAL_SCHEMA, contentHashOf, fieldHashesOf, strokesHashOf } from './seal';
import { decodeStrokes, signatureShapeProblem } from './strokes';
import { sameInstant } from './time';
import { describeValidity, outsideValidity } from './validity';
import { activeExclusions } from './hints';

export type TransitionCode =
  | 'wrongForm'
  | 'unknownRole'
  | 'draftExists'
  | 'noDraft'
  | 'unknownField'
  | 'notOwnField'
  | 'invalidValue'
  | 'missingRequired'
  | 'noticeNotAcknowledged'
  | 'unknownNotice'
  | 'signatureRequired'
  | 'signatureNotAllowed'
  | 'invalidSignature'
  | 'invalidNonce'
  | 'invalidSystemNote'
  | 'invalidReceivedPart'
  | 'invalidReceipt'
  | 'unknownPart'
  | 'mustBindPart'
  | 'signerNameMissing'
  | 'fieldNotAvailable'
  | 'noSealedPart'
  | 'versionInUse'
  | 'alreadyAnswered'
  | 'notDeferred'
  | 'requiredStaysOpen'
  | 'fixedByOtherRole'
  | 'outsideValidity'
  | 'outOfScope'
  | 'dateOrder';

export const TRANSITION_MESSAGES: Readonly<Record<TransitionCode, string>> = {
  wrongForm: 'Die Formularversion passt nicht zu diesem Fragebogen.',
  unknownRole: 'Diese Rolle gibt es in diesem Formular nicht.',
  draftExists: 'Für diese Rolle gibt es bereits einen Entwurf.',
  noDraft: 'Für diese Rolle gibt es keinen Entwurf, der bearbeitet werden kann.',
  unknownField: 'Dieses Feld gibt es in diesem Formular nicht.',
  notOwnField: 'Dieses Feld füllt eine andere Rolle aus.',
  invalidValue: 'Ein Wert ist ungültig.',
  missingRequired: 'Es fehlen Pflichtangaben.',
  noticeNotAcknowledged: 'Es wurden nicht alle Hinweise zur Kenntnis genommen.',
  unknownNotice: 'Dieser Hinweis gehört nicht zu dieser Rolle.',
  signatureRequired: 'Für diese Rolle ist eine Unterschrift erforderlich.',
  signatureNotAllowed: 'Für diese Rolle ist keine Unterschrift vorgesehen.',
  invalidSignature: 'Die Unterschrift ist leer oder ungültig.',
  invalidNonce: 'Interner Fehler: Die Zufallszahl für das Siegel ist ungültig.',
  invalidSystemNote: 'Interner Fehler: Der Systemvermerk ist unvollständig oder widersprüchlich.',
  invalidReceivedPart: 'Ein Eingangsvermerk ist ungültig.',
  invalidReceipt: 'Der Eingangsvermerk ist ungültig.',
  unknownPart: 'Der Eingangsvermerk verweist auf einen Teil, der nicht vorliegt.',
  mustBindPart:
    'Ihre Unterschrift bestätigt auch den abgeschlossenen Teil der genannten Rolle. Dieser Teil fehlt noch oder ist nicht verknüpft; bitte zuerst dort abschließen.',
  signerNameMissing: 'Der Name der unterschreibenden Person fehlt.',
  fieldNotAvailable:
    'Dieses Feld kann erst ausgefüllt werden, wenn seine Voraussetzung erfüllt ist.',
  noSealedPart: 'Für diese Rolle gibt es keine abgeschlossene Fassung.',
  versionInUse:
    'Diese Fassung wurde bereits weitergegeben oder bestätigt. Eine Änderung wird als neue Fassung unterschrieben.',
  alreadyAnswered:
    'Diese Frage ist schon beantwortet. Zum Zurückstellen bitte zuerst die Antwort löschen.',
  notDeferred: 'Diese Frage ist nicht übersprungen.',
  requiredStaysOpen:
    'Diese Angabe ist Pflicht und kann nicht leer bleiben. Bitte beantworten Sie die Frage vor dem Abschluss.',
  fixedByOtherRole:
    'Diese Angabe hat eine andere Rolle in ihrem abgeschlossenen Teil festgelegt; sie wird von dort übernommen.',
  outsideValidity:
    'Der Stichtag liegt außerhalb der Gültigkeit dieser Formularfassung; so lässt sich nicht abschließen.',
  outOfScope:
    'Für diesen Sonderfall ist der Fragebogen nicht gedacht. Abschließen und Weitergeben sind gesperrt; bitte bei der Stelle nachfragen, die den Fragebogen bekommt.',
  dateOrder: 'Zwei Daten passen nicht zueinander.',
};

/** detail of a refused `dateOrder`: field, relation, other field, its date — one problem. */
function dateOrderDetail(problem: DateOrderProblem): string[] {
  return [problem.fieldId, problem.relation, problem.other, problem.otherValue];
}

export type Transition =
  | { ok: true; questionnaire: Questionnaire; warnings: readonly IssueCode[] }
  | { ok: false; code: TransitionCode; detail: readonly string[] };

function done(questionnaire: Questionnaire, warnings: readonly IssueCode[] = []): Transition {
  return { ok: true, questionnaire, warnings };
}

function refuse(code: TransitionCode, detail: readonly string[] = []): Transition {
  return { ok: false, code, detail };
}

export type SignatureInput =
  { method: 'drawn'; strokes: string } | { method: 'typed'; name: string };

export interface SealInput {
  /** 128-bit random value, lower-case hex (from crypto.getRandomValues in the io layer). */
  nonce: string;
  systemNote: SystemNote;
  /** Ids of the role's notices the person confirmed (read, or handed out on paper). */
  acknowledged: readonly string[];
  signature?: SignatureInput;
  /** Parts of other roles this station had received, with their receipt times. */
  receivedParts?: readonly ReceivedPart[];
}

export function createQuestionnaire(questionnaireId: string, form: RegisteredForm): Questionnaire {
  if (!QUESTIONNAIRE_ID.test(questionnaireId)) {
    throw new RangeError(`Not a lower-case UUID v4: ${questionnaireId}`);
  }
  const { definition, definitionHash } = form;
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    questionnaireId,
    form: { id: definition.id, version: definition.version, definitionHash },
    parts: {},
    receipts: [],
  };
}

export function versionsOf(questionnaire: Questionnaire, role: RoleId): readonly Part[] {
  return questionnaire.parts[role] ?? [];
}

export function currentPart(questionnaire: Questionnaire, role: RoleId): Part | undefined {
  return versionsOf(questionnaire, role).at(-1);
}

/** The latest sealed or signed version of a role. */
export function latestSealed(questionnaire: Questionnaire, role: RoleId): Part | undefined {
  return versionsOf(questionnaire, role)
    .filter((part) => part.seal !== undefined)
    .at(-1);
}

function withVersions(questionnaire: Questionnaire, role: RoleId, versions: Part[]): Questionnaire {
  const parts = { ...questionnaire.parts };
  if (versions.length === 0) Reflect.deleteProperty(parts, role);
  else parts[role] = versions;
  return withMergeHash(questionnaire, { ...questionnaire, parts });
}

/**
 * A merged file stays valid through the app's own transitions (audit 2026-11-14, Tobias: renew the
 * hash): a station that continues it changes the parts, so the merge hash is computed anew — but
 * only where it held before, so a record altered outside the app stays reported as altered. The
 * hash carries no secret; anyone could renew it, the app just does not repair a broken one.
 */
function withMergeHash(before: Questionnaire, after: Questionnaire): Questionnaire {
  if (after.mergeRecord === undefined || before.mergeHash !== mergeHashOf(before)) return after;
  return { ...after, mergeHash: mergeHashOf(after) };
}

function matchesForm(questionnaire: Questionnaire, form: RegisteredForm): boolean {
  return questionnaire.form.definitionHash === form.definitionHash;
}

/**
 * What a sealed version hands to the draft that follows it: every answer but a day proposed as
 * today — the old date of signing would stand in what is signed anew (audit 2026-12-24).
 */
function answersOf(part: Part, form: RegisteredForm): Part['data'] {
  const data = { ...part.data };
  for (const field of fieldsOfRole(form.definition, part.role)) {
    if (proposedAsToday(field)) Reflect.deleteProperty(data, field.id);
  }
  return data;
}

/**
 * Opens a draft for the role. The first version starts with the form's preselected answers; after
 * an earlier seal the draft starts from that version's answers (new version, `answersOf`).
 */
export function startPart(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
): Transition {
  if (!matchesForm(questionnaire, form)) return refuse('wrongForm');
  if (!roleOf(form.definition, role)) return refuse('unknownRole', [role]);
  if (currentPart(questionnaire, role)?.status === 'draft') return refuse('draftExists', [role]);
  const previous = latestSealed(questionnaire, role);
  // What the role signed are answers, every one; the first version starts with the form's
  // preselections, marked as such (Part.preset).
  const data = previous ? answersOf(previous, form) : initialData(form.definition, role);
  const preset = previous ? {} : Object.fromEntries(Object.keys(data).map((id) => [id, 'initial']));
  const draft = withPreset(
    { role, status: 'draft', data },
    preset as Record<FieldId, PresetSource>,
  );
  return done(withVersions(questionnaire, role, [...versionsOf(questionnaire, role), draft]));
}

/** Where the app's preselection in the role's draft came from; undefined for an answer. */
export function presetOf(part: Part | undefined, fieldId: FieldId): PresetSource | undefined {
  return part?.status === 'draft' &&
    part.preset !== undefined &&
    Object.hasOwn(part.preset, fieldId)
    ? part.preset[fieldId]
    : undefined;
}

/**
 * Marks a value the app put into the role's draft as a preselection (Part.preset) — e.g. after
 * filling it from the master-data link through setValue. Without a draft or a value nothing
 * changes.
 */
export function markPreset(
  questionnaire: Questionnaire,
  role: RoleId,
  fieldId: FieldId,
  source: PresetSource,
): Questionnaire {
  const draft = currentPart(questionnaire, role);
  if (draft?.status !== 'draft' || (draft.data[fieldId] ?? null) === null) return questionnaire;
  if (presetOf(draft, fieldId) === source) return questionnaire;
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = withPreset(draft, { ...draft.preset, [fieldId]: source });
  return withVersions(questionnaire, role, versions);
}

/**
 * Takes a preselection back: the field returns to the form's own preselection, or to never
 * answered. Refused for an answer — only the app's own value may go (e.g. the link value of a case
 * that no longer holds).
 */
export function resetPreset(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
  fieldId: FieldId,
): Transition {
  if (!matchesForm(questionnaire, form)) return refuse('wrongForm');
  const draft = currentPart(questionnaire, role);
  if (draft?.status !== 'draft') return refuse('noDraft', [role]);
  if (presetOf(draft, fieldId) === undefined) return refuse('alreadyAnswered', [fieldId]);
  const initial = fieldsOfRole(form.definition, role).find((f) => f.id === fieldId)?.initial;
  const data = { ...draft.data };
  const preset = { ...draft.preset };
  if (initial === undefined) {
    Reflect.deleteProperty(data, fieldId);
    Reflect.deleteProperty(preset, fieldId);
  } else {
    data[fieldId] = initial;
    preset[fieldId] = 'initial';
  }
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = withPreset({ ...draft, data }, preset);
  return done(withVersions(questionnaire, role, versions));
}

/** Makes the app's preselection an answer as it stands (e.g. another file gives the same answer). */
export function endPreset(
  questionnaire: Questionnaire,
  role: RoleId,
  fieldId: FieldId,
): Questionnaire {
  const draft = currentPart(questionnaire, role);
  if (presetOf(draft, fieldId) === undefined || !draft) return questionnaire;
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = withoutPreset(draft, fieldId);
  return withVersions(questionnaire, role, versions);
}

function withPreset(part: Part, preset: Readonly<Record<FieldId, PresetSource>>): Part {
  const copy: Part = { ...part };
  Reflect.deleteProperty(copy, 'preset');
  return Object.keys(preset).length === 0 ? copy : { ...copy, preset: { ...preset } };
}

/** The draft's marks without the field's — once a person changed or cleared its value. */
function withoutPreset(part: Part, fieldId: FieldId): Part {
  if (part.preset === undefined || !Object.hasOwn(part.preset, fieldId)) return part;
  const preset = { ...part.preset };
  Reflect.deleteProperty(preset, fieldId);
  return withPreset(part, preset);
}

/** Normalises and stores one value in the role's draft. */
export function setValue(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
  fieldId: FieldId,
  raw: unknown,
): Transition {
  if (!matchesForm(questionnaire, form)) return refuse('wrongForm');
  const draft = currentPart(questionnaire, role);
  if (draft?.status !== 'draft') return refuse('noDraft', [role]);
  const field = form.definition.sections
    .flatMap((section) => section.fields)
    .find((candidate) => candidate.id === fieldId);
  if (!field) return refuse('unknownField', [fieldId]);
  if (field.role !== role) return refuse('notOwnField', [fieldId]);
  const value = normalizeFieldValue(field, raw);
  if (!value.ok) return refuse('invalidValue', [fieldId, value.issue]);
  const fixed = fixedByOtherRoles(questionnaire, form.definition, role).get(fieldId);
  if (fixed && !sameValue(fixed.value, value.value)) {
    return refuse('fixedByOtherRole', [fieldId, fixed.from]);
  }
  // Input is only possible once the field's precondition holds; clearing is always allowed.
  // Without a condition of its own it is always available: a takeover sets hundreds of fields.
  const always = field.showIf === undefined && field.fromRole?.onlyTaken !== true;
  if (
    value.value !== null &&
    !always &&
    visibility(form.definition, role, draft.data).get(fieldId) !== true
  ) {
    const condition = field.showIf;
    const reason = condition
      ? `erst wenn ${describeCondition(condition, fieldsById(form.definition))}`
      : '';
    return refuse('fieldNotAvailable', [fieldId, reason]);
  }
  // A value that differs from the app's preselection (also an empty one) is an answer now; the
  // same value again leaves it a preselection, as "Weiter" without a change does.
  const before = draft.data[fieldId];
  const answered =
    before === undefined || !sameValue(before, value.value) ? withoutPreset(draft, fieldId) : draft;
  const updated: Part = { ...answered, data: { ...draft.data, [fieldId]: value.value } };
  // The second of two ordered dates is refused on the wrong side; moving the first one is allowed
  // and caught by the summary and the seal.
  const [misordered] = dateOrderProblems(form.definition, role, updated.data, fieldId);
  if (misordered) return refuse('dateOrder', dateOrderDetail(misordered));
  const versions = [...versionsOf(questionnaire, role)];
  // An answer ends "Vorerst überspringen"; clearing a field keeps the mark.
  versions[versions.length - 1] =
    value.value === null
      ? updated
      : withDeferred(
          updated,
          (draft.deferred ?? []).filter((id) => id !== fieldId),
        );
  const outside =
    fieldId === form.definition.validity?.field &&
    outsideValidity(form.definition, role, updated.data) !== undefined;
  return done(
    withVersions(questionnaire, role, versions),
    outside ? [...value.warnings, 'validity.outside'] : value.warnings,
  );
}

function sameValue(a: FieldValue, b: FieldValue): boolean {
  return canonicalize(a) === canonicalize(b);
}

/**
 * Answers another role decided (`FieldDefinition.fromRole`): the value in that role's latest
 * sealed part, where it holds one. They are copied into this role's own data, so a seal still
 * covers only the role's own data and verification stays independent of the other part.
 */
export function fixedByOtherRoles(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  role: RoleId,
): ReadonlyMap<FieldId, { value: FieldValue; from: RoleId }> {
  const found = new Map<FieldId, { value: FieldValue; from: RoleId }>();
  for (const field of fieldsOfRole(definition, role)) {
    if (!field.fromRole || field.fromRole.changeable === true) continue;
    const { role: from, field: source } = field.fromRole;
    const value =
      takenOverValue(field.fromRole, latestSealed(questionnaire, from)?.data[source]) ?? null;
    if (value !== null) found.set(field.id, { value, from });
  }
  return found;
}

/**
 * Copies what other roles decide or propose (fromRole) into the role's draft, as the latest sealed
 * part of that role says, and ends "Vorerst überspringen" on them. A copy is marked as such
 * (Part.preset `otherRole`) and follows its source while nobody changes it: a newer value replaces
 * it, a value the source no longer gives takes it out again (`withdrawn`) — so a role that took
 * its seal back and changed its answer leaves no stale copy behind. A decision (fixed) replaces
 * an own answer too (`replaced`); a proposal never touches an answer, even one left empty on
 * purpose. Without a draft nothing changes.
 */
export function adoptFromOtherRoles(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
): { questionnaire: Questionnaire; adopted: FieldId[]; replaced: FieldId[]; withdrawn: FieldId[] } {
  const draft = currentPart(questionnaire, role);
  const unchanged = { questionnaire, adopted: [], replaced: [], withdrawn: [] };
  if (!matchesForm(questionnaire, form) || draft?.status !== 'draft') return unchanged;
  const adopted: FieldId[] = [];
  const replaced: FieldId[] = [];
  const withdrawn: FieldId[] = [];
  const data = { ...draft.data };
  const preset = { ...draft.preset };
  for (const field of fieldsOfRole(form.definition, role)) {
    if (!field.fromRole) continue;
    const { id } = field;
    const source = takenOverValue(
      field.fromRole,
      latestSealed(questionnaire, field.fromRole.role)?.data[field.fromRole.field],
    );
    const before = data[id];
    const copy = preset[id] === 'otherRole';
    if (source === undefined || source === null) {
      // A never asked field holds nothing but what was taken over — also in a new version, which
      // starts from the signed data without the marks.
      if (copy || (field.fromRole.onlyTaken === true && before !== undefined)) {
        Reflect.deleteProperty(data, id);
        Reflect.deleteProperty(preset, id);
        withdrawn.push(id);
      }
      continue;
    }
    if (before !== undefined && sameValue(before, source)) continue;
    if (field.fromRole.changeable === true && before !== undefined && !copy) continue;
    if (before !== undefined && before !== null) replaced.push(id);
    adopted.push(id);
    data[id] = source;
    preset[id] = 'otherRole';
  }
  if (adopted.length === 0 && withdrawn.length === 0) return unchanged;
  const updated = withDeferred(
    withPreset({ ...draft, data }, preset),
    (draft.deferred ?? []).filter((id) => !adopted.includes(id)),
  );
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = updated;
  return {
    questionnaire: withVersions(questionnaire, role, versions),
    adopted,
    replaced,
    withdrawn,
  };
}

/**
 * What an adoption changed in the role's draft, as the person reads it. `data`: the draft as it
 * stands now — a field changed again since is left out.
 */
export function adoptionNotes(
  adoption: ReturnType<typeof adoptFromOtherRoles>,
  definition: FormDefinition,
  role: RoleId,
  data: Part['data'] | undefined = currentPart(adoption.questionnaire, role)?.data,
): string[] {
  const fields = fieldsById(definition);
  const adopted = currentPart(adoption.questionnaire, role)?.data ?? {};
  const note = (id: FieldId, text: (field: FieldDefinition) => string): string[] => {
    const field = fields.get(id);
    return field && sameValue(data?.[id] ?? null, adopted[id] ?? null) ? [text(field)] : [];
  };
  return [
    ...adoption.replaced.flatMap((id) =>
      note(
        id,
        (field) =>
          `Aus dem abgeschlossenen Teil der anderen Station übernommen: „${field.label}“ ist jetzt „${quotedValue(field, adopted[id] ?? null)}“.`,
      ),
    ),
    ...adoption.withdrawn.flatMap((id) =>
      note(id, (field) => {
        const from = field.fromRole?.role;
        const label = from === undefined ? '' : roleLabel(definition, from);
        return `Der Teil „${label}“ gibt „${field.label}“ nicht mehr vor; die übernommene Angabe ist entfernt.`;
      }),
    ),
  ];
}

/**
 * The role's confirmed notices in its draft (see Part.acknowledged); without a draft nothing
 * changes — a sealed part carries its notices in the seal.
 */
export function withAcknowledged(
  questionnaire: Questionnaire,
  role: RoleId,
  ids: readonly string[],
): Questionnaire {
  const draft = currentPart(questionnaire, role);
  if (draft?.status !== 'draft') return questionnaire;
  const copy: Part = { ...draft };
  Reflect.deleteProperty(copy, 'acknowledged');
  const sorted = [...new Set(ids)].sort();
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = sorted.length === 0 ? copy : { ...copy, acknowledged: sorted };
  return withVersions(questionnaire, role, versions);
}

function withDeferred(part: Part, deferred: readonly FieldId[]): Part {
  const copy: Part = { ...part };
  Reflect.deleteProperty(copy, 'deferred');
  return deferred.length === 0 ? copy : { ...copy, deferred: [...deferred] };
}

/**
 * "Vorerst überspringen": puts an available, unanswered question of the role's draft back. The
 * interview moves on and lists it again before signing; a required question must still be
 * answered then. The mark lives in the draft only (it survives saving the interim state) and is
 * never sealed.
 */
export function deferQuestion(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
  fieldId: FieldId,
): Transition {
  if (!matchesForm(questionnaire, form)) return refuse('wrongForm');
  const draft = currentPart(questionnaire, role);
  if (draft?.status !== 'draft') return refuse('noDraft', [role]);
  const own = fieldsOfRole(form.definition, role);
  const field = own.find((candidate) => candidate.id === fieldId);
  if (!field) {
    return refuse(ownerOfField(form.definition, fieldId) ? 'notOwnField' : 'unknownField', [
      fieldId,
    ]);
  }
  if (visibility(form.definition, role, draft.data).get(fieldId) !== true) {
    return refuse('fieldNotAvailable', [fieldId]);
  }
  if (!isUnanswered(draft.data[fieldId])) return refuse('alreadyAnswered', [fieldId]);
  const marked = new Set([...(draft.deferred ?? []), fieldId]);
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = withDeferred(
    draft,
    own.map((candidate) => candidate.id).filter((id) => marked.has(id)),
  );
  return done(withVersions(questionnaire, role, versions));
}

/**
 * "Leer lassen" in the summary: ends the skip mark of a voluntary question, which then stays
 * unanswered and is no longer listed. A required question cannot stay empty (it keeps its mark).
 */
export function leaveQuestionEmpty(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
  fieldId: FieldId,
): Transition {
  if (!matchesForm(questionnaire, form)) return refuse('wrongForm');
  const draft = currentPart(questionnaire, role);
  if (draft?.status !== 'draft') return refuse('noDraft', [role]);
  if (!(draft.deferred ?? []).includes(fieldId)) return refuse('notDeferred', [fieldId]);
  if (fieldStates(form.definition, role, draft.data).get(fieldId)?.required === true) {
    return refuse('requiredStaysOpen', [fieldId]);
  }
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = withDeferred(
    draft,
    (draft.deferred ?? []).filter((id) => id !== fieldId),
  );
  return done(withVersions(questionnaire, role, versions));
}

/**
 * Withdraws the role's latest seal before it was passed on ("Unterschrift zurücknehmen"): the sealed
 * version becomes a draft again with its answers (`answersOf`), the old signature is dropped and no
 * version chain is created. Refused once anything relies on that version — another part's receipt note or a station's
 * receipt; a change must then be signed as a new version (startPart).
 */
export function reopenPart(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
): Transition {
  if (!matchesForm(questionnaire, form)) return refuse('wrongForm');
  if (!roleOf(form.definition, role)) return refuse('unknownRole', [role]);
  const versions = versionsOf(questionnaire, role);
  const last = versions.at(-1);
  if (!last) return refuse('noSealedPart', [role]);
  if (!last.seal) return refuse('draftExists', [role]);
  const hash = last.seal.contentHash;
  const users = [
    ...Object.entries(questionnaire.parts)
      .filter(
        ([other, parts]) =>
          other !== role &&
          parts.some((part) =>
            part.seal?.payload.receivedParts.some((received) => received.contentHash === hash),
          ),
      )
      .map(([other]) => other),
    ...questionnaire.receipts
      .filter((receipt) => receipt.parts.some((ref) => ref.contentHash === hash))
      .map((receipt) => receipt.station),
  ];
  if (users.length > 0) return refuse('versionInUse', users);
  const draft: Part = { role, status: 'draft', data: answersOf(last, form) };
  return done(withVersions(questionnaire, role, [...versions.slice(0, -1), draft]));
}

export function discardDraft(questionnaire: Questionnaire, role: RoleId): Transition {
  const versions = versionsOf(questionnaire, role);
  if (versions.at(-1)?.status !== 'draft') return refuse('noDraft', [role]);
  return done(withVersions(questionnaire, role, versions.slice(0, -1)));
}

/**
 * Completes the role's draft: hidden fields are dropped, every value must be valid and every
 * required visible field answered, all notices of the role acknowledged, and the signature must
 * fit the role (required / optional / none). With a signature the part becomes `signed`, without
 * one `sealed`. A re-seal becomes the next version and points to the previous one (`supersedes`).
 */
export function sealPart(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
  input: SealInput,
): Transition {
  const { definition } = form;
  if (!matchesForm(questionnaire, form)) return refuse('wrongForm');
  const roleDefinition = roleOf(definition, role);
  if (!roleDefinition) return refuse('unknownRole', [role]);
  const draft = currentPart(questionnaire, role);
  if (draft?.status !== 'draft') return refuse('noDraft', [role]);
  if (!NONCE_PATTERN.test(input.nonce)) return refuse('invalidNonce');

  const noteProblems = systemNoteProblems(input.systemNote);
  if (noteProblems.length > 0) return refuse('invalidSystemNote', noteProblems);

  if (roleDefinition.signature === 'required' && !input.signature)
    return refuse('signatureRequired');
  if (roleDefinition.signature === 'none' && input.signature) return refuse('signatureNotAllowed');
  const signature = input.signature && signatureOf(input.signature);
  if (typeof signature === 'string') return refuse('invalidSignature', [signature]);

  // A confirmed notice whose condition no longer holds is dropped like a hidden answer.
  const unknownNotices = input.acknowledged.filter(
    (id) => !infoBlocksOfRole(definition, role).some((b) => b.id === id),
  );
  if (unknownNotices.length > 0) return refuse('unknownNotice', unknownNotices);
  const notices = activeInfoBlocks(definition, role, draft.data);
  const unacknowledged = notices.filter((b) => !input.acknowledged.includes(b.id)).map((b) => b.id);
  if (unacknowledged.length > 0) return refuse('noticeNotAcknowledged', unacknowledged);

  const excluded = activeExclusions(questionnaire, definition);
  if (excluded.length > 0)
    return refuse(
      'outOfScope',
      excluded.map((e) => e.message),
    );
  const outside = outsideValidity(definition, role, draft.data);
  if (outside !== undefined) {
    return refuse('outsideValidity', [outside, describeValidity(definition) ?? '']);
  }
  const data = sealableData(definition, role, draft.data);
  const invalid = fieldsOfRole(definition, role)
    .filter((field) => Object.hasOwn(data, field.id))
    .filter((field) => {
      const value = data[field.id] ?? null;
      const checked = normalizeFieldValue(field, value);
      return !checked.ok || canonicalize(checked.value) !== canonicalize(value);
    })
    .map((field) => field.id);
  if (invalid.length > 0) return refuse('invalidValue', invalid);
  const [misordered] = dateOrderProblems(definition, role, draft.data);
  if (misordered) return refuse('dateOrder', dateOrderDetail(misordered));
  const missing = missingRequired(definition, role, data);
  if (missing.length > 0) return refuse('missingRequired', missing);

  const receivedParts = input.receivedParts ?? [];
  const receivedProblems = receivedPartProblems(receivedParts, role, form);
  if (receivedProblems.length > 0) return refuse('invalidReceivedPart', receivedProblems);

  // A conditional role (legal guardian) signs with its name and confirms exactly the current
  // sealed part of the role whose data triggers it.
  if (roleDefinition.requiredIf) {
    if (!signature) return refuse('signatureRequired');
    const triggerRole = triggerRoleOf(definition, roleDefinition.requiredIf);
    const trigger =
      triggerRole === undefined ? undefined : latestSealed(questionnaire, triggerRole);
    const bound = receivedParts.some(
      (part) => part.role === triggerRole && part.contentHash === trigger?.seal?.contentHash,
    );
    if (!trigger?.seal || !bound) return refuse('mustBindPart', [triggerRole ?? '?']);
    if (signerName(roleDefinition, data, signature.seal) === undefined) {
      return refuse('signerNameMissing');
    }
  }
  const warnings: IssueCode[] = [];
  const typedName = signature?.seal.method === 'typed' ? signature.seal.typedName : undefined;
  const nameField = roleDefinition.signerNameField;
  const statedName = nameField === undefined ? undefined : data[nameField];
  if (
    typedName !== undefined &&
    typeof statedName === 'string' &&
    !sameName(typedName, statedName)
  ) {
    warnings.push('signature.nameMismatch');
  }

  const previous = latestSealed(questionnaire, role)?.seal;
  const payload: SealPayload = {
    schema: SEAL_SCHEMA,
    canon: CANON_VERSION,
    questionnaireId: questionnaire.questionnaireId,
    form: { ...questionnaire.form },
    role,
    version: previous ? previous.payload.version + 1 : 1,
    ...(previous ? { supersedes: previous.contentHash } : {}),
    fieldHashes: fieldHashesOf(input.nonce, data),
    confirmationText: roleDefinition.confirmationText,
    acknowledgements: notices.map((block) => ({
      infoBlockId: block.id,
      kind: block.acknowledgement,
      textHash: noticeHash(block),
    })),
    ...(signature ? { signature: signature.seal } : {}),
    systemNote: { ...input.systemNote, inputTypes: [...input.systemNote.inputTypes] },
    receivedParts: receivedParts.map((part) => ({ ...part })),
    nonce: input.nonce,
  };
  const sealed: Part = {
    role,
    status: signature ? 'signed' : 'sealed',
    data,
    ...(signature?.strokes === undefined ? {} : { signatureStrokes: signature.strokes }),
    seal: { payload, contentHash: contentHashOf(payload) },
  };
  const versions = [...versionsOf(questionnaire, role)];
  versions[versions.length - 1] = sealed;
  return done(withVersions(questionnaire, role, versions), warnings);
}

/** The signature for the seal, or why it is refused (German, shown to the user). */
function signatureOf(input: SignatureInput): { seal: SealSignature; strokes?: string } | string {
  if (input.method === 'drawn') {
    const decoded = decodeStrokes(input.strokes);
    if (!decoded.ok) return 'Die gezeichnete Unterschrift ist leer oder ungültig.';
    if (signatureShapeProblem(decoded.strokes)) {
      return 'Die gezeichnete Unterschrift ist zu kurz. Bitte vollständig unterschreiben.';
    }
    return {
      seal: { method: 'drawn', strokesHash: strokesHashOf(input.strokes) },
      strokes: input.strokes,
    };
  }
  const name = normalizeText(input.name);
  if (!name.ok || !typedNameIsPlausible(name.value)) {
    return 'Bitte den vollständigen Namen eintippen.';
  }
  if ([...name.value].length > TYPED_NAME_MAX) {
    return `Der Name ist zu lang: höchstens ${TYPED_NAME_MAX} Zeichen.`;
  }
  return { seal: { method: 'typed', typedName: name.value } };
}

function sameName(a: string, b: string): boolean {
  return a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');
}

function systemNoteProblems(note: SystemNote): string[] {
  const d = new Decoder();
  const decoded = decodeSystemNote(d, note, 'systemNote');
  const problems = d.issues.map((issue) => `${issue.path}: ${issue.message}`);
  if (decoded && !sameInstant(decoded.signedAtLocal, decoded.signedAtUtc)) {
    problems.push('systemNote: signedAtLocal and signedAtUtc are different instants');
  }
  return problems;
}

function receivedPartProblems(
  parts: readonly ReceivedPart[],
  ownRole: RoleId,
  form: RegisteredForm,
): string[] {
  const d = new Decoder();
  const seen = new Set<string>();
  parts.forEach((part, i) => {
    const path = `receivedParts[${i}]`;
    if (!decodeReceivedPart(d, part, path)) return;
    if (part.role === ownRole) d.report(`${path}.role`, 'a station does not receive its own part');
    else if (!roleOf(form.definition, part.role)) d.report(`${path}.role`, 'unknown role');
    if (!sameInstant(part.receivedAtLocal, part.receivedAtUtc)) {
      d.report(path, 'receivedAtLocal and receivedAtUtc are different instants');
    }
    const key = `${part.role} ${part.contentHash}`;
    if (seen.has(key)) d.report(path, 'listed twice');
    seen.add(key);
  });
  return d.issues.map((issue) => `${issue.path}: ${issue.message}`);
}

/** Records that a station received sealed parts (e.g. the Kanzlei, or the DATEV filing date). */
export function addReceipt(questionnaire: Questionnaire, receipt: Receipt): Transition {
  const d = new Decoder();
  decodeReceipt(d, receipt, 'receipt');
  if (d.issues.length > 0) {
    return refuse(
      'invalidReceipt',
      d.issues.map((issue) => `${issue.path}: ${issue.message}`),
    );
  }
  if (!sameInstant(receipt.receivedAtLocal, receipt.receivedAtUtc)) {
    return refuse('invalidReceipt', ['receivedAtLocal and receivedAtUtc are different instants']);
  }
  const unknown = receipt.parts.filter(
    (ref) =>
      !versionsOf(questionnaire, ref.role).some(
        (part) => part.seal?.contentHash === ref.contentHash,
      ),
  );
  if (unknown.length > 0)
    return refuse(
      'unknownPart',
      unknown.map((ref) => `${ref.role} ${ref.contentHash}`),
    );
  const copy: Receipt = { ...receipt, parts: receipt.parts.map((ref) => ({ ...ref })) };
  return done(
    withMergeHash(questionnaire, { ...questionnaire, receipts: [...questionnaire.receipts, copy] }),
  );
}

/** Receipt note for a sealed part of another role, as stored in the receiving station's seal. */
export function receivedPartFor(
  part: Part,
  received: { local: string; utc: string },
  source: ReceivedPart['source'],
  fileSha256?: string,
): ReceivedPart {
  if (!part.seal) throw new RangeError('Only sealed parts can be received');
  if (fileSha256 !== undefined && !SHA256_HEX.test(fileSha256)) {
    throw new RangeError('fileSha256 must be a lower-case SHA-256');
  }
  return {
    role: part.role,
    contentHash: part.seal.contentHash,
    receivedAtLocal: received.local,
    receivedAtUtc: received.utc,
    source,
    ...(fileSha256 === undefined ? {} : { fileSha256 }),
  };
}
