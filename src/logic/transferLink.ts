// Passing a questionnaire on as a link instead of a PDF (Tobias 2026-11-05 for a few values, e.g. the
// Kanzlei's part of the SEPA-Mandat; since 2026-12-26 for every questionnaire). The fragment carries the questionnaire
// alone — deflated, base64url, with the start of its SHA-256 — and the receiving app takes the form
// by its hash from the forms it carries, as the browser memory does (resume.ts); a link to a form it
// lacks is refused with a pointer to the PDF. The opened package goes through decodePackage and the
// seal check like any file. A fragment never reaches the web server, but the link holds every
// answer, so — like the PDF — it goes to the next station only. With a password (Tobias
// 2026-11-06: "das sollte beim Weitergeben als Link eine Option sein") the same deflated text is
// encrypted (version 4); the cipher itself runs in src/io/transferLock.ts.
//
// Link versions (the `weitergabe` parameter):
//   1  open, full questionnaire            2  protected, full questionnaire   (still read, no longer written)
//   3  open, compact                       4  protected, compact              (written since 2026-11-24)
//   5  open, saved                         6  protected, saved                (written since 2027-01-01)
// Compact = the questionnaire without `seal.payload.fieldHashes` of every part whose hashes are
// exactly `fieldHashesOf(nonce, data)` (a part with other hashes keeps them — mixed is fine). The
// reader rebuilds them wherever they are missing, before anything else looks at the text, so
// `contentHash` still catches a changed answer; `pruef` (open) and the AES-GCM tag (protected)
// cover what is transmitted. The cipher, key and additional data of 4 and 6 equal those of 2.
// Saved = compact, made by „Als Link speichern“ in the middle of a part (Tobias 2027-01-01): beside the
// questionnaire stands `weiter` — whose part goes on, and the bookmark data that still fill it.
import { strToU8 } from 'fflate';
import { PACKAGE_FORMAT, PACKAGE_FORMAT_VERSION } from './dataPackage';
import {
  compressPackage,
  fromBase64Url,
  inflatePackage,
  MAX_PACKAGE_BYTES,
  toBase64Url,
} from './dataPages';
import type { RegisteredForm } from './formRegistry';
import { sha256Hex } from './hash';
import { canonicalize, isPlainObject } from './jcs';
import { ID } from './formDefinition';
import { MASTER_DATA_LINK_MAX_LENGTH } from './masterDataLink';
import { decodeLinkData, type LinkData } from './masterDataFills';
import type { FormDefinition, Questionnaire, RoleId, SealPayload } from './model';
import { transmissionBlockers } from './requirements';
import { fieldHashesOf, NONCE_PATTERN } from './seal';

const MARKER = 'weitergabe';
/** Open link, compact (written). Version 1 (full) is still read. */
export const TRANSFER_LINK_VERSION = '3';
/** A link protected by a password, compact (written); version 2 (full) is still read. */
export const TRANSFER_LINK_LOCKED_VERSION = '4';
/** The same two for a part saved in the middle; an app without them names another version. */
export const SAVED_LINK_VERSION = '5';
export const SAVED_LINK_LOCKED_VERSION = '6';
const OPEN_VERSIONS: readonly string[] = ['1', '3', SAVED_LINK_VERSION];
const LOCKED_VERSIONS: readonly string[] = ['2', '4', SAVED_LINK_LOCKED_VERSION];
/**
 * Longest fragment offered and read. A complete Personalfragebogen needs about 4,200 characters; links
 * of up to 64,000 arrived whole when Tobias tried them on the link test page (2026-12-26; until then
 * 2,000). A program that cuts one off is noticed: `pruef` names the link damaged.
 */
export const TRANSFER_LINK_MAX_LENGTH = 64_000;
/** Longer than what every program is known to pass on: the page then says what a cut-off link does. */
export const TRANSFER_LINK_LONG = 2_000;
const DIGEST_LENGTH = 16;
const DIGEST = /^[0-9a-f]{16}$/;

export type TransferLinkIssue =
  | 'tooLong'
  | 'unknownVersion'
  | 'damaged'
  | 'unknownForm'
  | 'wrongPassword'
  | 'noPassword'
  | 'lockUnavailable'
  | 'unlockUnavailable';

