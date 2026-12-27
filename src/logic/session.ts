// The working session of one device: the questionnaire being filled, which role is at the device
// (device mode), where its interview stands, which notices it confirmed and when each sealed part
// arrived here — the receipt notes of the next seal come from that. Pure functions over an
// immutable Session; time, nonce and device data come from the io layer. The session itself
// is never saved: the user saves files, and the hosted app keeps an unsaved questionnaire in the
// browser; after 7 days it goes at the next opening (resume.ts).
import type { FormOrigin } from './dataPackage';
import { dateOrderMessage } from './dateOrder';
import { isIsoDate } from './dates';
import {
  activeInfoBlocks,
  fieldLabelIn,
  fieldsById,
  fieldsOfRole,
  infoBlocksOfRole,
  roleLabel,
  sealableData,
} from './form';
import { awaitsMonth, columnsLeftOut } from './payrollTable';
import type { RegisteredForm } from './formRegistry';
import {
  fieldsOnPage,
  interviewSteps,
  interviewSummary,
  resumeStep,
  missingStepAround,
  nextMissingStep,
  stepAfter,
  stepAfterEdit,
  stepBefore,
  type InterviewStep,
  type InterviewSummary,
} from './interview';
import { ISSUE_MESSAGES, issueMessage, type IssueCode } from './issues';
import { canonicalize } from './jcs';
import { applyMasterData, type MasterData, type MasterDataFills } from './masterData';
import { displayValue, quotedValue } from './display';
import { activeExclusions, fillingHints } from './hints';
import type {
  FieldId,
  FieldValue,
  FormDefinition,
  JointPage,
  Questionnaire,
  RoleDefinition,
  RoleId,
  Sha256Hex,
  SystemNote,
} from './model';
import { describePrefill, prefillFrom } from './prefill';
import {
  TRANSITION_MESSAGES,
  adoptFromOtherRoles,
  adoptionNotes,
  createQuestionnaire,
  currentPart,
  deferQuestion,
  discardDraft,
  fixedByOtherRoles,
  presetOf,
  withAcknowledged,
  leaveQuestionEmpty,
  latestSealed,
  receivedPartFor,
  reopenPart,
  sealPart,
  setValue,
  startPart,
  type SignatureInput,
  type Transition,
  versionsOf,
} from './questionnaire';
import {
  completenessGaps,
  roleRequirement,
  transmissionBlockers,
  type RoleRequirement,
} from './requirements';

export interface Arrival {
  local: string;
  utc: string;
  source: 'file' | 'same-device';
  fileSha256?: Sha256Hex;
}

/** How a role's open draft came about on this device; none for a draft that came with a file. */
export interface DraftOrigin {
  /** A completed part taken back ("Unterschrift zurücknehmen"): it holds what was sealed once. */
  reopened: boolean;
  /** As it stood before that version was begun — what discarding the draft goes back to. */
  before?: {
    questionnaire: Questionnaire;
    dirty: boolean;
    acknowledged?: readonly string[];
    fills?: MasterDataFills;
  };
}

export interface Session {
  questionnaire: Questionnaire;
  form: RegisteredForm;
  origin: FormOrigin;
  /** Role at the device; undefined while choosing who fills in. */
  role?: RoleId;
  /** Current interview step of that role. */
  stepKey?: string;
  /**
   * Answer being changed from the summary, and every question gone back to from there: "Weiter"
   * returns to the summary after their follow-ups.
   */
  editing?: readonly FieldId[];
  /** Notices confirmed per role in this session (the seal needs them). */
  acknowledged: Readonly<Record<RoleId, readonly string[]>>;
  /** When this device got each sealed part, by contentHash. */
  arrivals: Readonly<Record<Sha256Hex, Arrival>>;
  /** Changes since the last saved file. */
  dirty: boolean;
  /**
   * Opened by a link and in no file since: the link leaves the address bar with the first change, so
   * a state gone back to is held nowhere else (audit 2026-12-25).
   */
  onlyInLink?: boolean;
  /**
   * Per role the preselected questions of its draft that were never on the screen: neither „Zur
   * nächsten fehlenden Angabe“ nor going on after an interruption passes over them. Known from the
   * moment the draft is entered (never saved: `withKnownUnseen` for a draft from a file).
   */
  unseen?: Readonly<Record<RoleId, readonly FieldId[]>>;
  /**
   * Answers came from another file and the link has not been looked at since: where the two differ the
   * file's holds, and that is said once (audit 2026-12-27; never saved).
   */
  tookOver?: true;
  /** Origin of the drafts begun or reopened on this device, per role (never saved). */
  drafts?: Readonly<Record<RoleId, DraftOrigin>>;
  /** The master-data link of this visit and what it filled per role (in no file, only resume.ts). */
  masterData?: {
    record: MasterData;
    fills: Readonly<Record<RoleId, MasterDataFills>>;
  };
}

export type SessionResult =
  | { ok: true; session: Session; warnings: readonly string[] }
  | { ok: false; message: string; detail: readonly string[] };

const ok = (session: Session, warnings: readonly string[] = []): SessionResult => ({
  ok: true,
  session,
  warnings,
});

/** German message for a refused transition, with field labels instead of ids. */
export function transitionMessage(
  form: RegisteredForm,
  result: Extract<Transition, { ok: false }>,
): { message: string; detail: string[] } {
  const fields = fieldsById(form.definition);
  const label = (id: string) => fieldLabelIn(fields, id);
  if (result.code === 'invalidValue') {
    const [fieldId = '', issue = ''] = result.detail;
    const text =
      issue in ISSUE_MESSAGES
        ? issueMessage(issue as IssueCode, fields.get(fieldId))
        : TRANSITION_MESSAGES.invalidValue;
    return { message: text, detail: [label(fieldId)] };
  }
  if (result.code === 'dateOrder') {
    const [fieldId = '', relation = '', other = '', otherValue = ''] = result.detail;
    if ((relation === 'notBefore' || relation === 'notAfter') && isIsoDate(otherValue)) {
      const problem = { fieldId, relation, other, value: otherValue, otherValue } as const;
      return { message: dateOrderMessage(problem, label), detail: [label(fieldId)] };
    }
  }
  if (result.code === 'fixedByOtherRole') {
    const [fieldId = '', from = ''] = result.detail;
    return {
      message: TRANSITION_MESSAGES.fixedByOtherRole,
      detail: [label(fieldId), roleLabel(form.definition, from)],
    };
  }
  if (result.code === 'mustBindPart') {
    return {
      message: TRANSITION_MESSAGES.mustBindPart,
      detail: result.detail.map((role) => roleLabel(form.definition, role)),
    };
  }
  const detail =
    result.code === 'missingRequired' || result.code === 'fieldNotAvailable'
      ? result.detail.map((item, i) =>
          i === 0 || result.code === 'missingRequired' ? label(item) : item,
        )
      : [...result.detail];
  return { message: TRANSITION_MESSAGES[result.code], detail };
}

