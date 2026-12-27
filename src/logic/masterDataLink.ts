// Master data carried in a bookmark link (Tobias, 2026-10-29: option C, no browser storage). The
// app address gets a fragment such as #stammdaten=1&betriebsnummer=12345671&firma=Beispiel+GmbH;
// with formular=sofortmeldung it opens a new questionnaire of that form at once (Tobias
// 2026-11-03) — the form id only, never a version, so the link keeps working with new versions. Such a
// link may also preselect single questions of that form: feld.agUrlaubstage=30 (Tobias 2026-12-26).
// A fragment never reaches the server, but it stays in bookmarks and the browser history, which
// is acceptable for the employer's own data only. Parsing is strict and all-or-nothing; the
// result is still untrusted and goes through applyMasterData (setValue) like typed input.
import { FORM_ID } from './formDefinition';
import { fieldOfKey, LINK_KEY, type MasterData } from './masterData';
import { MASTER_DATA_END_KEY, MASTER_DATA_FORM_KEY } from './model';

const MARKER = 'stammdaten';
export const MASTER_DATA_LINK_VERSION = '1';
/**
 * Longest fragment accepted or produced. Links of up to 64,000 characters arrived whole in the owner's
 * tests of 2026-12-26; a bookmark needs far less, and every one is read at the start of the app.
 */
export const MASTER_DATA_LINK_MAX_LENGTH = 8000;
export const MASTER_DATA_LINK_MAX_KEYS = 200;

export type MasterDataLinkIssue =
  | 'tooLong'
  | 'unknownVersion'
  | 'tooManyKeys'
  | 'invalidKey'
  | 'formMissing'
  | 'duplicateKey'
  | 'emptyValue'
  | 'unreadableValue'
  | 'cutOff';

export const MASTER_DATA_LINK_MESSAGES: Readonly<Record<MasterDataLinkIssue, string>> = {
  tooLong: 'Der Link ist zu lang für Stammdaten. Bitte einen neuen Link erzeugen.',
  unknownVersion:
    'Dieser Stammdaten-Link stammt aus einer anderen Version der App und kann nicht gelesen werden.',
  tooManyKeys: 'Der Link enthält zu viele Angaben für Stammdaten.',
  invalidKey: 'Der Link enthält eine unbekannte oder ungültige Angabe.',
  formMissing:
    'Der Link belegt einzelne Fragen vor, nennt aber kein Formular. Bitte einen neuen Link erzeugen.',
  duplicateKey: 'Der Link enthält eine Angabe doppelt.',
  emptyValue: 'Der Link enthält eine leere Angabe.',
  unreadableValue: 'Der Link ist beschädigt: Eine Angabe lässt sich nicht lesen.',
  cutOff:
    'Der Link ist unvollständig: Am Ende fehlt etwas, zum Beispiel weil ihn ein Programm abgeschnitten hat. Bitte den ganzen Link öffnen.',
};

const isReserved = (key: string) => key === MASTER_DATA_FORM_KEY || key === MASTER_DATA_END_KEY;
const holdsSingle = (data: MasterData) =>
  Object.keys(data).some((key) => fieldOfKey(key) !== undefined);

/** What URLSearchParams yields for a broken percent-encoding. */
const REPLACEMENT_CHARACTER = '\u{FFFD}';

export type MasterDataLinkResult =
  | { ok: true; fragment: string }
  | { ok: false; issue: MasterDataLinkIssue; detail: readonly string[] };

/**
 * The fragment (with "#") for a bookmark; keys sorted, so equal data gives an equal link. `form`:
 * the form the link opens as a new questionnaire.
 */
