// PDF out and in for the UI. Out: only without transmission blockers (no transmission without
// signature), one PDF with data pages and QR codes. In: the data pages of an original PDF, or —
// for a print-out — the QR codes of a scanned PDF or of photos, collected over several files.
// Every import is verified and the result shown; what was checked is said plainly. A PDF may be
// protected by a password (Tobias 2026-11-06): asked for while it is read, never stored.
import boldUrl from '../../assets/fonts/NotoSans-SemiBold.subset.ttf?inline';
import sansUrl from '../../assets/fonts/NotoSans-Regular.subset.ttf?inline';
import monoUrl from '../../assets/fonts/NotoSansMono-Regular.subset.ttf?inline';
import { imageTooLarge, imageTooLargeMessage, unreadableImageReason } from '../logic/imageSize';
import { APP_CONFIG } from '../config';
import { DRAFT_HASHES } from '../io/bundledForms';
import { deviceNow, type DeviceNow } from '../io/environment';
import { handOut, readFileBytes } from '../io/files';
import {
  editClues,
  EDIT_CLUE_MESSAGES,
  imageFileToRgba,
  MAX_SCAN_PAGES,
  pageLimitNote,
  passwordIssue,
  readPdfText,
  renderPdfPages,
  undecodedPicturesNote,
  type PdfJsLike,
  type PdfText,
} from '../io/pdfReader';
import { REPLACED_NOTE, writeQuestionnairePdf } from '../io/pdfWriter';
import { currentPart } from '../logic/questionnaire';
import { writeNoticePdf } from '../io/noticePdf';
import { writeSheetPdf, type SheetPdfInput } from '../io/sheetPdf';
import { readQrCodes } from '../io/qr';
import { lockAvailable, unlockTransfer } from '../io/transferLock';
import { decodePackage, ORIGIN_MESSAGES, PACKAGE_FORMAT } from '../logic/dataPackage';
import { DATA_LINES_MESSAGES, decodeDataLines, MAX_PACKAGE_BYTES } from '../logic/dataPages';
import { whatNow, type WhatNow } from '../logic/flowGuide';
import { registryOf, type FormRegistry } from '../logic/formRegistry';
import { sha256Hex } from '../logic/hash';
import { isPlainObject } from '../logic/jcs';
import { pdfPasswordCandidates } from '../logic/passwords';
import { assembleQrPayloads, printOutOf, QR_MESSAGES } from '../logic/qrParts';
import { blockerLine, completenessGaps, transmissionBlockers } from '../logic/requirements';
import { markSaved, sessionFromFile, type Arrival, type Session } from '../logic/session';
import {
  parseTransferFragment,
  type GoesOn,
  TRANSFER_LINK_MESSAGES,
  transferPackageText,
  type TransferLinkIssue,
} from '../logic/transferLink';
import { findingLines, verifyQuestionnaire } from '../logic/verify';
import type { BannerMessage } from './common';