function fromTransition(
  session: Session,
  result: Transition,
  change: (q: Questionnaire) => Partial<Session> = () => ({}),
): SessionResult {
  if (!result.ok) return { ok: false, ...transitionMessage(session.form, result) };
  return ok(
    {
      ...session,
      questionnaire: result.questionnaire,
      dirty: true,
      ...change(result.questionnaire),
    },
    result.warnings.map((code) => ISSUE_MESSAGES[code]),
  );
}

export function startSession(form: RegisteredForm, questionnaireId: string): Session {
  return {
    questionnaire: createQuestionnaire(questionnaireId, form),
    form,
    origin: 'published',
    acknowledged: {},
    arrivals: {},
    dirty: false,
  };
}

/**
 * Takes answers over from another questionnaire (e.g. the Sofortmeldung, last month's report)
 * into the roles still open here. The same questionnaire is refused — that is "open", not "take
 * over"; so is a file whose seals do not hold.
 */
export function takeOver(
  session: Session,
  source: { questionnaire: Questionnaire; form: RegisteredForm; altered: boolean },
):
  | { ok: true; session: Session; applied: number; lines: string[] }
  | { ok: false; message: string } {
  if (source.altered) {
    return {
      ok: false,
      message: 'Aus einer Datei, die nach dem Abschluss verändert wurde, wird nichts übernommen.',
    };
  }
  if (source.questionnaire.questionnaireId === session.questionnaire.questionnaireId) {
    return {
      ok: false,
      message:
        'Das ist derselbe Fragebogen. Bitte auf der Startseite über „Datei öffnen …“ laden statt übernehmen.',
    };
  }
  const { questionnaire, reports } = prefillFrom(
    session.questionnaire,
    session.form,
    source.questionnaire,
    source.form,
  );
  const { applied, lines } = describePrefill(reports, session.form.definition);
  // Notices confirmed in last month's file count as confirmed in this session, too.
  const acknowledged: Record<RoleId, readonly string[]> = { ...session.acknowledged };
  for (const report of reports) {
    if (report.notices.length === 0) continue;
    acknowledged[report.role] = [
      ...new Set([...(acknowledged[report.role] ?? []), ...report.notices]),
    ].sort();
  }
  // What was unseen in a draft stays so, whatever answers now stand around it; all that is preselected
  // in a part the takeover begins is (audit 2026-12-25: it was hidden by the answers and never asked).
  const { unseen } = reports.reduce((s, { role }) => {
    const draft = currentPart(session.questionnaire, role)?.status === 'draft';
    const known = draft ? withKnownUnseen(s, role) : withUnseen(s, role, []);
    return {
      ...withNewPresets(known, { ...known, questionnaire }, role),
      questionnaire: session.questionnaire,
    };
  }, session);
  // A part the takeover began can be discarded like one begun by hand.
  const begun = reports
    .map((report) => report.role)
    .filter((role) => !currentPart(session.questionnaire, role) && currentPart(questionnaire, role))
    .reduce((s, role) => withDraftBegun(s, role), session);
  return {
    ok: true,
    session: {
      ...begun,
      questionnaire,
      acknowledged,
      ...(applied > 0 ? { tookOver: true as const } : {}),
      ...(unseen === undefined ? {} : { unseen }),
      // Ending a preselection or confirming a notice changes the file as well (audit 2026-12-23).
      dirty:
        session.dirty ||
        applied > 0 ||
        (questionnaire !== session.questionnaire &&
          canonicalize(questionnaire) !== canonicalize(session.questionnaire)),
    },
    applied,
    lines,
  };
}

/** A questionnaire read from a file: every sealed version arrived with that file. */
export function sessionFromFile(
  loaded: { questionnaire: Questionnaire; form: RegisteredForm; origin: FormOrigin },
  arrival: Arrival,
): Session {
  const arrivals: Record<Sha256Hex, Arrival> = {};
  for (const versions of Object.values(loaded.questionnaire.parts)) {
    for (const part of versions) if (part.seal) arrivals[part.seal.contentHash] = arrival;
  }
  // Confirmed notices of open drafts come back from the file (Part.acknowledged).
  const acknowledged: Record<RoleId, readonly string[]> = {};
  // Only notices of the role: an id from a hand-edited file would refuse every seal, and no step
  // could take it back (audit 2026-12-23, cycle 8).
  let questionnaire = loaded.questionnaire;
  for (const role of Object.keys(loaded.questionnaire.parts)) {
    const part = currentPart(loaded.questionnaire, role);
    if (part?.status !== 'draft' || !part.acknowledged) continue;
    const known = new Set(infoBlocksOfRole(loaded.form.definition, role).map((b) => b.id));
    const ids = part.acknowledged.filter((id) => known.has(id));
    if (ids.length > 0) acknowledged[role] = ids;
    if (ids.length !== part.acknowledged.length) {
      questionnaire = withAcknowledged(questionnaire, role, ids);
    }
  }
  return { ...loaded, questionnaire, acknowledged, arrivals, dirty: false };
}

export type PartState = 'missing' | 'draft' | 'sealed' | 'signed';

export interface RoleState {
  role: RoleDefinition;
  requirement: RoleRequirement;
  state: PartState;
  /** Version number of the latest sealed part. */
  version?: number;
  /** The latest seal can still be withdrawn (not passed on or confirmed yet). */
  canReopen: boolean;
  /** A conditional role this questionnaire does not need (e.g. no guardian for an adult). */
  notNeeded: boolean;
}

export function roleStates(session: Session): RoleState[] {
  const { questionnaire, form } = session;
  return form.definition.roles.map((role) => {
    const part = currentPart(questionnaire, role.id);
    const sealed = latestSealed(questionnaire, role.id);
    const version = sealed?.seal?.payload.version;
    const requirement = roleRequirement(form.definition, questionnaire, role);
    return {
      role,
      requirement,
      state: part ? part.status : 'missing',
      ...(version === undefined ? {} : { version }),
      canReopen: part?.seal !== undefined && reopenPart(questionnaire, form, role.id).ok,
      notNeeded: role.requiredIf !== undefined && !requirement.required && !part,
    };
  });
}