export const TRANSFER_LINK_MESSAGES: Readonly<Record<TransferLinkIssue, string>> = {
  tooLong: 'Für einen Link sind es zu viele Angaben. Bitte die PDF weitergeben.',
  unknownVersion:
    'Dieser Link stammt aus einer anderen Version der App und kann nicht gelesen werden. Bitte um die PDF bitten.',
  damaged:
    'Der Link ist unvollständig oder beschädigt – vielleicht wurde er beim Kopieren abgeschnitten. Bitte den ganzen Link noch einmal öffnen oder um die PDF bitten.',
  unknownForm:
    'Der Link gehört zu einer Formularfassung, die diese App nicht enthält. Bitte um die PDF bitten.',
  wrongPassword:
    'Das Kennwort passt nicht zu diesem Link. Bitte prüfen Sie es und geben Sie es noch einmal ein.',
  noPassword: 'Bitte geben Sie das Kennwort ein.',
  lockUnavailable:
    'Dieser Browser kann hier nicht verschlüsseln. Bitte einen aktuellen Browser verwenden oder die PDF weitergeben.',
  unlockUnavailable:
    'Dieser Browser kann den geschützten Link nicht öffnen. Bitte einen aktuellen Browser verwenden oder um die PDF bitten.',
};

/** A Zwischenstand too long for a link: the interim file holds any size. */
export const TRANSFER_LINK_INTERIM_TOO_LONG =
  'Für einen Link sind es zu viele Angaben. Bitte „Zwischenstand speichern“ verwenden.';

/** Said below a long link; `length` in characters. */
export const transferLinkLongNote = (length: number, interim: boolean): string =>
  `Der Link ist lang (${length.toLocaleString('de-DE')} Zeichen). Sollte ein Mail- oder Nachrichtenprogramm ihn abschneiden, meldet die App das beim Öffnen. Dann bitte ${interim ? 'den gespeicherten Zwischenstand' : 'die PDF'} schicken.`;

/** A form version only the file describes: what passes it on instead of a link. */
export const TRANSFER_FORM_NOT_CARRIED = (interim: boolean): string =>
  `Als Link geht dieser Fragebogen nicht: Diese App enthält seine Formularfassung nicht und könnte den Link nicht öffnen. ${interim ? 'Bitte „Zwischenstand speichern“ verwenden.' : 'Bitte die PDF weitergeben.'}`;

/**
 * Key derivation and cipher of a protected link, fixed by its version so a link can never ask for
 * weaker ones: PBKDF2-HMAC-SHA-256 with 600,000 iterations (OWASP Password Storage Cheat Sheet),
 * AES-256-GCM with a random salt and nonce per link; the tag proves the password and the data.
 */
export const TRANSFER_LOCK = {
  iterations: 600_000,
  saltBytes: 16,
  ivBytes: 12,
  tagBytes: 16,
  additionalData: 'Fragebogen Weitergabe 2',
} as const;

export interface LockedTransfer {
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  /** AES-GCM output: the encrypted deflated questionnaire followed by the tag. */
  ciphertext: Uint8Array<ArrayBuffer>;
}

/** Where a saved part goes on: the role, and the data of its bookmark link (Session.masterData). */
export interface GoesOn {
  role: RoleId;
  masterData?: LinkData;
}

/** Key of `GoesOn` beside the questionnaire's own; no part of the questionnaire format. */
const GOES_ON = 'weiter';

/**
 * The text a compact link carries: the questionnaire without the field hashes of every part that
 * the reader can rebuild (`fieldHashesOf(nonce, data)`); a part with other hashes keeps them.
 */
export function compactText(questionnaire: Questionnaire, goesOn?: GoesOn): string {
  const parts = Object.fromEntries(
    Object.entries(questionnaire.parts).map(([role, versions]) => [
      role,
      versions.map((part) => {
        const payload = part.seal?.payload;
        if (part.seal === undefined || payload === undefined) return part;
        const rebuilt = fieldHashesOf(payload.nonce, part.data);
        if (canonicalize(rebuilt) !== canonicalize(payload.fieldHashes)) return part;
        const rest: Partial<SealPayload> = { ...payload };
        delete rest.fieldHashes;
        return { ...part, seal: { ...part.seal, payload: rest } };
      }),
    ]),
  );
  return canonicalize({
    ...questionnaire,
    parts,
    ...(goesOn === undefined ? {} : { [GOES_ON]: goesOn }),
  });
}

