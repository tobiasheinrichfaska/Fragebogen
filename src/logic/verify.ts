// Verification of a questionnaire in honest grades.
// Level 1 "in sich stimmig": a sealed part is recomputed from its stored payload and data.
// Level 2 "bestätigt": an independent record — another role's seal or a station's receipt — names
// the same contentHash. Hashes reveal changes; they do not prove who sealed, because anyone can
// produce a fresh, self-consistent seal.
import { firstNamed, shortened, shortLabel, withDetail } from './issues';
import { canonicalize } from './jcs';
import {
  activeInfoBlocks,
  fieldLabelIn,
  fieldsById,
  fieldsOfRole,
  noticeHash,
  roleOf,
  sealableData,
  typedNameIsPlausible,
} from './form';
import type { FormRegistry } from './formRegistry';
import type {
  FieldId,
  FormDefinition,
  Part,
  PartStatus,
  Questionnaire,
  ReceiptSource,
  RoleId,
  Sha256Hex,
} from './model';
import { normalizePayrollTable } from './normalize';
import { contentHashOf, diffFieldHashes, isEmptyDiff, strokesHashOf, type FieldDiff } from './seal';
import { linkedQuestionnaireIds, mergeHashOf } from './mergeRecord';
import { decodeStrokes, signatureShapeProblem } from './strokes';
import { days, minutes, sameInstant, utcMillis } from './time';

/** Device clocks differ; a receipt may appear slightly before the signature it receives. */
export const CLOCK_TOLERANCE_MS = minutes(15);
/**
 * How many versions of a role, the newest ones, are checked against the fields and notices of the
 * form: that work grows with both, so a small crafted file held the app for half a minute (audit
 * 2026-12-24). No real questionnaire comes near it.
 */
export const MAX_VERSIONS_AGAINST_FORM = 20;
/** A part older than this when it is received may be an old part reused (warning only). */
export const MAX_PART_AGE_AT_RECEIPT_MS = days(90);

export type FindingCode =
  | 'payloadAltered'
  | 'misfiled'
  | 'dataChanged'
  | 'signatureImageChanged'
  | 'statusMismatch'
  | 'chainBroken'
  | 'draftNotLast'
  | 'signatureMissing'
  | 'signatureImplausible'
  | 'unknownDefinition'
  | 'fieldSetMismatch'
  | 'confirmationTextChanged'
  | 'noticeMismatch'
  | 'olderVersionsUnchecked'
  | 'tableUnusual'
  | 'timeInconsistent'
  | 'timeImplausible'
  | 'staleAtReceipt'
  | 'referencesOtherVersion'
  | 'referencesUnknownPart'
  | 'referencesOwnRole'
  | 'linkedByDecision'
  | 'mergeAltered';

export type Severity = 'error' | 'warning';

export const FINDING_SEVERITY: Readonly<Record<FindingCode, Severity>> = {
  payloadAltered: 'error',
  misfiled: 'error',
  dataChanged: 'error',
  signatureImageChanged: 'error',
  statusMismatch: 'error',
  chainBroken: 'error',
  draftNotLast: 'error',
  signatureMissing: 'warning',
  signatureImplausible: 'warning',
  unknownDefinition: 'warning',
  fieldSetMismatch: 'warning',
  confirmationTextChanged: 'warning',
  noticeMismatch: 'warning',
  olderVersionsUnchecked: 'warning',
  tableUnusual: 'warning',
  timeInconsistent: 'warning',
  timeImplausible: 'warning',
  staleAtReceipt: 'warning',
  referencesOtherVersion: 'warning',
  referencesUnknownPart: 'warning',
  referencesOwnRole: 'warning',
  linkedByDecision: 'warning',
  mergeAltered: 'error',
};