/**
 * "Angaben aus einer anderen Datei übernehmen" while a part to fill is open — not for a role that
 * only prefills or one the questionnaire does not need (Tobias 2026-11-08).
 */
export function takeOverOffered(states: readonly RoleState[]): boolean {
  return states.some(
    (s) =>
      s.role.prefills !== true && !s.notNeeded && (s.state === 'missing' || s.state === 'draft'),
  );
}

/**
 * Every needed part is done — no blocker, no gap (Tobias 2026-11-12: „wenn alle Rollen erfüllt
 * sind, sollte nicht Weitergeben prominent sein, sondern PDF erstellen“).
 */
export function allPartsDone(session: Session): boolean {
  const { questionnaire, form } = session;
  return (
    transmissionBlockers(questionnaire, form).length === 0 &&
    completenessGaps(questionnaire, form).length === 0
  );
}

/**
 * The role a questionnaire passed on opens in at once (Tobias 2026-11-05): when every part so far
 * only prefills (`prefills`, e.g. the Kanzlei in the SEPA-Mandat) and is completed, and exactly one
 * unconditional role has no part yet; otherwise undefined and the overview asks who fills in — also
 * for a Zwischenstand, whose open draft is continued there (audit 2026-12-24).
 */
export function roleToFillNext(session: Session): RoleId | undefined {
  const { questionnaire, form } = session;
  const roles = form.definition.roles;
  const withPart = roles.filter((role) => currentPart(questionnaire, role.id));
  const passedOn = (role: RoleDefinition) =>
    role.prefills === true && currentPart(questionnaire, role.id)?.status !== 'draft';
  if (withPart.length === 0 || !withPart.every(passedOn)) return undefined;
  const open = roles.filter(
    (role) => role.prefills !== true && !role.requiredIf && !currentPart(questionnaire, role.id),
  );
  return open.length === 1 ? open[0]?.id : undefined;
}

/**
 * The preselected questions the role still has to look at. Not those the master-data link answered: they
 * are not asked again (Tobias 2026-12-26), the summary shows them and they can be changed there.
 */
const preselectedIn = (questionnaire: Questionnaire, role: RoleId): Set<FieldId> =>
  new Set(
    Object.entries(currentPart(questionnaire, role)?.preset ?? {}).flatMap(([id, origin]) =>
      origin === 'link' ? [] : [id],
    ),
  );

/**
 * What somebody still has to look at: the preselected questions and, of a monthly report that holds only
 * what last month's gave, the month and the table. They count as answers, but nobody has said anything
 * about this month yet (review 2026-12-26: „Weiter“ passed the table without a word).
 */
function proposedIn(session: Session, questionnaire: Questionnaire, role: RoleId): Set<FieldId> {
  const data = currentPart(questionnaire, role)?.data ?? {};
  return new Set([
    ...preselectedIn(questionnaire, role),
    ...fieldsOfRole(session.form.definition, role).flatMap((field) =>
      field.type === 'payrollTable' &&
      field.supplements === undefined &&
      awaitsMonth(data[field.id])
        ? [...(field.monthFrom === undefined ? [] : [field.monthFrom]), field.id]
        : [],
    ),
  ]);
}

const withUnseen = (session: Session, role: RoleId, ids: Iterable<FieldId>): Session => ({
  ...session,
  unseen: { ...session.unseen, [role]: [...ids] },
});

/** The preselected questions of the role at the device that were never on the screen. */
function unseenNow(session: Session): Set<FieldId> {
  const { role } = session;
  if (role === undefined) return new Set();
  // One the person has answered since is no preselection any more.
  const preselected = proposedIn(session, session.questionnaire, role);
  return new Set((session.unseen?.[role] ?? []).filter((id) => preselected.has(id)));
}

/**
 * `after`, with everything the app put into the role's draft since `before` counted as unseen: the
 * link, the form or another role gave a value nobody can have looked at yet, also one that replaces
 * a value seen before (Tobias 2026-12-26: a preselection must not count as entered).
 */
function withNewPresets(before: Session, after: Session, role: RoleId): Session {
  const was = currentPart(before.questionnaire, role)?.data ?? {};
  const now = currentPart(after.questionnaire, role)?.data ?? {};
  const fresh = [...proposedIn(after, after.questionnaire, role)].filter(
    (id) => canonicalize(was[id] ?? null) !== canonicalize(now[id] ?? null),
  );
  return fresh.length === 0
    ? after
    : withUnseen(after, role, new Set([...(after.unseen?.[role] ?? []), ...fresh]));
}

/**
 * The preselections of the form in the role's draft that nobody has seen: no answers yet, so no link made
 * of this questionnaire may hold them as such („Vorlage erstellen“, Tobias 2026-12-26).
 */
export function neverShown(session: Session, role: RoleId): ReadonlySet<FieldId> {
  const unseen = unseenNow({ ...withKnownUnseen(session, role), role });
  return new Set([...preselectedIn(session.questionnaire, role)].filter((id) => unseen.has(id)));
}

/** The questions before a step. */
function questionsBefore(steps: readonly InterviewStep[], key: string): Set<FieldId> {
  const at = steps.findIndex((step) => step.key === key);
  return new Set(
    steps
      .slice(0, Math.max(at, 0))
      .flatMap((step) => (step.kind === 'question' ? [step.fieldId] : [])),
  );
}

/**
 * The session knowing which preselected questions of the role's open draft are unseen. A draft from
 * a file does not say it: what stands before the place it goes on at counts as seen, the rest as unseen.
 */
function withKnownUnseen(session: Session, role: RoleId): Session {
  if (session.unseen?.[role] !== undefined) return session;
  const entered = { ...session, role };
  const steps = askedSteps(entered);
  const preselected = proposedIn(session, session.questionnaire, role);
  const passed = questionsBefore(
    steps,
    resumeStep(steps, unconfirmedNotices(entered), preselected).key,
  );
  return withUnseen(
    session,
    role,
    [...preselected].filter((id) => !passed.has(id)),
  );
}

/**
 * Continues an existing draft at its first open question or unconfirmed notice (or the summary), or
 * at a preselected question before it that nobody has seen.
 */