/**
 * Puts back the field hashes a compact text left out (a part whose seal payload has none, from its
 * nonce and data). JSON without parts is returned unchanged for the later checks; text that is not
 * JSON or cannot be hashed or canonicalised gives `undefined`, which the callers report as damaged.
 * The result is untrusted like any link text — the seal check compares it with `contentHash`.
 */
export function expandText(text: string): string | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parts = (value as { parts?: unknown } | null)?.parts;
  if (typeof parts !== 'object' || parts === null || Array.isArray(parts)) return text;
  let changed = false;
  let length = text.length;
  for (const versions of Object.values(parts)) {
    if (!Array.isArray(versions)) continue;
    for (const part of versions as unknown[]) {
      const p = part as { data?: unknown; seal?: { payload?: Record<string, unknown> } } | null;
      const payload = p?.seal?.payload;
      if (
        typeof payload !== 'object' ||
        payload === null ||
        'fieldHashes' in payload ||
        typeof payload.nonce !== 'string' ||
        // Hashed once per field below: only a real nonce, never a crafted long text (audit 2026-12-24).
        !NONCE_PATTERN.test(payload.nonce) ||
        typeof p?.data !== 'object' ||
        p.data === null ||
        Array.isArray(p.data)
      ) {
        continue;
      }
      // What the hashes add must keep the package within its limit too: a crafted link of 22 KB grew
      // to 6 MB (review 2026-12-26). Per field its id, 16 characters and the punctuation.
      for (const id of Object.keys(p.data)) length += id.length + 22;
      if (length > MAX_PACKAGE_BYTES) return undefined;
      try {
        payload.fieldHashes = fieldHashesOf(payload.nonce, p.data as Record<string, never>);
        changed = true;
      } catch {
        return undefined;
      }
    }
  }
  if (!changed) return text;
  try {
    return canonicalize(value);
  } catch {
    return undefined;
  }
}

/** What a protected link encrypts: the deflated compact questionnaire, as `daten` of an open link. */
export function transferPlaintext(
  questionnaire: Questionnaire,
  goesOn?: GoesOn,
): Uint8Array<ArrayBuffer> {
  return compressPackage(compactText(questionnaire, goesOn)).slice();
}

export type TransferLinkResult =
  { ok: true; fragment: string } | { ok: false; issue: 'tooLong'; length: number };

/** The fragment (with "#") that carries the questionnaire; refused when it would be too long. */
export function transferFragment(
  questionnaire: Questionnaire,
  goesOn?: GoesOn,
): TransferLinkResult {
  const text = compactText(questionnaire, goesOn);
  const params = new URLSearchParams([
    [MARKER, goesOn === undefined ? TRANSFER_LINK_VERSION : SAVED_LINK_VERSION],
    ['pruef', sha256Hex(strToU8(text)).slice(0, DIGEST_LENGTH)],
    ['daten', toBase64Url(compressPackage(text))],
  ]);
  const fragment = `#${params.toString()}`;
  return fragment.length > TRANSFER_LINK_MAX_LENGTH
    ? { ok: false, issue: 'tooLong', length: fragment.length }
    : { ok: true, fragment };
}

/**
 * The fragment of a protected link: salt, nonce and ciphertext in `daten`, the start of their
 * SHA-256 in `pruef` — so a cut-off link is told apart from a wrong password, and nothing about
 * the answers can be read or guessed from it.
 */
export function lockedTransferFragment(locked: LockedTransfer, saved = false): TransferLinkResult {
  const bytes = new Uint8Array([...locked.salt, ...locked.iv, ...locked.ciphertext]);
  const params = new URLSearchParams([
    [MARKER, saved ? SAVED_LINK_LOCKED_VERSION : TRANSFER_LINK_LOCKED_VERSION],
    ['pruef', sha256Hex(bytes).slice(0, DIGEST_LENGTH)],
    ['daten', toBase64Url(bytes)],
  ]);
  const fragment = `#${params.toString()}`;
  return fragment.length > TRANSFER_LINK_MAX_LENGTH
    ? { ok: false, issue: 'tooLong', length: fragment.length }
    : { ok: true, fragment };
}