function dataUrlBytes(url: string): Uint8Array {
  const binary = atob(url.slice(url.indexOf(',') + 1));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

let pdfjsModule: Promise<PdfJsLike> | undefined;

/**
 * pdf.js runs in the main thread: file:// forbids blob: workers (spike, docs/spike-pdf.md). Its
 * „legacy“ build: the other one needs functions browsers have only since 2025/2026, and on an iPhone
 * with iOS 18 no PDF could be read (2026-12-26, tests/e2e/olderBrowser.spec.ts).
 */
function pdfjs(): Promise<PdfJsLike> {
  // The one function that build expects of every browser and Safari has only since 17.4 (March 2024).
  (Promise as unknown as { withResolvers?: () => object }).withResolvers ??= () => {
    const made: { resolve?: unknown; reject?: unknown } = {};
    const promise = new Promise((resolve, reject) => Object.assign(made, { resolve, reject }));
    return { promise, ...made };
  };
  pdfjsModule ??= (async () => {
    const [library, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.min.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
    ]);
    (globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = worker;
    return library as unknown as PdfJsLike;
  })();
  return pdfjsModule;
}

/** What to do with the finished PDF. */
const finishedPdf = (to: WhatNow['to']): string => {
  if (to === undefined) return 'Nehmen Sie sie zu Ihren Unterlagen.';
  return to.perhapsHere
    ? `Sie geht an: ${to.label}.`
    : `Bitte schicken Sie die Datei selbst an: ${to.label}.`;
};

const PASSWORD_APART = ' Das Kennwort bitte auf einem anderen Weg weitergeben als die Datei.';

/** `forFiling`: the Kanzlei files the PDF itself; the message then never speaks of passing it on. */
export async function createPdf(
  session: Session,
  { password, forFiling = false }: { password?: string | undefined; forFiling?: boolean } = {},
): Promise<{ session: Session; message: BannerMessage }> {
  const blockers = transmissionBlockers(session.questionnaire, session.form);
  if (blockers.length > 0) {
    return {
      session,
      message: {
        tone: 'error',
        text: 'Die PDF kann noch nicht erstellt werden:',
        detail: blockers.map(blockerLine),
      },
    };
  }
  try {
    const now = deviceNow();
    const result = await writeQuestionnairePdf(
      {
        questionnaire: session.questionnaire,
        form: session.form,
        origin: session.origin,
        draftForm: DRAFT_HASHES.has(session.form.definitionHash),
        config: APP_CONFIG,
        created: { local: now.local, utc: now.utc },
        ...(password === undefined ? {} : { password }),
      },
      { sans: dataUrlBytes(sansUrl), bold: dataUrlBytes(boldUrl), mono: dataUrlBytes(monoUrl) },
    );
    const file = handOut(result.fileName, result.bytes, 'application/pdf');
    const { to } = whatNow(session, false, blockers);
    const open = forFiling ? completenessGaps(session.questionnaire, session.form) : [];
    return {
      // On a phone nothing is written yet: saved only once shared or stored (Banner, onDelivered).
      session: file.delivery.download ? markSaved(session) : session,
      message: {
        file,
        tone: 'success',
        text: forFiling
          ? `PDF „${result.fileName}“ erstellt${result.complete ? ': vollständig' : ''} – zur Ablage.`
          : result.complete
            ? `PDF „${result.fileName}“ erstellt${result.protected ? ', mit Kennwort geschützt' : ''}: vollständig. ${finishedPdf(to)}${result.protected && to ? PASSWORD_APART : ''}`
            : `PDF „${result.fileName}“ erstellt${result.protected ? ', mit Kennwort geschützt' : ''}. ${to ? `Bitte schicken Sie die Datei selbst weiter an: ${to.label}. ` : ''}Sie enthält alle bisherigen Teile.${result.protected ? PASSWORD_APART : ''}`,
        detail: [
          ...(open.length > 0 ? [`Noch offen: ${open.map(blockerLine).join(' ')}`] : []),
          `${result.pages} Seiten, davon die letzten mit ${result.qrCodes} QR-Codes für den Papierweg.`,
          ...(result.protected ? [PROTECTED_PDF_NOTE] : []),
          ...(result.replaced
            ? [`${REPLACED_NOTE} Die genauen Angaben stehen auf den Datenseiten der PDF.`]
            : []),
        ],
      },
    };
  } catch (error) {
    return {
      session,
      message: {
        tone: 'error',
        text: 'Die PDF ließ sich nicht erstellen.',
        detail: [String(error)],
      },
    };
  }
}

/**
 * The sheet of a notice the active role hands out (`FieldDefinition.handout`), with the firm and the name
 * as far as they are answered.
 */
export async function createNoticePdf(session: Session, noticeId: string): Promise<BannerMessage> {
  const { questionnaire, form, role } = session;
  const notice = form.definition.infoBlocks.find((block) => block.id === noticeId);
  const data = role === undefined ? undefined : currentPart(questionnaire, role)?.data;
  const typed = (id: string) => {
    const value = data?.[id];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  try {
    if (notice?.sheet === undefined) throw new Error(`no sheet for ${noticeId}`);
    const now = deviceNow();
    const result = await writeNoticePdf(
      {
        title: notice.title,
        text: notice.sheet,
        employer: typed('agFirma'),
        person:
          [typed('agVorname'), typed('agFamilienname')].filter(Boolean).join(' ') || undefined,
        questionnaireId: questionnaire.questionnaireId,
        created: { local: now.local, utc: now.utc },
      },
      { sans: dataUrlBytes(sansUrl), bold: dataUrlBytes(boldUrl), mono: dataUrlBytes(monoUrl) },
    );
    return {
      file: handOut(result.fileName, result.bytes, 'application/pdf'),
      tone: 'success',
      text: `Hinweisblatt „${result.fileName}“ erstellt. Bitte ausdrucken und unterschreiben lassen.`,
      ...(result.replaced ? { detail: [REPLACED_NOTE] } : {}),
    };
  } catch (error) {
    return {
      tone: 'error',
      text: 'Das Hinweisblatt ließ sich nicht erstellen.',
      detail: [String(error)],
    };
  }
}

/** The Erfassungsblatt of a hand-over as a PDF of its own for the Personalakte. */
export async function createSheetPdf(
  input: Omit<SheetPdfInput, 'config' | 'created' | 'draftForm'>,
): Promise<BannerMessage> {
  try {
    const now = deviceNow();
    const result = await writeSheetPdf(
      {
        ...input,
        draftForm: DRAFT_HASHES.has(input.questionnaire.form.definitionHash),
        config: APP_CONFIG,
        created: { local: now.local, utc: now.utc },
      },
      { sans: dataUrlBytes(sansUrl), bold: dataUrlBytes(boldUrl), mono: dataUrlBytes(monoUrl) },
    );
    const file = handOut(result.fileName, result.bytes, 'application/pdf');
    return {
      file,
      tone: 'success',
      text: `Erfassungsblatt „${result.fileName}“ erstellt (${result.pages} ${result.pages === 1 ? 'Seite' : 'Seiten'}) – zur Ablage in der Personalakte.`,
      ...(result.replaced
        ? { detail: [`${REPLACED_NOTE} Die genauen Angaben zeigt die App.`] }
        : {}),
    };
  } catch (error) {
    return {
      tone: 'error',
      text: 'Das Erfassungsblatt ließ sich nicht als PDF erstellen.',
      detail: [String(error)],
    };
  }
}

/**
 * `collected`: the QR codes of photos to keep for the next one — those of a print-out put together,
 * or whose codes do not fit together, are gone. A file without it leaves them as they are (audit
 * 2026-12-23). `printOut`: the one the codes of the file belong to (`printOutOf`), once they fit
 * together or while some are missing.
 */
export type OpenResult = { collected?: Uint8Array[]; printOut?: string } & (
  | {
      kind: 'session';
      session: Session;
      altered: boolean;
      message: BannerMessage;
      /** Of a link saved in the middle of a part: where it goes on. */
      goesOn?: GoesOn;
    }
  | { kind: 'partial'; collected: Uint8Array[]; message: BannerMessage }
  | { kind: 'error'; message: BannerMessage }
);

const FOREIGN_FILE =
  'Die Datei stammt wohl aus einem anderen Programm. Bitte die PDF oder den Zwischenstand öffnen, den diese App gespeichert hat.';

/**
 * Decodes and verifies a package text; the message says what was checked and what was found.
 * `warnings` (clues of later editing) colour the message like a finding; `notes` only inform.
 */
export function fromPackageText(
  text: string,
  registry: FormRegistry,
  arrival: Arrival,
  notes: readonly string[],
  warnings: readonly string[] = [],
): OpenResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      kind: 'error',
      message: { tone: 'error', text: 'Die Daten der Datei sind beschädigt.' },
    };
  }
  const decoded = decodePackage(raw, registry);
  if (!decoded.ok && decoded.tooMuch !== undefined) {
    return {
      kind: 'error',
      message: {
        tone: 'error',
        text: `Die Daten sind umfangreicher, als diese App sie zeigen kann, und werden nicht geöffnet. ${decoded.tooMuch}`,
      },
    };
  }
  if (!decoded.ok) {
    // What the decoder misses in a file of another program tells nobody anything (audit 2026-12-26).
    const own = isPlainObject(raw) && raw.format === PACKAGE_FORMAT;
    return {
      kind: 'error',
      message: {
        tone: 'error',
        text: 'Die Daten der Datei passen nicht zum Format dieser App.',
        detail: own
          ? decoded.issues.slice(0, 5).map((issue) => `${issue.path}: ${issue.message}`)
          : [FOREIGN_FILE],
      },
    };
  }
  const verdict = verifyQuestionnaire(decoded.questionnaire, {
    registry: registryOf([decoded.form]),
  });
  const findings = findingLines(verdict);
  const tone =
    verdict.level === 'invalid'
      ? 'error'
      : findings.length > 0 || warnings.length > 0 || decoded.origin === 'embedded'
        ? 'warning'
        : 'success';
  // An error outside the parts (merge record, receipts, form named) blames no part.
  const partInvalid = verdict.parts.some((part) => part.level === 'invalid');
  return {
    kind: 'session',
    session: sessionFromFile(decoded, arrival),
    altered: verdict.level === 'invalid',
    message: {
      tone,
      text:
        verdict.level !== 'invalid'
          ? 'Geprüft: Alle abgeschlossenen Teile sind unverändert seit ihrem Abschluss.'
          : partInvalid
            ? 'Geprüft: Mindestens ein Teil wurde nach dem Abschluss verändert.'
            : 'Geprüft: Die abgeschlossenen Teile sind unverändert, aber andere Angaben der Datei passen nicht dazu.',
      detail: [
        ...(decoded.origin === 'embedded' ? [ORIGIN_MESSAGES.embedded] : []),
        ...notes,
        ...warnings,
        ...findings,
      ],
    },
  };
}