function atResume(session: Session, role: RoleId): Partial<Session> {
  const entered = { ...session, role };
  const step = resumeStep(
    askedSteps(entered),
    unconfirmedNotices(entered),
    new Set(),
    unseenNow(entered),
  );
  return { role, stepKey: step.key };
}

/** Changing a completed part: the summary lists every answer with "ändern". */
function atSummary(_session: Session, role: RoleId): Partial<Session> {
  return { role, stepKey: 'summary' };
}

/** A fresh first version starts at the very first step: the notices come before any question. */
function atStart(session: Session, role: RoleId): Partial<Session> {
  return { role, stepKey: askedSteps({ ...session, role })[0]?.key ?? 'summary' };
}

/** Copies what other roles decided into the role's draft (fromRole); replaced answers are named. */
function withAdopted(result: SessionResult, role: RoleId): SessionResult {
  if (!result.ok) return result;
  const { session } = result;
  const adoption = adoptFromOtherRoles(session.questionnaire, session.form, role);
  if (adoption.adopted.length === 0 && adoption.withdrawn.length === 0) return result;
  const adopted = { ...session, questionnaire: adoption.questionnaire, dirty: true };
  return ok(withNewPresets(session, adopted, role), [
    ...result.warnings,
    ...adoptionNotes(adoption, session.form.definition, role),
  ]);
}

/** Remembers how things stood before the role's new draft, for "Entwurf verwerfen". */
function withDraftBegun(session: Session, role: RoleId): Session {
  const { questionnaire, dirty } = session;
  const acknowledged = session.acknowledged[role];
  const fills = session.masterData?.fills[role];
  const before = {
    questionnaire,
    dirty,
    ...(acknowledged === undefined ? {} : { acknowledged }),
    ...(fills === undefined ? {} : { fills }),
  };
  return { ...session, drafts: { ...session.drafts, [role]: { reopened: false, before } } };
}

/** Takes the role to the device: continues its draft or opens its first version. */
export function enterRole(session: Session, role: RoleId): SessionResult {
  const base = leaveRole(session);
  const fresh = currentPart(base.questionnaire, role) === undefined;
  const entered = withAdopted(enterRoleAsIs(base, role), role);
  // A first version starts at its first step as it stands with the other roles' answers taken
  // over: a notice they open would otherwise lie before the start and be skipped (bug 2026-11-12).
  if (!fresh || !entered.ok) return entered;
  return ok({ ...entered.session, ...atStart(entered.session, role) }, entered.warnings);
}

function enterRoleAsIs(session: Session, role: RoleId): SessionResult {
  const part = currentPart(session.questionnaire, role);
  if (part?.status === 'draft') {
    const known = withKnownUnseen(session, role);
    const view = withNewPresets(known, adoptedView(known, role), role);
    return ok({ ...known, ...atResume(view, role) });
  }
  if (part) {
    return {
      ok: false,
      message:
        'Dieser Teil ist schon abgeschlossen. Sie können ihn ansehen, eine neue Fassung beginnen oder – solange er nicht weitergegeben wurde – die Unterschrift zurücknehmen.',
      detail: [],
    };
  }
  return fromTransition(
    withDraftBegun(session, role),
    startPart(session.questionnaire, session.form, role),
    (q) => ({
      ...atStart({ ...session, questionnaire: q }, role),
      unseen: { ...session.unseen, [role]: [...preselectedIn(q, role)] },
    }),
  );
}

/**
 * The notices the role confirmed in this session, also in its new draft: the summary shows them as
 * confirmed, so „Zwischenstand speichern“ has to keep them (audit 2026-12-23, cycle 7).
 */
function withConfirmedNotices(session: Session, role: RoleId, q: Questionnaire): Questionnaire {
  return withAcknowledged(q, role, session.acknowledged[role] ?? []);
}

/** A change after sealing: the next version starts from the sealed data, at the summary. */
export function startNewVersion(session: Session, role: RoleId): SessionResult {
  const base = leaveRole(session);
  return withAdopted(
    fromTransition(
      withDraftBegun(base, role),
      startPart(base.questionnaire, base.form, role),
      (q) => ({
        ...atSummary({ ...base, questionnaire: q }, role),
        questionnaire: withConfirmedNotices(base, role, q),
        // What the role signed stood above its signature.
        unseen: { ...base.unseen, [role]: [] },
      }),
    ),
    role,
  );
}

/** "Unterschrift zurücknehmen" before passing on: the sealed version becomes a draft again. */
export function reopen(session: Session, role: RoleId): SessionResult {
  const base = leaveRole(session);
  const origin: DraftOrigin = { ...session.drafts?.[role], reopened: true };
  return withAdopted(
    fromTransition(base, reopenPart(base.questionnaire, base.form, role), (q) => ({
      ...atSummary({ ...base, questionnaire: q }, role),
      questionnaire: withConfirmedNotices(base, role, q),
      drafts: { ...base.drafts, [role]: origin },
      unseen: { ...base.unseen, [role]: [] },
    })),
    role,
  );
}

/** The record with the role's entry set, or without it where there is none. */
function withEntry<T>(
  record: Readonly<Record<RoleId, T>>,
  role: RoleId,
  value: T | undefined,
): Record<RoleId, T> {
  const copy = { ...record };
  if (value === undefined) Reflect.deleteProperty(copy, role);
  else copy[role] = value;
  return copy;
}

/**
 * "Entwurf verwerfen" (Tobias 2026-12-24): the role's open draft goes, with what this session keeps
 * about it — the notices confirmed in it and what the master-data link filled. The last sealed
 * version is current again; without one the part is open again. No other part is touched: seals and
 * receipts only name sealed versions. Back at a state that needed no saving, nothing does now.
 */
export function dropDraft(session: Session, role: RoleId): SessionResult {
  const base = leaveRole(session);
  const known = base.drafts?.[role]?.before;
  return fromTransition(base, discardDraft(base.questionnaire, role), (q) => {
    // Of an earlier version only if that is the one left: a part may be reopened version after version.
    const before =
      known && versionsOf(known.questionnaire, role).length === versionsOf(q, role).length
        ? known
        : undefined;
    const saved =
      before?.dirty === false &&
      base.onlyInLink !== true &&
      canonicalize(before.questionnaire) === canonicalize(q);
    return {
      dirty: !saved,
      acknowledged: withEntry(base.acknowledged, role, before?.acknowledged),
      drafts: withEntry(base.drafts ?? {}, role, undefined),
      unseen: withEntry(base.unseen ?? {}, role, undefined),
      ...(base.masterData
        ? {
            masterData: {
              ...base.masterData,
              fills: withEntry(base.masterData.fills, role, before?.fills),
            },
          }
        : {}),
    };
  });
}