export const FINDING_MESSAGES: Readonly<Record<FindingCode, string>> = {
  payloadAltered:
    'Datensatz verändert: Das Siegel passt nicht mehr zu seinem Inhalt. Ein Feldvergleich ist nicht möglich.',
  misfiled:
    'Falsch einsortiert: Das Siegel gehört zu einem anderen Fragebogen, Formular oder einer anderen Rolle.',
  dataChanged: 'Nach dem Abschluss geändert: Diese Felder passen nicht mehr zum Siegel.',
  signatureImageChanged: 'Das Unterschriftsbild wurde verändert.',
  statusMismatch: 'Der angegebene Status passt nicht zum Siegel.',
  chainBroken: 'Die Fassungen dieser Rolle bilden keine lückenlose Kette.',
  draftNotLast: 'Ein Entwurf steht vor einer abgeschlossenen Fassung.',
  signatureMissing: 'Für diese Rolle ist eine Unterschrift vorgesehen, das Siegel enthält keine.',
  signatureImplausible: 'Die Unterschrift ist unplausibel kurz.',
  unknownDefinition:
    'Diese Formularversion ist der App nicht bekannt. Felder und Hinweise wurden nicht gegen das Formular geprüft.',
  fieldSetMismatch: 'Die gesiegelten Felder entsprechen nicht dem Formular.',
  confirmationTextChanged: 'Der bestätigte Text weicht vom Formular ab.',
  noticeMismatch: 'Die Kenntnisnahmen passen nicht zu den Hinweisen des Formulars.',
  olderVersionsUnchecked:
    'Ungewöhnlich viele Fassungen: Felder und Hinweise der ältesten wurden nicht gegen das Formular geprüft.',
  tableUnusual:
    'Eine Lohntabelle steht anders in der Datei, als die App sie schreibt. Einträge können fehlen oder falsch summiert sein.',
  timeInconsistent: 'Ortszeit und UTC-Zeit einer Zeitangabe widersprechen sich.',
  timeImplausible: 'Die Zeitangaben sind nicht plausibel.',
  staleAtReceipt: 'Der Teil war beim Eingang ungewöhnlich alt.',
  referencesOtherVersion: 'Der Verweis gilt einer älteren Fassung.',
  referencesUnknownPart: 'Der Verweis gilt einer Fassung, die nicht vorliegt.',
  referencesOwnRole: 'Der Verweis gilt einem Teil derselben Rolle. Er zählt nicht als Bestätigung.',
  linkedByDecision:
    'Zugeordnet durch Entscheidung bei der Zusammenführung – es gibt keine kryptografische Verknüpfung.',
  mergeAltered:
    'Der Zusammenführungsvermerk passt nicht mehr zu seinem Hash: Quellen, Entscheidungen oder Eingangsvermerke wurden verändert.',
};

/** What a finding is about, in a few words, e.g. „Nach dem Abschluss geändert“. */
export const findingInShort = (code: FindingCode): string =>
  FINDING_MESSAGES[code].split(/[:.]/)[0] ?? '';

export type PartLevel = 'draft' | 'invalid' | 'consistent' | 'confirmed';

export const LEVEL_LABELS: Readonly<Record<PartLevel, string>> = {
  draft: 'Entwurf, nicht abgeschlossen',
  invalid: 'Verändert oder fehlerhaft',
  consistent: 'In sich stimmig',
  confirmed: 'Bestätigt',
};

/** The state of a part in the words of the screens. */
const STATUS_LABELS: Readonly<Record<PartStatus, string>> = {
  draft: 'Entwurf',
  sealed: 'abgeschlossen',
  signed: 'unterschrieben',
};

export interface Finding {
  code: FindingCode;
  severity: Severity;
  role?: RoleId;
  version?: number;
  detail: readonly string[];
}

export type Confirmation =
  { kind: 'seal'; role: RoleId } | { kind: 'receipt'; station: string; source: ReceiptSource };

export interface PartVerdict {
  role: RoleId;
  /** Index within the role's versions. */
  position: number;
  status: PartStatus;
  version?: number;
  contentHash?: Sha256Hex;
  /** Latest sealed version of its role. */
  current: boolean;
  level: PartLevel;
  findings: Finding[];
  confirmations: Confirmation[];
  fieldDiff?: FieldDiff;
}

export interface Verdict {
  level: 'ok' | 'warnings' | 'invalid';
  parts: PartVerdict[];
  /** Findings about the questionnaire as a whole (definition, receipts). */
  findings: Finding[];
}

export interface VerifyOptions {
  /** Without a registry, fields and notices are not checked against the form definition. */
  registry?: FormRegistry;
  clockToleranceMs?: number;
  maxPartAgeAtReceiptMs?: number;
}

function finding(
  code: FindingCode,
  detail: readonly string[] = [],
  role?: RoleId,
  version?: number,
): Finding {
  return {
    code,
    severity: FINDING_SEVERITY[code],
    ...(role === undefined ? {} : { role }),
    ...(version === undefined ? {} : { version }),
    detail,
  };
}

const hasErrors = (findings: readonly Finding[]) => findings.some((f) => f.severity === 'error');