/**
 * The questionnaire this browser kept, continued: opened like a file. Its sealed parts keep the
 * `arrivals` they had before the interruption, because the next seal states them (audit 2026-12-24);
 * a part without one (an older record) counts as from this device, now.
 */
export function fromResumeText(
  text: string,
  registry: FormRegistry,
  arrivals: Session['arrivals'],
): OpenResult {
  const { local, utc } = deviceNow();
  const opened = fromPackageText(text, registry, { local, utc, source: 'same-device' }, [
    'Angefangener Fragebogen aus diesem Browser fortgesetzt.',
  ]);
  if (opened.kind !== 'session') return opened;
  const { session } = opened;
  return { ...opened, session: { ...session, arrivals: { ...session.arrivals, ...arrivals } } };
}

/**
 * Reassembles the QR payloads of a file with those `earlier` photos hold of the same print-out;
 * missing parts ask for another file. Codes of other print-outs stay collected for their own missing
 * photos (audit 2026-12-25). `fileNotes` (e.g. the page limit) are said with every outcome.
 */
export function fromQr(
  payloads: Uint8Array[],
  registry: FormRegistry,
  arrival: Arrival,
  notFound: string,
  earlier: readonly Uint8Array[] = [],
  fileNotes: readonly string[] = [],
): OpenResult {
  const printOut = payloads.map(printOutOf).find((id) => id !== undefined);
  if (printOut === undefined) {
    const kept = earlier.length > 0 ? ['Die QR-Codes der bisherigen Fotos bleiben gemerkt.'] : [];
    return {
      kind: 'error',
      message: { tone: 'error', text: notFound, detail: [...kept, ...fileNotes] },
    };
  }
  const own = earlier.filter((code) => printOutOf(code) === printOut);
  const others = earlier.filter((code) => printOutOf(code) !== printOut);
  const assembled = assembleQrPayloads([...own, ...payloads]);
  if (assembled.ok) {
    const opened = fromPackageText(assembled.text, registry, arrival, [
      'Gelesen aus den QR-Codes eines Ausdrucks. Das Original bleibt die elektronische Datei.',
      ...(assembled.ignored > 0 ? [QR_MESSAGES.foreignCodes] : []),
      ...fileNotes,
    ]);
    return { ...opened, collected: others, printOut };
  }
  if (assembled.issue === 'missing') {
    return {
      kind: 'partial',
      collected: [...earlier, ...payloads],
      printOut,
      message: {
        tone: 'info',
        text: `QR-Codes: ${assembled.found ?? 0} von ${assembled.total ?? '?'} gelesen. Bitte ein weiteres Foto oder einen Scan mit den fehlenden Codes öffnen.`,
        detail: [...assembled.detail, ...fileNotes],
      },
    };
  }
  return {
    kind: 'error',
    // A file that itself mixes print-outs says nothing about the codes read before.
    ...(assembled.issue === 'mixed' ? {} : { collected: others }),
    message: {
      tone: 'error',
      text: QR_MESSAGES[assembled.issue],
      detail: [...assembled.detail, ...fileNotes],
    },
  };
}