/** The question before "Entwurf verwerfen": what is lost and what stays. */
export function dropDraftQuestion(session: Session, role: RoleId): string {
  const version = latestSealed(session.questionnaire, role)?.seal?.payload.version;
  const first = version === undefined;
  const origin = session.drafts?.[role];
  const all = `Alle Angaben ${first ? 'dieses Teils' : 'dieser neuen Fassung'} gehen verloren`;
  const lost = origin?.reopened
    ? `Achtung: ${first ? 'Dieser Teil' : 'Diese Fassung'} war schon abgeschlossen. Alle Angaben darin gehen verloren, auch die damals abgeschlossenen.`
    : origin
      ? `${all}.`
      : // It came with a file, which does not say whether the draft was completed once.
        `${all}, auch wenn ${first ? 'er' : 'sie'} schon einmal abgeschlossen war.`;
  const stays = first
    ? 'Der Teil ist danach wieder leer.'
    : `Die abgeschlossene Fassung ${version} bleibt unverändert und gilt weiter.`;
  const label = roleLabel(session.form.definition, role);
  return `Entwurf „${label}“ verwerfen?\n\n${lost} ${stays} Das lässt sich nicht rückgängig machen. Bereits gespeicherte Dateien bleiben erhalten.`;
}

/**
 * The session about to move on from its step: the question there has been on the screen. Not for
 * „Zurück“ and not when the role leaves the device — the part then goes on at that question.
 */
function withShown(session: Session): Session {
  const { role, stepKey } = session;
  const unseen = role === undefined ? undefined : session.unseen?.[role];
  if (role === undefined || !unseen) return session;
  const { definition } = session.form;
  const left = unseen.filter(
    (id) => !fieldsOnPage(definition, id).some((other) => stepKey === `question:${other}`),
  );
  return left.length === unseen.length ? session : withUnseen(session, role, left);
}

export function leaveRole(session: Session): Session {
  const rest: Session = { ...session };
  Reflect.deleteProperty(rest, 'role');
  Reflect.deleteProperty(rest, 'stepKey');
  Reflect.deleteProperty(rest, 'editing');
  return rest;
}

/** The session with the other roles' decisions already copied in (for computing steps). */
function adoptedView(session: Session, role: RoleId): Session {
  return {
    ...session,
    questionnaire: adoptFromOtherRoles(session.questionnaire, session.form, role).questionnaire,
  };
}

/** Fields of the active role that another role decided, with that role's label. */
export function fixedFields(session: Session): ReadonlyMap<FieldId, string> {
  if (session.role === undefined) return new Map();
  const { definition } = session.form;
  const labels = new Map<FieldId, string>();
  for (const [id, { from }] of fixedByOtherRoles(session.questionnaire, definition, session.role)) {
    labels.set(id, roleLabel(definition, from));
  }
  return labels;
}

export function stepsFor(session: Session): InterviewStep[] {
  const part =
    session.role === undefined ? undefined : currentPart(session.questionnaire, session.role);
  if (!part || part.status !== 'draft' || session.role === undefined) return [];
  return interviewSteps(
    session.form.definition,
    session.role,
    part,
    new Set(fixedFields(session).keys()),
  );
}

/**
 * The steps the interview walks through: without the questions the master-data link has answered (Tobias
 * 2026-12-26: „damit nicht mehr gefragt werden“). A joint page stays whole while one question on it is not
 * the link's; so does the page the role stands at, e.g. for "ändern" in the summary.
 */
export function askedSteps(
  session: Session,
  steps: readonly InterviewStep[] = stepsFor(session),
): InterviewStep[] {
  const { role, stepKey } = session;
  const part = role === undefined ? undefined : currentPart(session.questionnaire, role);
  const asked = steps.filter(
    (step) =>
      step.kind !== 'question' ||
      step.key === stepKey ||
      // Of a payroll table the link holds the wage types only: its people are still to come.
      step.state !== 'answered' ||
      presetOf(part, step.fieldId) !== 'link',
  );
  if (asked.length === steps.length) return asked;
  const joint = new Set(
    asked.flatMap((step) => (step.kind === 'question' && step.joint ? [step.joint] : [])),
  );
  const kept = new Set(asked);
  return steps.filter(
    (step) =>
      kept.has(step) ||
      (step.kind === 'question' && step.joint !== undefined && joint.has(step.joint)),
  );
}

/**
 * The question right before this one, when the link answered it and it was passed over: its label and
 * answer. „Auf wie viele Arbeitstage pro Woche bezieht sich diese Zahl?“ says nothing without it (audit
 * 2026-12-27).
 */
export function passedOverBefore(session: Session, step: InterviewStep): string | undefined {
  const all = stepsFor(session);
  const before = all[all.findIndex(({ key }) => key === step.key) - 1];
  if (before?.kind !== 'question' || askedSteps(session, all).includes(before)) return undefined;
  const field = fieldsById(session.form.definition).get(before.fieldId);
  const part =
    session.role === undefined ? undefined : currentPart(session.questionnaire, session.role);
  return field && `${field.label}: ${quotedValue(field, part?.data[field.id])}`;
}

/** `steps`: the session's `stepsFor`, where the caller has them already (one render, one list). */
export function currentStep(
  session: Session,
  steps: readonly InterviewStep[] = stepsFor(session),
): InterviewStep | undefined {
  return steps.find((step) => step.key === session.stepKey) ?? steps[0];
}

export function goTo(session: Session, key: string): Session {
  const rest: Session = { ...withShown(session), stepKey: key };
  Reflect.deleteProperty(rest, 'editing');
  return rest;
}

/** "ändern" in the summary: after this answer and the follow-ups it opens, back to the summary. */
export function editFromSummary(session: Session, fieldId: FieldId): Session {
  const editing = [...fieldsOnPage(session.form.definition, fieldId)];
  return { ...withShown(session), stepKey: `question:${fieldId}`, editing };
}