export function verifyQuestionnaire(
  questionnaire: Questionnaire,
  options: VerifyOptions = {},
): Verdict {
  const tolerance = options.clockToleranceMs ?? CLOCK_TOLERANCE_MS;
  const maxAge = options.maxPartAgeAtReceiptMs ?? MAX_PART_AGE_AT_RECEIPT_MS;
  const global: Finding[] = [];
  const definition = resolveDefinition(questionnaire, options.registry, global);
  const fields: Fields = definition ? fieldsById(definition) : new Map();
  const roleName = roleNames(definition);
  const linked = linkedQuestionnaireIds(questionnaire);
  if (
    (questionnaire.mergeRecord !== undefined || questionnaire.mergeHash !== undefined) &&
    questionnaire.mergeHash !== mergeHashOf(questionnaire)
  ) {
    global.push(finding('mergeAltered'));
  }

  const parts: PartVerdict[] = [];
  const sealedParts = new Map<PartVerdict, Part>();
  for (const [role, versions] of Object.entries(questionnaire.parts)) {
    const unchecked = versions.length - MAX_VERSIONS_AGAINST_FORM;
    if (definition && unchecked > 0) {
      global.push(
        finding('olderVersionsUnchecked', [`${roleName(role)}: ${unchecked} ältere`], role),
      );
    }
    const verdicts = versions.map((part, position) =>
      checkPart(
        questionnaire,
        role,
        part,
        position,
        position === versions.length - 1,
        definition,
        fields,
        roleName,
        position >= unchecked,
        linked,
      ),
    );
    checkChain(versions, verdicts);
    const current = verdicts.filter((v) => v.contentHash !== undefined).at(-1);
    if (current) {
      current.current = true;
      const tables = definition
        ? unusualTables(definition, role, versions[current.position]?.data ?? {})
        : [];
      if (tables.length > 0) {
        current.findings.push(finding('tableUnusual', tables, role, current.version));
      }
    }
    verdicts.forEach((verdict, i) => {
      const part = versions[i];
      if (part?.seal) sealedParts.set(verdict, part);
    });
    parts.push(...verdicts);
  }

  confirmByOtherSeals(sealedParts, roleName, tolerance);
  confirmByReceipts(questionnaire, sealedParts, roleName, global, tolerance, maxAge);

  for (const verdict of parts) {
    if (hasErrors(verdict.findings)) verdict.level = 'invalid';
    else if (verdict.status === 'draft' && verdict.contentHash === undefined)
      verdict.level = 'draft';
    else verdict.level = verdict.confirmations.length > 0 ? 'confirmed' : 'consistent';
  }
  const all = [...global, ...parts.flatMap((v) => v.findings)];
  const level = hasErrors(all) ? 'invalid' : all.length > 0 ? 'warnings' : 'ok';
  return { level, parts, findings: global };
}

/**
 * The payroll tables a file holds in another form than the app stores: what does not fit is left out on
 * screen and in the sums, so a table made elsewhere could hide a value (audit 2026-12-27).
 */
function unusualTables(definition: FormDefinition, role: RoleId, data: Part['data']): string[] {
  return fieldsOfRole(definition, role).flatMap((field) => {
    const value = data[field.id] ?? null;
    if (field.type !== 'payrollTable' || value === null) return [];
    const stored = normalizePayrollTable(field, value);
    return stored.ok && canonicalize(stored.value) === canonicalize(value) ? [] : [field.label];
  });
}

function resolveDefinition(
  questionnaire: Questionnaire,
  registry: FormRegistry | undefined,
  global: Finding[],
): FormDefinition | undefined {
  if (!registry) return undefined;
  const { form } = questionnaire;
  const registered = registry.byHash(form.definitionHash);
  if (!registered) {
    global.push(finding('unknownDefinition', [`${form.id} ${form.version}`]));
    return undefined;
  }
  const { id, version } = registered.definition;
  if (id !== form.id || version !== form.version) {
    global.push(
      finding('misfiled', [
        `Formular ${form.id} ${form.version} trägt den Hash von ${id} ${version}`,
      ]),
    );
  }
  return registered.definition;
}