const linkError = (issue: TransferLinkIssue): OpenResult => ({
  kind: 'error',
  message: { tone: 'error', text: `Link zur Weitergabe: ${TRANSFER_LINK_MESSAGES[issue]}` },
});

/**
 * Opens a link that passes a questionnaire on (Tobias 2026-11-05) like a file read in; undefined
 * when the hash is no such link, or a protected one — that opens with its password first
 * (UnlockLinkScreen), then through `fromTransferText`.
 */
export function fromTransferLink(hash: string, registry: FormRegistry): OpenResult | undefined {
  const parsed = parseTransferFragment(hash);
  if (parsed === undefined) return undefined;
  if (!parsed.ok) return linkError(parsed.issue);
  if (parsed.kind === 'locked') return undefined;
  return fromTransferText(
    parsed.questionnaireText,
    registry,
    'Aus einem Link zur Weitergabe geöffnet.',
  );
}

/** The questionnaire of a link; its SHA-256 is that of the package text, as for a file. */
export function fromTransferText(
  questionnaireText: string,
  registry: FormRegistry,
  note: string,
): OpenResult {
  return receiveTransfer(questionnaireText, registry, note).result;
}

/** What came in, with its SHA-256 (none where nothing could be read) and when. */
export interface Received {
  result: OpenResult;
  fileSha256?: string;
  received: DeviceNow;
}