/**
 * The transfer links in a pasted text, as fragments: the bare link or the whole message around it
 * (Kanzlei station, Tobias 2026-12-26). The address before the "#" does not matter.
 */
export function transferFragmentsIn(text: string): string[] {
  return text.match(new RegExp(`#${MARKER}=[\\w=&-]+`, 'g')) ?? [];
}

export type ParsedTransferLink =
  | { ok: true; kind: 'open'; questionnaireText: string }
  | { ok: true; kind: 'locked'; locked: LockedTransfer }
  | { ok: false; issue: 'unknownVersion' | 'damaged' };

/** Whether a location hash passes a questionnaire on, readable or not; nothing is unpacked. */
export const isTransferLink = (hash: string): boolean =>
  new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash).has(MARKER);

/** The protected part of a link with a password; an open or damaged one is not unpacked for it. */
export function lockedTransferLink(hash: string): LockedTransfer | undefined {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  if (!LOCKED_VERSIONS.includes(params.get(MARKER) ?? '')) return undefined;
  const parsed = parseTransferFragment(hash);
  return parsed?.ok && parsed.kind === 'locked' ? parsed.locked : undefined;
}

/**
 * Reads a location hash (with or without "#"); undefined when it is no transfer link. The text is
 * untrusted: it only passes the length and digest check here.
 */
export function parseTransferFragment(hash: string): ParsedTransferLink | undefined {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const versions = params.getAll(MARKER);
  if (versions.length === 0) return undefined;
  const version = versions[0];
  if (
    versions.length > 1 ||
    version === undefined ||
    (!OPEN_VERSIONS.includes(version) && !LOCKED_VERSIONS.includes(version))
  ) {
    return { ok: false, issue: 'unknownVersion' };
  }
  // The app never writes a longer one (audit 2026-11-14: a long link was inflated before any check).
  if (`#${hash.startsWith('#') ? hash.slice(1) : hash}`.length > TRANSFER_LINK_MAX_LENGTH) {
    return { ok: false, issue: 'damaged' };
  }
  const digest = params.getAll('pruef');
  const data = params.getAll('daten');
  if (digest.length !== 1 || data.length !== 1 || !DIGEST.test(digest[0] ?? '')) {
    return { ok: false, issue: 'damaged' };
  }
  const bytes = fromBase64Url(data[0] ?? '');
  if (!bytes) return { ok: false, issue: 'damaged' };
  if (LOCKED_VERSIONS.includes(version)) {
    const { saltBytes, ivBytes, tagBytes } = TRANSFER_LOCK;
    if (
      bytes.length <= saltBytes + ivBytes + tagBytes ||
      bytes.length > MAX_PACKAGE_BYTES ||
      sha256Hex(bytes).slice(0, DIGEST_LENGTH) !== digest[0]
    ) {
      return { ok: false, issue: 'damaged' };
    }
    const salt = bytes.slice(0, saltBytes);
    const iv = bytes.slice(saltBytes, saltBytes + ivBytes);
    const ciphertext = bytes.slice(saltBytes + ivBytes);
    return { ok: true, kind: 'locked', locked: { salt, iv, ciphertext } };
  }
  const inflated = inflatePackage(bytes, { sha256Prefix: digest[0] ?? '' });
  const text = inflated.ok ? expandText(inflated.text) : undefined;
  return text === undefined
    ? { ok: false, issue: 'damaged' }
    : { ok: true, kind: 'open', questionnaireText: text };
}

/** The questionnaire text of a decrypted link; the tag has already proved the bytes. */
export function unlockedText(
  plaintext: Uint8Array,
): { ok: true; questionnaireText: string } | { ok: false; issue: 'damaged' } {
  const inflated = inflatePackage(plaintext, { sha256Prefix: '' });
  const text = inflated.ok ? expandText(inflated.text) : undefined;
  return text === undefined
    ? { ok: false, issue: 'damaged' }
    : { ok: true, questionnaireText: text };
}

