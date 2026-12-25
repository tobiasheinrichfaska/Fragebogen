// An interrupted questionnaire kept in the browser (Tobias 2026-11-04, replaces "the browser stores
// nothing"): the browser holds exactly what is not saved anywhere else — unsaved changes are kept,
// a PDF, an interim file, discarding or closing removes them — for at most 7 days, and only in the
// hosted app (https). Never in a downloaded copy opened from file://: there every local HTML file
// shares one storage. Never a cookie: it would travel to the web server with every request.
// Written at once on every change (a delayed save lost the last answer when the page closed, found
// 2026-11-04), so the record holds the questionnaire, how its sealed parts reached this device and the
// master-data link that fills it (gone from the address bar by then); the form comes from the app by
// its hash, its text only when the app does not carry it.
import { canonicalize } from './jcs';
import { canonicalHash, SHA256_HEX } from './hash';
import { PACKAGE_FORMAT, PACKAGE_FORMAT_VERSION } from './dataPackage';
import { Decoder } from './decode';
import { ID } from './formDefinition';
import { MASTER_DATA_FILL_STATES, type MasterData, type MasterDataFill } from './masterData';
import { RECEIVED_SOURCES, type FormDefinition, type Sha256Hex } from './model';
import { decodeFieldValue } from './questionnaireFile';
import type { Arrival, Session } from './session';
import { sameInstant } from './time';

export const RESUME_FORMAT = 'fragebogen-merker' as const;
export const RESUME_VERSION = 2;
export const RESUME_MAX_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ResumeRecord {
  format: typeof RESUME_FORMAT;
  version: typeof RESUME_VERSION;
  /** UTC time of the last save (device clock). */
  savedAt: string;
  /** Title of the form, shown in the offer before anything is decoded. */
  title: string;
  definitionHash: string;
  /** The questionnaire as canonical JSON (RFC 8785). */
  questionnaireText: string;
  /** The form definition as canonical JSON — only when the app does not carry the form. */
  definitionText?: string;
  /**
   * When and how each sealed part reached this device (`Session.arrivals`), as canonical JSON: the
   * next seal states it. Absent in a record written before 2026-12-24.
   */
  arrivalsText?: string;
  /**
   * The master-data link of the visit and what it did (`Session.masterData`), as canonical JSON.
   * Absent without a link and in a record written before 2026-12-25.
   */
  masterDataText?: string;
  /** SHA-256 of the record without this field: a damaged entry is dropped, never half read. */
  check: string;
}

/** Only the hosted app keeps anything; file:// and anything else never. */
export function resumeAllowed(protocol: string): boolean {
  return protocol === 'https:';
}

export type ResumeAction = 'save' | 'clear' | 'none';

/**
 * What the browser storage should do after the app's state changed. While an offer to continue an
 * earlier questionnaire is open, nothing is written — the earlier one must not be overwritten.
 */
export function resumeAction(input: {
  allowed: boolean;
  offerOpen: boolean;
  session: { dirty: boolean } | undefined;
}): ResumeAction {
  if (!input.allowed || input.offerOpen) return 'none';
  if (!input.session) return 'clear';
  return input.session.dirty ? 'save' : 'clear';
}

type Body = Omit<ResumeRecord, 'check'>;
type Arrivals = Readonly<Record<Sha256Hex, Arrival>>;
type LinkData = NonNullable<Session['masterData']>;

/** The record with its check (also for tests that move a record in time). */
export function sealed(body: Body): ResumeRecord {
  return { ...body, check: canonicalHash(body) };
}

export function resumeRecord(input: {
  title: string;
  definitionHash: string;
  questionnaire: unknown;
  /** Given only when the app does not carry the form. */
  definition?: FormDefinition;
  arrivals: Arrivals;
  masterData?: LinkData | undefined;
  savedAt: string;
}): ResumeRecord {
  return sealed({
    format: RESUME_FORMAT,
    version: RESUME_VERSION,
    savedAt: input.savedAt,
    title: input.title,
    definitionHash: input.definitionHash,
    questionnaireText: canonicalize(input.questionnaire),
    ...(input.definition === undefined ? {} : { definitionText: canonicalize(input.definition) }),
    arrivalsText: canonicalize(input.arrivals),
    ...(input.masterData === undefined ? {} : { masterDataText: canonicalize(input.masterData) }),
  });
}

/**
 * The data package text the app opens like an interim file (decoded and verified there): the
 * questionnaire with the form the app carries, else the stored form text; undefined when neither.
 */
export function resumePackageText(
  record: ResumeRecord,
  carried: (hash: string) => FormDefinition | undefined,
): string | undefined {
  let questionnaire: unknown;
  let definition: unknown = carried(record.definitionHash);
  try {
    questionnaire = JSON.parse(record.questionnaireText);
    if (definition === undefined && record.definitionText !== undefined) {
      definition = JSON.parse(record.definitionText);
    }
  } catch {
    return undefined;
  }
  if (definition === undefined) return undefined;
  return canonicalize({
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    questionnaire,
    definition,
  });
}