function receiveTransfer(
  questionnaireText: string,
  registry: FormRegistry,
  note: string,
): Received {
  const received = deviceNow();
  const opened = transferPackageText(questionnaireText, (h) => registry.byHash(h)?.definition);
  if (!opened.ok) return { result: linkError(opened.issue), received };
  const fileSha256 = sha256Hex(new TextEncoder().encode(opened.text));
  const { local, utc } = received;
  const arrival = { local, utc, source: 'file' as const, fileSha256 };
  const result = fromPackageText(opened.text, registry, arrival, [note]);
  const { goesOn } = opened;
  const placed = result.kind === 'session' && goesOn !== undefined ? { ...result, goesOn } : result;
  return { result: placed, fileSha256, received };
}

/**
 * A link pasted into the Kanzlei station (Tobias 2026-12-26), read like a file; `name`: what the
 * station calls it. A protected one asks for its password until one fits or the person gives up.
 */
export async function openPastedLink(
  fragment: string,
  name: string,
  registry: FormRegistry,
  ask: AskPassword,
): Promise<Received> {
  const parsed = parseTransferFragment(fragment);
  const failed = (result: OpenResult): Received => ({ result, received: deviceNow() });
  if (!parsed?.ok) return failed(linkError(parsed?.issue ?? 'damaged'));
  const note = 'Aus einem Link zur Weitergabe gelesen.';
  if (parsed.kind === 'open') return receiveTransfer(parsed.questionnaireText, registry, note);
  if (!lockAvailable()) return failed(linkError('unlockUnavailable'));
  for (let wrong = false; ; wrong = true) {
    const typed = await ask(name, wrong, 'link');
    if (typed === undefined) {
      const text = `„${name}“ ist mit einem Kennwort geschützt. Ohne das Kennwort lässt sich der Link nicht öffnen.`;
      return failed({ kind: 'error', message: { tone: 'error', text } });
    }
    const unlocked = await unlockTransfer(parsed.locked, typed);
    if (unlocked.ok) return receiveTransfer(unlocked.questionnaireText, registry, note);
    if (unlocked.issue !== 'wrongPassword') return failed(linkError(unlocked.issue));
  }
}