export function masterDataFragment(data: MasterData, form?: string): MasterDataLinkResult {
  const entries = Object.entries(data).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (entries.length > MASTER_DATA_LINK_MAX_KEYS) {
    return { ok: false, issue: 'tooManyKeys', detail: [String(entries.length)] };
  }
  const params = new URLSearchParams([[MARKER, MASTER_DATA_LINK_VERSION]]);
  if (form !== undefined) {
    if (!FORM_ID.test(form)) return { ok: false, issue: 'invalidKey', detail: [form] };
    params.append(MASTER_DATA_FORM_KEY, form);
  }
  for (const [key, value] of entries) {
    if (typeof value !== 'string') {
      throw new RangeError(`Master datum "${key}" is not a text value`);
    }
    if (!LINK_KEY.test(key) || isReserved(key)) {
      return { ok: false, issue: 'invalidKey', detail: [key] };
    }
    // The same field id may ask something else in another form.
    if (fieldOfKey(key) !== undefined && form === undefined) {
      return { ok: false, issue: 'formMissing', detail: [key] };
    }
    if (value === '') return { ok: false, issue: 'emptyValue', detail: [key] };
    params.append(key, value);
  }
  // Cut off in the middle of an amount, it would still read, and nobody is asked for the amount again
  // (audit 2026-12-27).
  if (holdsSingle(data)) params.append(MASTER_DATA_END_KEY, String(entries.length));
  const fragment = `#${params.toString()}`;
  return fragment.length > MASTER_DATA_LINK_MAX_LENGTH
    ? { ok: false, issue: 'tooLong', detail: [String(fragment.length)] }
    : { ok: true, fragment };
}

/**
 * Where a link made for someone else points: this page when it is hosted, otherwise (a file on
 * this computer) the configured app address — a file path would lead nowhere on another device.
 */
export function masterDataLinkBase(page: string, appAddress: string | undefined): string {
  const address = page.split('#')[0] ?? '';
  return address.startsWith('https:') || appAddress === undefined ? address : appAddress;
}

/** The part of a pasted link or fragment from "#" on (the whole text without one). */
export function fragmentOf(pasted: string): string {
  const text = pasted.trim();
  const at = text.indexOf('#');
  return at === -1 ? text : text.slice(at);
}

export type ParsedMasterDataLink =
  | {
      ok: true;
      data: MasterData | undefined;
      form?: string;
      /** Set for a link with single answers that does not say where it ends: made before 2026-12-27, or cut off. */
      endMissing?: true;
    }
  | { ok: false; issue: MasterDataLinkIssue; detail: readonly string[] };

/**
 * Reads master data from a location hash (with or without "#"). A hash without the marker is not
 * a master-data link (`data: undefined`); a marked but malformed one is refused as a whole. `form`:
 * the form the link opens, if it names one.
 */
export function parseMasterDataFragment(hash: string): ParsedMasterDataLink {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(body);
  const versions = params.getAll(MARKER);
  if (versions.length === 0) return { ok: true, data: undefined };
  if (body.length + 1 > MASTER_DATA_LINK_MAX_LENGTH) {
    return { ok: false, issue: 'tooLong', detail: [String(body.length + 1)] };
  }
  if (versions.length > 1 || versions[0] !== MASTER_DATA_LINK_VERSION) {
    return { ok: false, issue: 'unknownVersion', detail: versions };
  }
  const data: MasterData = {};
  const forms = params.getAll(MASTER_DATA_FORM_KEY);
  const form = forms[0];
  if (forms.length > 1) return { ok: false, issue: 'duplicateKey', detail: [MASTER_DATA_FORM_KEY] };
  if (form !== undefined && !FORM_ID.test(form)) {
    return { ok: false, issue: 'invalidKey', detail: [MASTER_DATA_FORM_KEY] };
  }
  const keys = [...new Set(params.keys())].filter((key) => key !== MARKER && !isReserved(key));
  if (keys.length > MASTER_DATA_LINK_MAX_KEYS) {
    return { ok: false, issue: 'tooManyKeys', detail: [String(keys.length)] };
  }
  for (const key of keys) {
    if (!LINK_KEY.test(key)) return { ok: false, issue: 'invalidKey', detail: [key] };
    if (fieldOfKey(key) !== undefined && form === undefined) {
      return { ok: false, issue: 'formMissing', detail: [key] };
    }
    const values = params.getAll(key);
    if (values.length > 1) return { ok: false, issue: 'duplicateKey', detail: [key] };
    const value = values[0] ?? '';
    if (value === '') return { ok: false, issue: 'emptyValue', detail: [key] };
    if (value.includes(REPLACEMENT_CHARACTER)) {
      return { ok: false, issue: 'unreadableValue', detail: [key] };
    }
    data[key] = value;
  }
  const ends = params.getAll(MASTER_DATA_END_KEY);
  if (ends.length > 0 && (ends.length > 1 || ends[0] !== String(keys.length))) {
    return { ok: false, issue: 'cutOff', detail: [] };
  }
  return {
    ok: true,
    data,
    ...(form === undefined ? {} : { form }),
    ...(ends.length === 0 && holdsSingle(data) ? { endMissing: true as const } : {}),
  };
}