function checkPart(
  questionnaire: Questionnaire,
  role: RoleId,
  part: Part,
  position: number,
  isLast: boolean,
  definition: FormDefinition | undefined,
  fields: Fields,
  roleName: RoleName,
  checkContent: boolean,
  linked: ReadonlySet<string>,
): PartVerdict {
  const verdict: PartVerdict = {
    role,
    position,
    status: part.status,
    current: false,
    level: 'consistent',
    findings: [],
    confirmations: [],
  };
  const version = part.seal?.payload.version;
  const add = (code: FindingCode, detail: readonly string[] = []) => {
    verdict.findings.push(finding(code, detail, role, version));
  };
  if (part.role !== role) add('misfiled', [`Teil trägt Rolle ${roleName(part.role)}`]);

  if (!part.seal) {
    if (part.status !== 'draft')
      add('statusMismatch', [`„${STATUS_LABELS[part.status]}“ ohne Siegel`]);
    if (!isLast) add('draftNotLast');
    return verdict;
  }

  const { payload, contentHash } = part.seal;
  verdict.version = payload.version;
  verdict.contentHash = contentHash;
  if (contentHashOf(payload) !== contentHash) {
    add('payloadAltered');
    return verdict;
  }

  if (payload.questionnaireId !== questionnaire.questionnaireId) {
    if (linked.has(payload.questionnaireId)) add('linkedByDecision', [payload.questionnaireId]);
    else add('misfiled', ['Fragebogen-ID']);
  }
  if (canonicalize(payload.form) !== canonicalize(questionnaire.form))
    add('misfiled', ['Formular']);
  if (payload.role !== role) add('misfiled', [`Siegel nennt Rolle ${roleName(payload.role)}`]);

  const expectedStatus = payload.signature ? 'signed' : 'sealed';
  if (part.status !== expectedStatus)
    add('statusMismatch', [
      `angegeben „${STATUS_LABELS[part.status]}“, laut Siegel „${STATUS_LABELS[expectedStatus]}“`,
    ]);

  const diff = diffFieldHashes(payload, part.data);
  if (!isEmptyDiff(diff)) {
    verdict.fieldDiff = diff;
    add('dataChanged', describeDiff(diff, fields));
  }

  const signature = payload.signature;
  if (signature?.method === 'drawn') {
    const strokes = part.signatureStrokes;
    if (strokes === undefined) add('signatureImageChanged', ['Striche fehlen']);
    else if (strokesHashOf(strokes) !== signature.strokesHash) add('signatureImageChanged');
    else {
      const decoded = decodeStrokes(strokes);
      if (!decoded.ok) add('signatureImageChanged', ['Striche nicht lesbar']);
      else if (signatureShapeProblem(decoded.strokes)) add('signatureImplausible', ['gezeichnet']);
    }
  } else if (part.signatureStrokes !== undefined) {
    add('signatureImageChanged', ['Striche ohne gezeichnete Unterschrift']);
  }
  if (signature?.method === 'typed' && !typedNameIsPlausible(signature.typedName)) {
    add('signatureImplausible', ['getippt']);
  }

  const note = payload.systemNote;
  if (!sameInstant(note.signedAtLocal, note.signedAtUtc)) add('timeInconsistent', ['Unterschrift']);

  // Against the wrong container the definition checks would only produce follow-up noise.
  const misfiled = verdict.findings.some((f) => f.code === 'misfiled');
  if (definition && !misfiled)
    checkAgainstDefinition(definition, fields, role, part, isEmptyDiff(diff), checkContent, add);
  return verdict;
}

function checkAgainstDefinition(
  definition: FormDefinition,
  fields: Fields,
  role: RoleId,
  part: Part,
  dataIntact: boolean,
  checkContent: boolean,
  add: (code: FindingCode, detail?: readonly string[]) => void,
): void {
  const payload = part.seal?.payload;
  const roleDefinition = roleOf(definition, role);
  if (!payload) return;
  if (!roleDefinition) {
    add('misfiled', [`Rolle ${role} gehört nicht zum Formular`]);
    return;
  }
  if (payload.confirmationText !== roleDefinition.confirmationText) add('confirmationTextChanged');
  if (roleDefinition.signature === 'required' && !payload.signature) add('signatureMissing');
  if (!checkContent) return;
  if (dataIntact) {
    const expected = Object.keys(sealableData(definition, role, part.data)).sort();
    const sealed = Object.keys(payload.fieldHashes).sort();
    if (canonicalize(expected) !== canonicalize(sealed)) {
      const sealedIds = new Set(sealed);
      const expectedIds = new Set(expected);
      const differing = [
        ...expected
          .filter((id) => !sealedIds.has(id))
          .map((id) => `nicht gesiegelt: ${fieldName(fields, id)}`),
        ...sealed
          .filter((id) => !expectedIds.has(id))
          .map((id) => `nicht vorgesehen: ${fieldName(fields, id)}`),
      ];
      add('fieldSetMismatch', firstNamed(differing));
    }
  }
  const byId = (a: string, b: string) => (a < b ? -1 : 1);
  const expected = activeInfoBlocks(definition, role, part.data).sort((a, b) => byId(a.id, b.id));
  const sealedNotices = [...payload.acknowledgements].sort((a, b) =>
    byId(a.infoBlockId, b.infoBlockId),
  );
  const expectedNotices = () =>
    expected.map((block) => ({
      infoBlockId: block.id,
      kind: block.acknowledgement,
      textHash: noticeHash(block),
    }));
  // Hashed only when their number fits: a crafted form has thousands (audit 2026-12-24).
  if (
    expected.length !== sealedNotices.length ||
    canonicalize(expectedNotices()) !== canonicalize(sealedNotices)
  ) {
    add('noticeMismatch', firstNamed(expected.map((block) => shortLabel(block.title))));
  }
}