/** Untrusted like the rest; what cannot be read is left out, the questionnaire does not depend on it. */
function decodeGoesOn(value: unknown): GoesOn | undefined {
  if (!isPlainObject(value)) return undefined;
  const { role, masterData } = value;
  if (typeof role !== 'string' || !ID.test(role)) return undefined;
  // No more than a bookmark link holds, once as given and once as filled: a crafted link could
  // otherwise bring in answers past every limit of a questionnaire.
  const length = masterData === undefined ? 0 : (JSON.stringify(masterData)?.length ?? 0);
  const fits = length > 0 && length <= 3 * MASTER_DATA_LINK_MAX_LENGTH;
  const data = fits ? decodeLinkData(masterData) : undefined;
  return { role, ...(data === undefined ? {} : { masterData: data }) };
}

/**
 * The data package text the app opens like a file: the questionnaire with the form the app carries
 * under the hash it names. `unknownForm` when the app lacks it, `damaged` for text that is no JSON.
 */
export function transferPackageText(
  questionnaireText: string,
  carried: (hash: string) => FormDefinition | undefined,
): { ok: true; text: string; goesOn?: GoesOn } | { ok: false; issue: 'damaged' | 'unknownForm' } {
  let questionnaire: unknown;
  try {
    questionnaire = JSON.parse(questionnaireText);
  } catch {
    return { ok: false, issue: 'damaged' };
  }
  let goesOn: GoesOn | undefined;
  if (isPlainObject(questionnaire) && Object.hasOwn(questionnaire, GOES_ON)) {
    const { [GOES_ON]: place, ...rest } = questionnaire;
    questionnaire = rest;
    goesOn = decodeGoesOn(place);
  }
  const form = (questionnaire as { form?: { definitionHash?: unknown } } | null)?.form;
  const hash = typeof form?.definitionHash === 'string' ? form.definitionHash : undefined;
  const definition = hash === undefined ? undefined : carried(hash);
  if (definition === undefined) return { ok: false, issue: 'unknownForm' };
  // Anyone can compute a link's digest, so the text is untrusted: a value the canonical form
  // refuses (a number out of range, a lone surrogate, deep nesting) makes the link damaged instead
  // of an exception while the app renders (audit 2026-11-14: a blank page on every reload).
  try {
    return {
      ok: true,
      text: canonicalize({
        format: PACKAGE_FORMAT,
        formatVersion: PACKAGE_FORMAT_VERSION,
        questionnaire,
        definition,
      }),
      ...(goesOn === undefined ? {} : { goesOn }),
    };
  } catch {
    return { ok: false, issue: 'damaged' };
  }
}

export type TransferOffer =
  | {
      kind: 'link';
      url: string;
      base: string;
      questionnaire: Questionnaire;
      /**
       * Something still blocks passing on (an open draft, a missing signature …): the link is a
       * Zwischenstand like the interim file (Tobias 2026-11-26: „Weitergabe soll auch unversiegelt
       * möglich sein, um z.B. einen Zwischenstand zu speichern“). The PDF stays blocked.
       */
      interim: boolean;
      /** Saved in the middle of a part: the link opens there. */
      goesOn?: GoesOn;
    }
  | { kind: 'tooLong'; interim: boolean }
  /** The app at the address knows the form only from the file: it could not open the link. */
  | { kind: 'formNotCarried'; interim: boolean }
  | { kind: 'noAddress' };

/**
 * What the overview and the done screen offer besides the PDF: a link when the questionnaire fits
 * and `base` is an address another device can open — a page opened from a file on this computer
 * has none unless the app address is configured. While something blocks passing on, as for the
 * PDF, the link is offered as a Zwischenstand (`interim`): it carries the drafts as they are and
 * opens like the interim file. `lacksForm`: the app at `base` is this one, and it does not carry the
 * form version — a link leaves the form out, so nobody could open it there (audit 2026-12-25).
 */
export function transferOffer(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  base: string,
  lacksForm = false,
  goesOn?: GoesOn,
): TransferOffer {
  const interim = transmissionBlockers(questionnaire, form).length > 0;
  if (!/^https?:/.test(base)) return { kind: 'noAddress' };
  if (lacksForm) return { kind: 'formNotCarried', interim };
  const made = transferFragment(questionnaire, goesOn);
  return made.ok
    ? {
        kind: 'link',
        url: `${base}${made.fragment}`,
        base,
        questionnaire,
        interim,
        ...(goesOn === undefined ? {} : { goesOn }),
      }
    : { kind: 'tooLong', interim };
}