/** What a protected PDF is not: an archive copy. */
export const PROTECTED_PDF_NOTE =
  'Mit Kennwort ist die PDF keine PDF/A. Zur Ablage erstellt die Kanzlei nach dem Einlesen eine PDF ohne Kennwort.';

/** Asks for the password of a protected PDF or link; undefined when the person gives up. */
export type AskPassword = (
  fileName: string,
  wrong: boolean,
  what?: 'link',
) => Promise<string | undefined>;

/**
 * The text of a PDF; a protected one asks for its password until one fits (tried as typed and in
 * the form the app proposes) or the person gives up.
 */
async function readPdfAsked(
  library: PdfJsLike,
  bytes: Uint8Array,
  fileName: string,
  ask: AskPassword | undefined,
): Promise<{ text: PdfText; password?: string } | 'cancelled'> {
  try {
    return { text: await readPdfText(library, bytes) };
  } catch (error) {
    if (passwordIssue(error) === undefined) throw error;
  }
  if (ask === undefined) return 'cancelled';
  for (let wrong = false; ; wrong = true) {
    const typed = await ask(fileName, wrong);
    if (typed === undefined) return 'cancelled';
    for (const password of pdfPasswordCandidates(typed)) {
      try {
        return { text: await readPdfText(library, bytes, password), password };
      } catch (error) {
        if (passwordIssue(error) !== 'wrong') throw error;
      }
    }
  }
}

/**
 * Reads any file this app writes — interim JSON, PDF (data pages, else the QR codes of a scan) or a
 * photo of QR codes, together with codes collected from earlier photos.
 */
export async function openAnyFile(
  file: File,
  registry: FormRegistry,
  collected: readonly Uint8Array[],
  ask?: AskPassword,
): Promise<Received> {
  const received = deviceNow();
  const read = await readFileBytes(file);
  if (!read.ok) {
    return { result: { kind: 'error', message: { tone: 'error', text: read.message } }, received };
  }
  const fileSha256 = sha256Hex(read.bytes);
  const arrival = { local: received.local, utc: received.utc, source: 'file' as const, fileSha256 };
  const isJson = file.name.toLowerCase().endsWith('.json') || file.type === 'application/json';
  const result = isJson
    ? openJson(read.bytes, registry, arrival)
    : await openPdfOrImage(file, read.bytes, registry, arrival, collected, ask);
  return { result, fileSha256, received };
}

/**
 * An interim file, up to the size every other way in takes; a crafted one may fail beyond the
 * refusals of the decoder.
 */
function openJson(bytes: Uint8Array, registry: FormRegistry, arrival: Arrival): OpenResult {
  if (bytes.length > MAX_PACKAGE_BYTES) {
    return {
      kind: 'error',
      message: { tone: 'error', text: 'Die Datei ist ungewöhnlich groß und wird nicht gelesen.' },
    };
  }
  try {
    return fromPackageText(new TextDecoder().decode(bytes), registry, arrival, [
      'Zwischenstand geöffnet.',
    ]);
  } catch (error) {
    return { kind: 'error', message: unreadableFile(error) };
  }
}

const DATA_LINES_UNREADABLE =
  'Die Datenzeilen dieser PDF waren nicht lesbar; gelesen wurden ihre QR-Codes.';