/** Where "Weiter" leads from the current step (after a summary edit: its follow-ups, then back). */
function nextTarget(session: Session, steps: readonly InterviewStep[]): InterviewStep | undefined {
  const key = session.stepKey ?? '';
  if (session.editing !== undefined && steps.some((step) => step.key === key)) {
    const { definition } = session.form;
    return stepAfterEdit(definition, steps, key, session.editing, unseenNow(session));
  }
  return stepAfter(askedSteps(session, steps), key);
}

export function nextStep(session: Session): Session {
  const next = nextTarget(session, stepsFor(session));
  if (!next) return session;
  if (session.editing !== undefined && next.kind !== 'summary') {
    return { ...withShown(session), stepKey: next.key };
  }
  return goTo(session, next.key);
}

export interface NextChoice {
  /** Where "Weiter" leads. */
  next?: InterviewStep;
  /** "Weiter" ends a change from the summary there ("Zurück zur Zusammenfassung"). */
  backToSummary: boolean;
  /**
   * Only while revising, i.e. when "Weiter" would show an already answered question: the next
   * question without an answer (voluntary and deferred ones and preselected ones nobody has seen
   * included), else the summary ("Zur nächsten fehlenden Angabe"). None where "Weiter" leads there.
   */
  skip?: InterviewStep;
}

/** `steps` as in currentStep. */
export function nextChoice(
  session: Session,
  steps: readonly InterviewStep[] = stepsFor(session),
): NextChoice {
  const next = nextTarget(session, steps);
  const backToSummary = session.editing !== undefined && next?.kind === 'summary';
  if (!backToSummary && (next?.kind !== 'question' || next.state !== 'answered')) {
    return { ...(next ? { next } : {}), backToSummary };
  }
  const missing = missingStep(session, steps);
  return { next, backToSummary, ...(missing.key === next.key ? {} : { skip: missing }) };
}

/** Where "Zur nächsten fehlenden Angabe" leads. */
function missingStep(session: Session, steps: readonly InterviewStep[]): InterviewStep {
  const key = session.stepKey ?? '';
  const unseen = unseenNow(session);
  // Catching up from the summary: on to the next missing answer or notice, wherever it is.
  return session.editing === undefined
    ? nextMissingStep(steps, key, unseen)
    : missingStepAround(steps, key, unconfirmedNotices(session), unseen);
}

/**
 * "Zur nächsten fehlenden Angabe": past every answered question and every preselected one that was
 * on the screen. While catching up from the summary it stays a summary edit, so that question offers
 * the way back and the next one again.
 */
export function skipToMissing(session: Session): Session {
  const target = missingStep(session, stepsFor(session));
  if (session.editing !== undefined) {
    // The step itself, so a further page of a table stays that page (audit 2026-11-14: the field
    // alone led to the table's first page, again and again).
    if (target.kind === 'question') {
      const editing = [...fieldsOnPage(session.form.definition, target.fieldId)];
      return { ...withShown(session), stepKey: target.key, editing };
    }
    if (target.kind === 'notice') return noticeFromSummary(session, target.infoBlockId);
  }
  return goTo(session, target.key);
}

/** Notices of the active role not confirmed yet. */
function unconfirmedNotices(session: Session): ReadonlySet<string> {
  const role = session.role;
  if (role === undefined) return new Set();
  const confirmed = new Set(session.acknowledged[role] ?? []);
  const data = currentPart(session.questionnaire, role)?.data ?? {};
  return new Set(
    activeInfoBlocks(session.form.definition, role, data)
      .map((block) => block.id)
      .filter((id) => !confirmed.has(id)),
  );
}

/** "bestätigen" in the summary: to that notice, and from there back to the summary. */
export function noticeFromSummary(session: Session, infoBlockId: string): Session {
  return { ...withShown(session), stepKey: `notice:${infoBlockId}`, editing: [infoBlockId] };
}

/** Where "Zurück" leads; undefined at the first step asked, where the button is locked. `steps` as in currentStep. */
export const stepBack = (
  session: Session,
  steps: readonly InterviewStep[] = stepsFor(session),
): InterviewStep | undefined => stepBefore(askedSteps(session, steps), session.stepKey ?? '');

export function previousStep(session: Session): Session {
  const previous = stepBack(session);
  if (!previous) return session;
  const back = { ...session, stepKey: previous.key };
  // Changed there, that answer opens follow-ups of its own (audit 2026-12-24: never asked).
  return session.editing !== undefined && previous.kind === 'question'
    ? {
        ...back,
        editing: [
          ...new Set([
            ...session.editing,
            ...fieldsOnPage(session.form.definition, previous.fieldId),
          ]),
        ],
      }
    : back;
}

function activeRole(session: Session): RoleId | SessionResult {
  return session.role ?? { ok: false, message: 'Es ist keine Rolle ausgewählt.', detail: [] };
}

/**
 * The questions "Weiter" still leads to after this one whose answer nobody has given yet: open, or
 * only preselected. By their place, not by their state: a preselected question counts as answered.
 */
function questionsToCome(session: Session, role: RoleId, fieldId: FieldId): Set<FieldId> {
  const part = currentPart(session.questionnaire, role);
  const steps = stepsFor(session);
  const asks = (step: InterviewStep) => step.kind === 'question' && step.fieldId === fieldId;
  let step =
    steps.find((at) => at.key === session.stepKey && asks(at)) ?? steps.find((at) => asks(at));
  const ahead = new Set<FieldId>();
  while (step && step.kind !== 'summary') {
    step = nextTarget({ ...session, stepKey: step.key }, steps);
    if (step?.kind !== 'question') continue;
    if (step.state === 'open' || presetOf(part, step.fieldId) !== undefined) {
      ahead.add(step.fieldId);
    }
  }
  return ahead;
}

/**
 * Hints for the one filling in that read this answer (e.g. an SV number that does not fit the birth
 * name): a warning, never a refusal. A hint that also reads a question still to come waits for it: a
 * full-time week of five days was called too short on four of its pages (audit 2026-12-25).
 */
function settledHints(session: Session, role: RoleId, fieldId: FieldId): string[] {
  const hints = fillingHints(session.questionnaire, session.form.definition, role).filter((hint) =>
    hint.fields.includes(fieldId),
  );
  if (hints.length === 0) return [];
  const ahead = questionsToCome(session, role, fieldId);
  return hints
    .filter((hint) => !hint.fields.some((id) => ahead.has(id)))
    .map((hint) => [hint.message, ...hint.detail].join(' '));
}

/**
 * What "Weiter" on an untouched preselected choice says: passing it settles it, and the hints that
 * waited for it are due (`settledHints`). None for an answer, which said its own when it was given.
 */