type Fields = ReturnType<typeof fieldsById>;

/** The field's label, its id where the form is not known; a crafted form may have one of any length. */
const fieldName = (fields: Fields, id: FieldId): string => shortLabel(fieldLabelIn(fields, id));

type RoleName = (role: RoleId) => string;

/**
 * The role's label, its id where the form or the role is not known. Looked up once: a crafted file may
 * name thousands of received parts.
 */
function roleNames(definition: FormDefinition | undefined): RoleName {
  const labels = new Map(definition?.roles.map((role) => [role.id, shortLabel(role.label)]));
  return (role) => labels.get(role) ?? role;
}

function describeDiff(diff: FieldDiff, fields: Fields): string[] {
  return firstNamed([
    ...diff.changed.map((id) => `geändert: ${fieldName(fields, id)}`),
    ...diff.missing.map((id) => `fehlt: ${fieldName(fields, id)}`),
    ...diff.extra.map((id) => `hinzugefügt: ${fieldName(fields, id)}`),
  ]);
}

/** Versions of a role: numbered 1…n in order, each superseding the one before. */
function checkChain(versions: readonly Part[], verdicts: readonly PartVerdict[]): void {
  let previous: Part | undefined;
  let expectedVersion = 1;
  versions.forEach((part, i) => {
    const verdict = verdicts[i];
    if (!part.seal || !verdict) return;
    const { payload } = part.seal;
    const problems: string[] = [];
    if (payload.version !== expectedVersion) {
      problems.push(`Fassung ${payload.version} an Stelle ${expectedVersion}`);
    }
    const expectedSupersedes = previous?.seal?.contentHash;
    if (payload.supersedes !== expectedSupersedes) {
      problems.push(
        expectedSupersedes
          ? 'Verweis auf die Vorfassung stimmt nicht'
          : 'Verweis auf eine fehlende Vorfassung',
      );
    }
    if (problems.length > 0) {
      verdict.findings.push(finding('chainBroken', problems, verdict.role, payload.version));
    }
    previous = part;
    expectedVersion += 1;
  });
}

function signedAt(part: Part): number | undefined {
  const utc = part.seal?.payload.systemNote.signedAtUtc;
  return utc === undefined ? undefined : utcMillis(utc);
}

function findSealed(
  sealedParts: ReadonlyMap<PartVerdict, Part>,
  role: RoleId,
  contentHash: Sha256Hex,
): PartVerdict | undefined {
  for (const verdict of sealedParts.keys()) {
    if (verdict.role === role && verdict.contentHash === contentHash) return verdict;
  }
  return undefined;
}