/** A PDF (data pages, else the QR codes of a scan) or an image (QR codes), with earlier photos. */
export async function openPdfOrImage(
  file: File,
  bytes: Uint8Array,
  registry: FormRegistry,
  arrival: Arrival,
  collected: readonly Uint8Array[],
  ask?: AskPassword,
): Promise<OpenResult> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  try {
    if (!isPdf) {
      // The size from the header first: decoding a huge picture can take the tab down (X5).
      const huge = imageTooLarge(bytes);
      if (huge)
        return { kind: 'error', message: { tone: 'error', text: imageTooLargeMessage(huge) } };
      const image = await imageFileToRgba(file);
      return fromQr(readQrCodes(image), registry, arrival, QR_MESSAGES.noCodes, collected);
    }
    const library = await pdfjs();
    const read = await readPdfAsked(library, bytes, file.name, ask);
    if (read === 'cancelled') {
      return {
        kind: 'error',
        message: {
          tone: 'error',
          text: `„${file.name}“ ist mit einem Kennwort geschützt. Ohne das Kennwort lässt sich die PDF nicht öffnen.`,
        },
      };
    }
    const { text, password } = read;
    const lines = decodeDataLines(text.lines);
    // Pages beyond the limit are not read: said with every outcome (audit 2026-12-23, cycle 9).
    const limit = pageLimitNote(text.pages);
    const limitNotes = limit === undefined ? [] : [limit];
    if (lines.ok) {
      const clues = editClues(bytes, text.producer).map((clue) => EDIT_CLUE_MESSAGES[clue]);
      return fromPackageText(
        lines.text,
        registry,
        arrival,
        [
          'Geprüft wurden die Datenseiten, nicht der sichtbare Text.',
          ...(password === undefined ? [] : ['Die PDF war mit einem Kennwort geschützt.']),
          ...limitNotes,
        ],
        clues,
      );
    }
    // Two PDFs joined: their QR codes would say no more, and with less advice (audit 2026-12-26).
    if (lines.issue === 'mixed') {
      return {
        kind: 'error',
        message: { tone: 'error', text: DATA_LINES_MESSAGES.mixed, detail: limitNotes },
      };
    }
    // No readable data lines: a scan (recognised text spoils them) or a print-to-PDF. Look for the QR
    // codes on the pages.
    const scanLimit = pageLimitNote(text.pages, MAX_SCAN_PAGES);
    const scanNotes = scanLimit === undefined ? [] : [scanLimit];
    const scan = await renderPdfPages(library, bytes, readQrCodes, password);
    const payloads = scan.results.flat();
    const printed = lines.issue === 'notFound';
    const result: OpenResult =
      !printed && !payloads.some((code) => printOutOf(code) !== undefined)
        ? {
            kind: 'error',
            message: {
              tone: 'error',
              text: DATA_LINES_MESSAGES[lines.issue],
              detail: [...lines.detail, ...scanNotes],
            },
          }
        : fromQr(payloads, registry, arrival, DATA_LINES_MESSAGES.notFound, collected, [
            ...(printed ? [] : [DATA_LINES_UNREADABLE]),
            ...scanNotes,
          ]);
    if (result.kind === 'session') return result;
    // Codes are missing: perhaps because a picture of the scan could not be read (audit 2026-12-26).
    const pictures = undecodedPicturesNote(scan.undecoded);
    if (pictures === undefined) return result;
    const { message } = result;
    return {
      ...result,
      message:
        message.text === DATA_LINES_MESSAGES.notFound
          ? { ...message, text: pictures }
          : { ...message, detail: [...(message.detail ?? []), pictures] },
    };
  } catch (error) {
    return { kind: 'error', message: unreadableFile(error, isPdf ? undefined : bytes) };
  }
}

/** Whether a message about a file already begins with its name (a protected PDF without its password). */
export const namesFile = (message: BannerMessage, name: string): boolean =>
  message.text.startsWith(`„${name}“`);

const DAMAGED_PDF =
  'Die PDF ist beschädigt oder unvollständig. Bitte die ursprüngliche Datei noch einmal öffnen oder sich neu schicken lassen.';

/**
 * What a reader that failed shows: the file cannot be read, and why. What the browser (`image`: the
 * bytes of a picture) and pdf.js say of files they cannot open is English and names no way out (audit
 * 2026-12-26); only an unexpected error is shown as it is.
 */
export function unreadableFile(error: unknown, image?: Uint8Array): BannerMessage {
  const name = error instanceof Error ? error.name : undefined;
  const reason =
    name === 'InvalidPDFException'
      ? DAMAGED_PDF
      : image !== undefined && name === 'InvalidStateError'
        ? unreadableImageReason(image)
        : String(error);
  return { tone: 'error', text: 'Die Datei lässt sich nicht lesen.', detail: [reason] };
}