export function passingWarnings(session: Session, fieldId: FieldId): string[] {
  const { role } = session;
  if (role === undefined) return [];
  if (presetOf(currentPart(session.questionnaire, role), fieldId) === undefined) return [];
  return settledHints(session, role, fieldId);
}

export function answer(session: Session, fieldId: string, raw: unknown): SessionResult {
  const role = activeRole(session);
  if (typeof role !== 'string') return role;
  const result = fromTransition(
    session,
    setValue(session.questionnaire, session.form, role, fieldId, raw),
  );
  if (!result.ok) return result;
  const checks = settledHints(result.session, role, fieldId);
  const warnings = [...result.warnings, ...checks];
  if (!session.masterData) return ok(result.session, warnings);
  // An answer may open a question the link can fill (e.g. the wage tax of a Minijob).
  const filled = fillFromLink(result.session, session.masterData.record);
  if (!filled.ok) return ok(result.session, warnings);
  return ok(filled.session, [...warnings, ...filled.skipped]);
}

export function defer(session: Session, fieldId: string): SessionResult {
  const role = activeRole(session);
  if (typeof role !== 'string') return role;
  return fromTransition(session, deferQuestion(session.questionnaire, session.form, role, fieldId));
}

/**
 * "Vorerst überspringen" while the question's box or table is empty: an answer still stored was just
 * deleted there and goes first (audit 2026-12-24); a question never answered stays unanswered.
 */
export function deferEmptied(session: Session, fieldId: string): SessionResult {
  const { role } = session;
  const stored = role && currentPart(session.questionnaire, role)?.data[fieldId];
  if (stored === undefined || stored === null) return defer(session, fieldId);
  const emptied = answer(session, fieldId, null);
  if (!emptied.ok) return emptied;
  const deferred = defer(emptied.session, fieldId);
  return deferred.ok ? ok(deferred.session, [...emptied.warnings, ...deferred.warnings]) : deferred;
}

/**
 * "Vorerst überspringen" on a joint page: every question of it nobody has answered yet, those with a
 * preselected answer included, which then goes; an answer somebody gave stays.
 */
export function deferPage(session: Session, page: JointPage): SessionResult {
  const { role } = session;
  let result = ok(session);
  for (const id of page.fields) {
    if (!result.ok) return result;
    const part = role === undefined ? undefined : currentPart(result.session.questionnaire, role);
    if ((part?.data[id] ?? null) !== null && presetOf(part, id) === undefined) continue;
    const deferred = deferEmptied(result.session, id);
    if (!deferred.ok) return deferred;
    result = ok(deferred.session, [...result.warnings, ...deferred.warnings]);
  }
  return result;
}

/** "Leer lassen" for a skipped voluntary question (see leaveQuestionEmpty). */
export function leaveEmpty(session: Session, fieldId: string): SessionResult {
  const role = activeRole(session);
  if (typeof role !== 'string') return role;
  return fromTransition(
    session,
    leaveQuestionEmpty(session.questionnaire, session.form, role, fieldId),
  );
}

/**
 * A quick answer. One that stores nothing („Kenne ich nicht“) settles the question too: it ends the
 * mark of a skipped one, as "leer lassen" does (audit 2026-12-25).
 */
export function quickAnswer(session: Session, fieldId: string, raw: string | null): SessionResult {
  const given = answer(session, fieldId, raw);
  if (!given.ok || raw !== null) return given;
  const settled = leaveEmpty(given.session, fieldId);
  return settled.ok ? ok(settled.session, given.warnings) : given;
}

export function acknowledge(session: Session, infoBlockId: string, confirmed: boolean): Session {
  const role = session.role;
  if (role === undefined) return session;
  const current = new Set(session.acknowledged[role] ?? []);
  if (confirmed) current.add(infoBlockId);
  else current.delete(infoBlockId);
  const ids = [...current].sort();
  // Also in the draft, so "Zwischenstand speichern" keeps the confirmations (Tobias 2026-11-01).
  const questionnaire = withAcknowledged(session.questionnaire, role, ids);
  return {
    ...session,
    questionnaire,
    acknowledged: { ...session.acknowledged, [role]: ids },
    dirty: session.dirty || questionnaire !== session.questionnaire,
  };
}

/** One section of what a signature covers: the answers as people read them. */
export interface OverviewSection {
  title: string;
  rows: { fieldId: FieldId; label: string; value: string }[];
}

export interface SigningOverview {
  /** The answers the seal covers (hidden ones are left out, as at sealing), by section. */
  own: OverviewSection[];
  /** The other roles' sealed parts whose receipt the seal confirms. */
  others: { role: string; label: string; sections: OverviewSection[] }[];
}

function sectionsOf(
  definition: FormDefinition,
  role: RoleId,
  data: Readonly<Record<FieldId, FieldValue>>,
): OverviewSection[] {
  return definition.sections.flatMap((section) => {
    const rows = section.fields
      .filter((field) => field.role === role && field.id in data)
      .map((field) => ({
        fieldId: field.id,
        label: field.label,
        value: displayValue(field, data[field.id] ?? null),
      }));
    return rows.length === 0 ? [] : [{ title: section.title, rows }];
  });
}

/**
 * Everything the signature covers, shown above the confirmation (Tobias 2026-11-06: "es soll alles
 * gesehen werden, beim Unterschreiben, damit 'oben' stimmt"): the active role's answers as they will
 * be sealed, then the other roles' sealed parts.
 */
export function signingOverview(session: Session): SigningOverview | undefined {
  const role = session.role;
  const part = role === undefined ? undefined : currentPart(session.questionnaire, role);
  if (role === undefined || part?.status !== 'draft') return undefined;
  const { definition } = session.form;
  return {
    own: sectionsOf(definition, role, sealableData(definition, role, part.data)),
    others: definition.roles.flatMap((other) => {
      const sealed = other.id === role ? undefined : latestSealed(session.questionnaire, other.id);
      if (!sealed) return [];
      const sections = sectionsOf(definition, other.id, sealed.data);
      return sections.length === 0 ? [] : [{ role: other.id, label: other.label, sections }];
    }),
  };
}