/** Level 2 by the hash chain: a valid seal of another role lists the part it had received. */
function confirmByOtherSeals(
  sealedParts: ReadonlyMap<PartVerdict, Part>,
  roleName: RoleName,
  tolerance: number,
): void {
  for (const [receiver, part] of sealedParts) {
    if (hasErrors(receiver.findings) || !part.seal) continue;
    const ownSignedAt = signedAt(part);
    for (const received of part.seal.payload.receivedParts) {
      const label = `${roleName(received.role)} ${received.contentHash.slice(0, 12)}`;
      const add = (code: FindingCode, detail: readonly string[]) => {
        receiver.findings.push(finding(code, detail, receiver.role, receiver.version));
      };
      // The app never seals this: a station does not receive its own part (audit 2026-12-24).
      if (received.role === receiver.role) {
        add('referencesOwnRole', [label]);
        continue;
      }
      if (!sameInstant(received.receivedAtLocal, received.receivedAtUtc)) {
        add('timeInconsistent', [`Eingang ${label}`]);
      }
      const receivedAt = utcMillis(received.receivedAtUtc);
      if (
        receivedAt !== undefined &&
        ownSignedAt !== undefined &&
        receivedAt > ownSignedAt + tolerance
      ) {
        add('timeImplausible', [`Eingang ${label} nach der eigenen Unterschrift`]);
      }
      const target = findSealed(sealedParts, received.role, received.contentHash);
      if (!target) {
        add('referencesUnknownPart', [label]);
        continue;
      }
      if (!hasErrors(target.findings))
        target.confirmations.push({ kind: 'seal', role: receiver.role });
      if (!target.current)
        add('referencesOtherVersion', [
          `${roleName(received.role)}, Fassung ${target.version ?? '?'}`,
        ]);
      const targetPart = sealedParts.get(target);
      const targetSignedAt = targetPart && signedAt(targetPart);
      if (
        targetSignedAt !== undefined &&
        receivedAt !== undefined &&
        targetSignedAt > receivedAt + tolerance
      ) {
        add('timeImplausible', [`Eingang ${label} vor dessen Unterschrift`]);
      }
    }
  }
}

const MAX_STATION_LENGTH = 80;

/** A station's name for findings and confirmations, which repeat it for every part. */
const shortStation = (station: string) => shortened(station, MAX_STATION_LENGTH);

/** Level 2 by receipts: a station (e.g. the Kanzlei or the DATEV filing) recorded the hash. */
function confirmByReceipts(
  questionnaire: Questionnaire,
  sealedParts: ReadonlyMap<PartVerdict, Part>,
  roleName: RoleName,
  global: Finding[],
  tolerance: number,
  maxAge: number,
): void {
  for (const receipt of questionnaire.receipts) {
    const name = shortStation(receipt.station);
    const station = `${name} (${receipt.source})`;
    if (!sameInstant(receipt.receivedAtLocal, receipt.receivedAtUtc)) {
      global.push(finding('timeInconsistent', [`Eingangsvermerk ${station}`]));
    }
    const receivedAt = utcMillis(receipt.receivedAtUtc);
    for (const ref of receipt.parts) {
      const label = `${station}: ${roleName(ref.role)} ${ref.contentHash.slice(0, 12)}`;
      const target = findSealed(sealedParts, ref.role, ref.contentHash);
      if (!target) {
        global.push(finding('referencesUnknownPart', [label]));
        continue;
      }
      if (!hasErrors(target.findings)) {
        target.confirmations.push({
          kind: 'receipt',
          station: name,
          source: receipt.source,
        });
      }
      if (!target.current) {
        global.push(
          finding('referencesOtherVersion', [`${label}, Fassung ${target.version ?? '?'}`]),
        );
      }
      const targetPart = sealedParts.get(target);
      const targetSignedAt = targetPart && signedAt(targetPart);
      if (targetSignedAt === undefined || receivedAt === undefined) continue;
      if (targetSignedAt > receivedAt + tolerance) {
        global.push(finding('timeImplausible', [`${label}: Eingang vor der Unterschrift`]));
      } else if (receivedAt - targetSignedAt > maxAge) {
        const age = Math.floor((receivedAt - targetSignedAt) / days(1));
        global.push(finding('staleAtReceipt', [`${label}: ${age} Tage`]));
      }
    }
  }
}

export function allFindings(verdict: Verdict): Finding[] {
  return [...verdict.findings, ...verdict.parts.flatMap((part) => part.findings)];
}

const MAX_FINDINGS_NAMED = 20;

/**
 * The findings as people read them, on the screen and on the check sheet: the first ones only, a
 * crafted file must not flood either (audit 2026-12-24). When some are left out, errors go first.
 */
export function findingLines(verdict: Verdict): string[] {
  const all = allFindings(verdict);
  const more = all.length - MAX_FINDINGS_NAMED;
  const errors = all.filter((f) => f.severity === 'error');
  const named =
    more > 0
      ? [...errors, ...all.filter((f) => f.severity !== 'error')].slice(0, MAX_FINDINGS_NAMED)
      : all;
  const lines = named.map((f) => withDetail(FINDING_MESSAGES[f.code], f.detail));
  return more > 0 ? [...lines, `… und ${more} weitere`] : lines;
}