function decodeArrivals(text: string): Arrivals | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  const d = new Decoder();
  const arrivals = d.record(raw, 'arrivals', SHA256_HEX, (value, path): Arrival | undefined => {
    const o = d.object(value, path, ['local', 'utc', 'source', 'fileSha256']);
    if (!o) return undefined;
    const local = d.string(o.local, `${path}.local`);
    const utc = d.string(o.utc, `${path}.utc`);
    const source = d.literal(o.source, `${path}.source`, RECEIVED_SOURCES);
    const fileSha256 =
      o.fileSha256 === undefined
        ? undefined
        : d.string(o.fileSha256, `${path}.fileSha256`, SHA256_HEX);
    if (local === undefined || utc === undefined || source === undefined) return undefined;
    if (!sameInstant(local, utc)) return d.report(path, 'local and utc are different instants');
    return { local, utc, source, ...(fileSha256 === undefined ? {} : { fileSha256 }) };
  });
  return d.issues.length === 0 ? arrivals : undefined;
}

/** How the sealed parts of a kept questionnaire reached this device; empty in an older record. */
export function resumeArrivals(record: ResumeRecord): Arrivals {
  return (
    (record.arrivalsText === undefined ? undefined : decodeArrivals(record.arrivalsText)) ?? {}
  );
}

/**
 * The master-data link a kept questionnaire was filled from; undefined without one. One that cannot
 * be read is left out: the questionnaire itself does not depend on it. So is one other than the link
 * the app was opened with now (`visit`); the same link opened again goes on like after a reload.
 */
export function resumeMasterData(record: ResumeRecord, visit?: MasterData): LinkData | undefined {
  if (record.masterDataText === undefined) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(record.masterDataText);
  } catch {
    return undefined;
  }
  const d = new Decoder();
  const o = d.object(raw, 'masterData', ['record', 'fills']);
  if (!o) return undefined;
  const link = d.record(o.record, 'record', ID, (value, path) => decodeFieldValue(d, value, path));
  const fills = d.record(o.fills, 'fills', ID, (ofRole, rolePath) =>
    d.record(ofRole, rolePath, ID, (value, path): MasterDataFill | undefined => {
      const fill = d.object(value, path, ['key', 'value', 'state']);
      if (!fill) return undefined;
      const key = d.string(fill.key, `${path}.key`, ID);
      const filled = decodeFieldValue(d, fill.value, `${path}.value`);
      const state = d.literal(fill.state, `${path}.state`, MASTER_DATA_FILL_STATES);
      if (key === undefined || filled === undefined || state === undefined) return undefined;
      return { key, value: filled, state };
    }),
  );
  if (d.issues.length > 0 || link === undefined || fills === undefined) return undefined;
  if (visit !== undefined && canonicalize(visit) !== canonicalize(link)) return undefined;
  return { record: link, fills };
}

export type ResumeRead =
  | { kind: 'none' }
  | { kind: 'found'; record: ResumeRecord }
  | { kind: 'expired'; savedAt: string }
  | { kind: 'outdated' }
  | { kind: 'damaged' };

const OPTIONAL_KEYS: readonly string[] = ['arrivalsText', 'definitionText', 'masterDataText'];
const KEYS = [
  'check',
  'definitionHash',
  'format',
  'questionnaireText',
  'savedAt',
  'title',
  'version',
] as const;

/** Reads what the storage holds; anything malformed or changed is "damaged", never trusted. */
export function readResume(raw: string | null, now: string): ResumeRead {
  if (raw === null) return { kind: 'none' };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: 'damaged' };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { kind: 'damaged' };
  }
  const o = value as Record<string, unknown>;
  if (o.format !== RESUME_FORMAT) return { kind: 'damaged' };
  // A record of an earlier app version (version 1 kept the whole package): not read, dropped.
  if (o.version !== RESUME_VERSION) return { kind: 'outdated' };
  const keys = Object.keys(o).filter((key) => !OPTIONAL_KEYS.includes(key));
  if (keys.sort().join(',') !== KEYS.join(',')) return { kind: 'damaged' };
  const texts = [...KEYS.filter((key) => key !== 'version'), ...OPTIONAL_KEYS];
  if (texts.some((key) => o[key] !== undefined && typeof o[key] !== 'string')) {
    return { kind: 'damaged' };
  }
  const record = o as unknown as ResumeRecord;
  const saved = Date.parse(record.savedAt);
  if (Number.isNaN(saved)) return { kind: 'damaged' };
  const { check, ...body } = record;
  if (canonicalHash(body) !== check) return { kind: 'damaged' };
  if (record.arrivalsText !== undefined && !decodeArrivals(record.arrivalsText)) {
    return { kind: 'damaged' };
  }
  if (Date.parse(now) - saved > RESUME_MAX_DAYS * DAY_MS) {
    return { kind: 'expired', savedAt: record.savedAt };
  }
  return { kind: 'found', record };
}