export function summaryOf(session: Session): InterviewSummary | undefined {
  const role = session.role;
  const part = role === undefined ? undefined : currentPart(session.questionnaire, role);
  if (role === undefined || part?.status !== 'draft') return undefined;
  const summary = interviewSummary(
    session.form.definition,
    role,
    part,
    session.acknowledged[role] ?? [],
    new Set(fixedFields(session).keys()),
  );
  const excluded = outOfScopeOf(session);
  return excluded.length === 0 ? summary : { ...summary, outOfScope: excluded, readyToSign: false };
}

/** Special cases that hold for the questionnaire on this device (messages). */
export function outOfScopeOf(session: Session): string[] {
  return activeExclusions(session.questionnaire, session.form.definition).map((e) => e.message);
}

export interface SealRequest {
  nonce: string;
  systemNote: SystemNote;
  signature?: SignatureInput;
  /** Device time of sealing; parts sealed here arrive "same-device" at this time. */
  now: { local: string; utc: string };
}

/**
 * Seals the active role's draft. The receipt notes name the current version of every other role
 * present, with the time it reached this device — that links the parts (partLinks) and binds the
 * guardian to the person.
 */
export function seal(session: Session, request: SealRequest): SessionResult {
  const role = activeRole(session);
  if (typeof role !== 'string') return role;
  const receivedParts = session.form.definition.roles
    .filter((other) => other.id !== role)
    .flatMap((other) => {
      const part = latestSealed(session.questionnaire, other.id);
      if (!part?.seal) return [];
      const arrival = session.arrivals[part.seal.contentHash] ?? {
        ...request.now,
        source: 'same-device' as const,
      };
      return [
        receivedPartFor(
          part,
          { local: arrival.local, utc: arrival.utc },
          arrival.source,
          arrival.fileSha256,
        ),
      ];
    });
  const result = sealPart(session.questionnaire, session.form, role, {
    nonce: request.nonce,
    systemNote: request.systemNote,
    acknowledged: session.acknowledged[role] ?? [],
    ...(request.signature ? { signature: request.signature } : {}),
    receivedParts,
  });
  if (!result.ok) return { ok: false, ...transitionMessage(session.form, result) };
  const sealed = latestSealed(result.questionnaire, role)?.seal;
  const arrivals = sealed
    ? {
        ...session.arrivals,
        [sealed.contentHash]: { ...request.now, source: 'same-device' as const },
      }
    : session.arrivals;
  return ok(
    { ...leaveRole(session), questionnaire: result.questionnaire, arrivals, dirty: true },
    result.warnings.map((code) => ISSUE_MESSAGES[code]),
  );
}

export function markSaved(session: Session): Session {
  return { ...session, dirty: false, ...(session.onlyInLink ? { onlyInLink: false } : {}) };
}

type LinkFill =
  | {
      ok: true;
      session: Session;
      applied: string[];
      skipped: string[];
      /** Labels of the questions a file taken over answers otherwise than the link; said once. */
      differing: string[];
    }
  | { ok: false };

/**
 * Fills remembered master data (bookmark link) into the draft of the role that was just taken to the
 * device and keeps the record in the session, so later answers fill the questions they open. Refused
 * values come back as German lines ("Feld: Grund"). Where the link has just answered the question the role
 * stands at, the interview goes on at the first one still to answer (Tobias 2026-12-26).
 */
export function fillMasterData(session: Session, stored: MasterData): LinkFill {
  const filled = fillFromLink(session, stored);
  const role = session.role;
  if (!filled.ok || role === undefined) return filled;
  const { stepKey, ...away } = filled.session;
  if (askedSteps(away).some((step) => step.key === stepKey)) return filled;
  return { ...filled, session: { ...filled.session, ...atResume(away, role) } };
}

/**
 * Where the fills take away the step the role stands at (a corrected link closes a follow-up), the
 * interview goes on at the first open one (audit 2026-12-24).
 */
function fillFromLink(session: Session, stored: MasterData): LinkFill {
  const role = session.role;
  if (role === undefined) return { ok: false };
  const fills = session.masterData?.fills ?? {};
  const result = applyMasterData(session.questionnaire, session.form, role, stored, fills[role]);
  if (!result.ok) return { ok: false };
  const skipped = result.skipped.map((skip) => {
    const { message, detail } = transitionMessage(session.form, {
      ok: false,
      code: skip.code,
      detail: skip.detail,
    });
    return `${detail[0] ?? skip.fieldId}: ${message}`;
  });
  const left = columnsLeftOut(result.columnsLeft);
  if (left !== undefined) skipped.push(left);
  const changed = result.applied.length > 0 || result.cleared.length > 0;
  const { tookOver, ...before } = session;
  const labels = fieldsById(session.form.definition);
  const filled = withNewPresets(
    session,
    {
      ...before,
      questionnaire: result.questionnaire,
      dirty: changed || session.dirty,
      masterData: { record: stored, fills: { ...fills, [role]: result.fills } },
    },
    role,
  );
  const stands = (at: Session) => stepsFor(at).some((step) => step.key === session.stepKey);
  const stepGone = changed && stands(session) && !stands(filled);
  return {
    ok: true,
    session: stepGone ? { ...filled, ...atResume(filled, role) } : filled,
    applied: result.applied,
    skipped,
    differing: tookOver ? result.differing.map((id) => fieldLabelIn(labels, id)) : [],
  };
}

/**
 * The role whose proposal (`fromRole.changeable`) the field still holds unchanged, e.g. the IBAN
 * the Kanzlei prefilled; undefined once the answer was changed. `fields`: the index of the form, for
 * a page that asks about every field.
 */
export function proposedBy(
  session: Session,
  fieldId: FieldId,
  fields = fieldsById(session.form.definition),
): string | undefined {
  const role = session.role;
  if (role === undefined) return undefined;
  const { definition } = session.form;
  const from = fields.get(fieldId)?.fromRole;
  if (from?.changeable !== true) return undefined;
  if (presetOf(currentPart(session.questionnaire, role), fieldId) !== 'otherRole') return undefined;
  return roleLabel(definition, from.role);
}

/** Whether the answer to this question is still the one the master-data link filled in. */
export function filledFromLink(session: Session, fieldId: FieldId): boolean {
  const role = session.role;
  if (role === undefined) return false;
  return presetOf(currentPart(session.questionnaire, role), fieldId) === 'link';
}

/** Whether the answer to this question is still the form's own preselection (`initial`). */
export function preselected(session: Session, fieldId: FieldId): boolean {
  const role = session.role;
  if (role === undefined) return false;
  return presetOf(currentPart(session.questionnaire, role), fieldId) === 'initial';
}
