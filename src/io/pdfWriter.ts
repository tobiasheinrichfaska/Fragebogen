// The questionnaire as ONE PDF (Gemeinsame Grundsätze § 9a BVV: no attachment, no script): the
// readable part (answers by section, those of every role but the form's first shaded, footnotes for
// values changed in a later version, one signature line per version), the notices, the legal notes,
// the Prüfblatt, and the data pages — the package as text lines and as QR codes for the paper path.
// Target PDF/A-2u. Every page carries "Fragebogen-ID · Daten · Formular · Seite x von y".
import {
  fill,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFRef,
  PDFStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingRgbColor,
  type PDFFont,
  type PDFObject,
  type PDFOperator,
  type PDFPage,
  type RGB,
} from '@cantoo/pdf-lib';
import { describeRevised, describeValidity } from '../logic/validity';
import { derive, isRareCase, proposalLine, RARE_CASE } from '../logic/derivations';
import fontkit from '@cantoo/fontkit';
import { APP_VERSION } from '../appInfo';
import type { AppConfig } from '../logic/appConfig';
import {
  buildPackage,
  DRAFT_FORM_MESSAGE,
  ORIGIN_MESSAGES,
  packageText,
  type FormOrigin,
} from '../logic/dataPackage';
import { encodeDataLines } from '../logic/dataPages';
import { formatGermanDate } from '../logic/dates';
import { describeInputTypes, printedValue } from '../logic/display';
import { fileNameFor } from '../logic/fileNames';
import { roleLabel } from '../logic/form';
import { isTestVersion, registryOf, type RegisteredForm } from '../logic/formRegistry';
import type { FieldDefinition, FieldValue, FormDefinition, Questionnaire } from '../logic/model';
import { printedNotices, shadedRoleLabels } from '../logic/pdfContent';
import { signatureLayout } from '../logic/provenance';
import { qrPayloads } from '../logic/qrParts';
import { latestSealed } from '../logic/questionnaire';
import { pdfHead } from '../logic/flowGuide';
import { completenessGaps } from '../logic/requirements';
import { decodeStrokes } from '../logic/strokes';
import { formatLocalDateTime } from '../logic/time';
import { findingLines, LEVEL_LABELS, verifyQuestionnaire } from '../logic/verify';
import { monthTitle } from '../logic/payrollDraft';
import { payrollMonth } from '../logic/payrollHints';
import { isUnanswered, readPayroll } from '../logic/payrollTable';
import { drawPayrollTable } from './payrollPdf';
import { QR_GAP_MODULES, qrMatrix } from './qr';

export interface PdfFonts {
  sans: Uint8Array;
  bold: Uint8Array;
  mono: Uint8Array;
}

export interface PdfInput {
  questionnaire: Questionnaire;
  form: RegisteredForm;
  origin: FormOrigin;
  /** The form is only a draft in this build. */
  draftForm?: boolean;
  config: AppConfig;
  /** Device time of creation (shown on the Prüfblatt). */
  created: { local: string; utc: string };
  /** Protects a PDF passed on (Tobias 2026-11-06): AES-256 instead of PDF/A. */
  password?: string;
}

export interface PdfResult {
  bytes: Uint8Array;
  fileName: string;
  complete: boolean;
  protected: boolean;
  pages: number;
  dataLines: number;
  qrCodes: number;
  /** A character the fonts lack was printed as U+FFFD. */
  replaced: boolean;
}

export const A4: [number, number] = [595.28, 841.89];
export const MARGIN = 42;
export const BOTTOM = 56;
export const INK = rgb(0.11, 0.13, 0.19);
export const MUTED = rgb(0.36, 0.39, 0.45);
export const SHADE = rgb(0.91, 0.92, 0.94);
const LINE = rgb(0.8, 0.82, 0.86);
/** One QR module printed as 0.5 mm (in points) — readable by flatbed scanners and phone cameras. */
export const QR_MODULE = (0.5 / 25.4) * 72;

// Glyphs in the embedded subsets of Noto Sans (assets/fonts/README.md); anything else prints as
// U+FFFD. Noto Sans Mono, for check sums and data lines only, has fewer. Every letter of the Latin
// script in names is there: „Nguyễn“ and „GROẞMANN“ were printed mutilated (audit 2026-12-26).
const RANGES: readonly [number, number][] = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  [0x100, 0x24f],
  [0x250, 0x2af],
  [0x2bb, 0x2bc],
  [0x2be, 0x2bf],
  [0x2c6, 0x2c6],
  [0x2dc, 0x2dc],
  [0x1e00, 0x1eff],
  [0x2010, 0x2027],
  [0x2030, 0x2030],
  [0x2039, 0x203a],
  [0x20ac, 0x20ac],
  [0x2122, 0x2122],
  [0x2212, 0x2212],
];
const REPLACEMENT = String.fromCodePoint(0xfffd);
/** Noto Sans has no arrows, but people use them („Hauptkasse → Kasse Filiale Nord“). */
const WRITTEN_OUT: Readonly<Record<string, string>> = { '→': '->', '←': '<-' };
/** Said in the PDF and in the message about it where a character was replaced (audit 2026-12-26). */
export const REPLACED_NOTE = `Einzelne Schriftzeichen lassen sich in der PDF nicht darstellen. Dort steht stattdessen „${REPLACEMENT}“.`;

/** Text as the embedded fonts can show it; the data pages keep the exact value anyway. */
export function printable(text: string): string {
  return [...text.replace(/\t/g, ' ')]
    .map((char) => {
      if (char === '\n') return char;
      const code = char.codePointAt(0) ?? 0;
      return RANGES.some(([from, to]) => code >= from && code <= to)
        ? char
        : (WRITTEN_OUT[char] ?? REPLACEMENT);
    })
    .join('');
}

/** Top-to-bottom page filling with wrapped text (shared by the PDFs this app writes). */
export class Layout {
  page: PDFPage;
  y = 0;
  /** A character the fonts lack was printed as U+FFFD. */
  replaced = false;
  /** Width and height of every page begun from now on. */
  size: [number, number] = A4;
  constructor(
    private readonly doc: PDFDocument,
    readonly fonts: { sans: PDFFont; bold: PDFFont; mono: PDFFont },
  ) {
    this.page = this.newPage();
  }

  newPage(): PDFPage {
    this.page = this.doc.addPage(this.size);
    this.y = this.size[1] - MARGIN - 8;
    return this.page;
  }

  /** Text as the fonts can show it (`printable`); remembers when a character was replaced. */
  printable(text: string): string {
    const shown = printable(text);
    const count = (of: string) => of.split(REPLACEMENT).length;
    if (count(shown) > count(text)) this.replaced = true;
    return shown;
  }

  ensure(height: number): void {
    if (this.y - height < BOTTOM) this.newPage();
  }

  /** Wrapped text. */
  text(
    text: string,
    options: {
      font?: PDFFont;
      size?: number;
      x?: number;
      width?: number;
      color?: RGB;
      gap?: number;
    } = {},
  ): void {
    const font = options.font ?? this.fonts.sans;
    const size = options.size ?? 9.5;
    const x = options.x ?? MARGIN;
    const width = options.width ?? this.size[0] - MARGIN - x;
    const leading = size * 1.35;
    for (const line of wrap(this.printable(text), font, size, width)) {
      this.ensure(leading);
      this.page.drawText(line, { x, y: this.y, size, font, color: options.color ?? INK });
      this.y -= leading;
    }
    this.y -= options.gap ?? 0;
  }

  /** A heading, kept on one page with the `keep` points that follow it (audit 2026-11-16). */
  heading(text: string, size = 12, keep = 0): void {
    this.ensure(size * 3 + keep);
    this.y -= size * 0.6;
    this.text(text, { font: this.fonts.bold, size, gap: size * 0.3 });
  }

  rule(): void {
    this.ensure(8);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y + 4 },
      end: { x: this.size[0] - MARGIN, y: this.y + 4 },
      thickness: 0.5,
      color: LINE,
    });
    this.y -= 6;
  }
}

/**
 * How many leading characters of `text` fit the width, at least one. Searched from the front in
 * doubling steps, so a long word is not measured whole for every line (audit 2026-12-24).
 */
function fittingLength(text: string, font: PDFFont, size: number, width: number): number {
  const fits = (count: number) => font.widthOfTextAtSize(text.slice(0, count), size) <= width;
  let low = 1;
  let high = 2;
  while (high < text.length && fits(high)) {
    low = high;
    high *= 2;
  }
  if (high >= text.length) {
    high = text.length;
    if (fits(high)) return high;
  }
  // `low` fits (or is the minimum), `high` does not.
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}

export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const candidate = line === '' ? word : `${line} ${word}`;
      if (font.widthOfTextAtSize(candidate, size) <= width) {
        line = candidate;
        continue;
      }
      if (line !== '') lines.push(line);
      // A single word wider than the column (hashes, IBAN without spaces) is cut hard.
      let rest = word;
      for (;;) {
        const cut = fittingLength(rest, font, size, width);
        if (cut >= rest.length) break;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

function addLink(
  doc: PDFDocument,
  page: PDFPage,
  url: string,
  rect: [number, number, number, number],
): void {
  const annotation = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: rect,
    Border: [0, 0, 0],
    // Print flag: PDF/A requires annotations to be printable.
    F: 4,
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
  });
  page.node.addAnnot(doc.context.register(annotation));
}

function strokesPath(encoded: string): string | undefined {
  const decoded = decodeStrokes(encoded);
  if (!decoded.ok) return undefined;
  return decoded.strokes
    .map(
      (stroke) =>
        stroke.map((point, i) => `${i === 0 ? 'M' : 'L'}${point.x} ${point.y}`).join(' ') +
        (stroke.length === 1 ? ` L${(stroke[0]?.x ?? 0) + 1} ${stroke[0]?.y ?? 0}` : ''),
    )
    .join(' ');
}

/**
 * pdf-lib encrypts the streams only; this encrypts every string with the same key (ISO 32000-2,
 * 7.6.2), except the encryption dictionary's own. Declaring the strings plain instead
 * (/StrF /Identity) made Chrome's and Edge's viewer (PDFium) refuse the file (test report 2026-11-07).
 */
function encryptStrings(doc: PDFDocument): void {
  const security = doc.context.security;
  const own = doc.context.trailerInfo.Encrypt;
  if (!security || !(own instanceof PDFRef)) throw new Error('no encryption dictionary');
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (ref.objectNumber === own.objectNumber) continue;
    const encrypt = security.getEncryptFn(ref.objectNumber, ref.generationNumber);
    const sealed = (value: PDFObject): PDFObject => {
      if (value instanceof PDFString || value instanceof PDFHexString) {
        return PDFHexString.fromBytes(encrypt(value.asBytes()));
      }
      if (value instanceof PDFDict) {
        for (const [key, inner] of value.entries()) value.set(key, sealed(inner));
      } else if (value instanceof PDFArray) {
        value.asArray().forEach((inner, i) => value.set(i, sealed(inner)));
      } else if (value instanceof PDFStream) sealed(value.dict);
      return value;
    };
    const result = sealed(object);
    if (result !== object) doc.context.assign(ref, result);
  }
}

/** The form and its version; one that is only a draft in this build is called so (audit 2026-12-26). */
export const formVersionText = ({ id, version }: FormDefinition, draft = false): string =>
  `${id} ${version}${draft ? ' (Entwurf)' : ''}`;

const STATUS_TEXT = {
  draft: 'Entwurf',
  sealed: 'abgeschlossen',
  signed: 'unterschrieben',
} as const;

export async function writeQuestionnairePdf(
  input: PdfInput,
  fontBytes: PdfFonts,
): Promise<PdfResult> {
  const { questionnaire, form, origin, config } = input;
  const { definition } = form;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = {
    sans: await doc.embedFont(fontBytes.sans, { subset: true }),
    bold: await doc.embedFont(fontBytes.bold, { subset: true }),
    mono: await doc.embedFont(fontBytes.mono, { subset: true }),
  };
  const id = questionnaire.questionnaireId;
  const formVersion = formVersionText(definition, input.draftForm);
  const created = new Date(input.created.utc);
  doc.setTitle(`${definition.title} – Fragebogen ${id.slice(0, 8)}`);
  doc.setAuthor('Fragebogen-App');
  doc.setSubject(`Fragebogen-ID ${id}`);
  doc.setCreator(`Fragebogen ${APP_VERSION}`);
  doc.setProducer(`Fragebogen ${APP_VERSION}`);
  doc.setLanguage('de-DE');
  doc.setCreationDate(created);
  doc.setModificationDate(created);

  const gaps = completenessGaps(questionnaire, form);
  const complete = gaps.length === 0;
  const layout = new Layout(doc, fonts);
  const firstRole = definition.roles[0]?.id;
  const provenance = signatureLayout(questionnaire, definition);
  const footnotes = new Map(
    provenance.fields.flatMap((f) => (f.footnote === undefined ? [] : [[f.fieldId, f.footnote]])),
  );

  // --- Readable part ---------------------------------------------------------------------
  layout.text(definition.title, { font: fonts.bold, size: 16, gap: 2 });
  layout.text(
    [
      config.kanzleiName,
      `Fragebogen-ID ${id}`,
      `Formular ${formVersion}${!input.draftForm && isTestVersion(definition.version) ? ' (Testfassung)' : ''}`,
      describeRevised(definition),
    ]
      .filter(Boolean)
      .join(' · '),
    { size: 8.5, color: MUTED, gap: 6 },
  );
  // Whose turn it is, and what to do with the file: whoever opens it knows nothing else (2026-12-26).
  const head = pdfHead(questionnaire, form, gaps, config.appAddress);
  layout.text(head.status, { font: fonts.bold, size: 9.5, gap: 4 });
  if (head.next !== undefined) layout.text(head.next, { size: 9.5, gap: 4 });
  layout.text(
    'Diese PDF ist das Original. Bitte die Datei selbst weitergeben – nicht ausdrucken und neu einscannen, ' +
      'nicht neu speichern. Für Ausdrucke stehen die Daten zusätzlich als QR-Codes am Ende.',
    { size: 8.5, color: MUTED, gap: 4 },
  );
  if (config.appAddress) {
    const label = `App: ${config.appAddress}`;
    layout.ensure(14);
    layout.page.drawText(layout.printable(label), {
      x: MARGIN,
      y: layout.y,
      size: 9,
      font: fonts.sans,
      color: rgb(0.12, 0.37, 0.66),
    });
    const width = fonts.sans.widthOfTextAtSize(layout.printable(label), 9);
    addLink(doc, layout.page, config.appAddress, [
      MARGIN,
      layout.y - 2,
      MARGIN + width,
      layout.y + 9,
    ]);
    layout.y -= 16;
  }
  const others = shadedRoleLabels(definition, questionnaire);
  if (others.length > 0) {
    layout.text(`Grau hinterlegte Angaben stammen von: ${others.join(', ')}.`, {
      size: 8,
      color: MUTED,
      gap: 4,
    });
  }

  const labelWidth = 200;
  const valueWidth = A4[0] - 2 * MARGIN - labelWidth - 8;
  const VALUE_LINE = 12.8;
  const LABEL_LINE = 11.5;
  // Audit 2026-11-16: a value taller than a page (a table of 30 people, a long text) ran off the
  // bottom; it is drawn in pieces now, broken between its paragraphs (table rows, text lines) where
  // one fits, and the label is repeated with „(Fortsetzung)“ on the next page.
  const prepared = (field: FieldDefinition, value: FieldValue | undefined) => {
    const note = footnotes.get(field.id);
    const people = field.type === 'payrollTable' ? readPayroll(value).rows.length : 0;
    const printed =
      people === 0
        ? printedValue(field, value)
        : `${people === 1 ? 'eine Person' : `${people} Personen`}, siehe Tabelle auf den folgenden Seiten`;
    // Behind the last line of a list or table the mark looked like that line's own (review 2026-12-26).
    const several = printed.includes('\n');
    const mark = note === undefined ? '' : `  [${note}]`;
    const lines = layout
      .printable(several ? printed : `${printed}${mark}`)
      .split('\n')
      .flatMap((paragraph) => {
        // What does not fit in the line of a list goes on under its text, not under the dash.
        const hanging = paragraph.startsWith('– ') ? '   ' : '';
        const width = valueWidth - fonts.sans.widthOfTextAtSize(hanging, 9.5);
        return wrap(paragraph, fonts.sans, 9.5, width).map((line, i) => ({
          line: i === 0 ? line : `${hanging}${line}`,
          starts: i === 0,
        }));
      });
    const label = (text: string) =>
      wrap(layout.printable(several ? `${text}${mark}` : text), fonts.sans, 8.5, labelWidth - 6);
    return { lines, label: label(field.label), goesOn: label(`${field.label} (Fortsetzung)`) };
  };
  /** Lines of a value that fit from the current height down to the bottom margin. */
  const room = () => Math.floor((layout.y - BOTTOM - 4) / VALUE_LINE);
  // What a section heading takes (Layout.heading at size 11), and the lines left under it on a
  // fresh page: a value taller than that is broken, a shorter one moves to the next page as a whole.
  const HEADING = 11 * 0.6 + 11 * 1.35 + 11 * 0.3;
  const longer = Math.floor((A4[1] - MARGIN - 8 - HEADING - BOTTOM - 4) / VALUE_LINE);
  /** A piece of a value taller than a page starts where at least this many lines fit. */
  const MIN_PIECE = 3;
  /** The paragraph (table row, text line) that begins at `at`, in lines. */
  const paragraphAt = (lines: { starts: boolean }[], at: number) => {
    let paragraph = 1;
    while (at + paragraph < lines.length && !lines[at + paragraph]?.starts) paragraph++;
    return paragraph;
  };
  /**
   * The lines the value needs from `at` on where it begins: all of them when it fits on a page,
   * else its first paragraph (a paragraph taller than a page: a few lines), never less than its label.
   */
  const need = (lines: { starts: boolean }[], at: number, labelLines: number) => {
    const label = Math.ceil((labelLines * LABEL_LINE) / VALUE_LINE);
    const rest = lines.length - at;
    if (Math.max(rest, label) <= longer) return Math.max(rest, label);
    const paragraph = paragraphAt(lines, at);
    return Math.max(paragraph <= longer ? paragraph : MIN_PIECE, label);
  };
  for (const section of definition.sections) {
    const rows = section.fields.flatMap((field) => {
      const part = latestSealed(questionnaire, field.role);
      if (!part || !(field.id in part.data)) return [];
      return [{ field, ...prepared(field, part.data[field.id]) }];
    });
    const [first] = rows;
    if (!first) continue;
    // The heading stays with what its first value draws first (audit 2026-11-16, round 3).
    layout.ensure(HEADING + need(first.lines, 0, first.label.length) * VALUE_LINE + 4);
    layout.heading(section.title, 11);
    for (const { field, lines, label, goesOn } of rows) {
      let at = 0;
      do {
        const labelLines = at === 0 ? label : goesOn;
        if (room() < need(lines, at, labelLines.length)) layout.newPage();
        let take = Math.min(lines.length - at, room());
        if (at + take < lines.length) {
          // Break before a paragraph that does not fit, unless one paragraph fills the page.
          let cut = take;
          while (cut > 0 && !lines[at + cut]?.starts) cut--;
          if (cut > 0) take = cut;
        }
        const piece = lines.slice(at, at + take);
        const height = Math.max(piece.length * VALUE_LINE, labelLines.length * LABEL_LINE) + 4;
        if (field.role !== firstRole) {
          layout.page.drawRectangle({
            x: MARGIN - 4,
            y: layout.y - height + 10,
            width: A4[0] - 2 * MARGIN + 8,
            height,
            color: SHADE,
          });
        }
        labelLines.forEach((line, i) => {
          layout.page.drawText(line, {
            x: MARGIN,
            y: layout.y - i * LABEL_LINE,
            size: 8.5,
            font: fonts.sans,
            color: MUTED,
          });
        });
        piece.forEach(({ line }, i) => {
          layout.page.drawText(line, {
            x: MARGIN + labelWidth,
            y: layout.y - i * VALUE_LINE,
            size: 9.5,
            font: fonts.sans,
            color: INK,
          });
        });
        layout.y -= height;
        at += take;
      } while (at < lines.length);
    }
  }

  // --- Payroll tables, on pages of their own in landscape ---------------------------------------
  for (const field of definition.sections.flatMap((section) => section.fields)) {
    const data = latestSealed(questionnaire, field.role)?.data ?? {};
    if (field.type !== 'payrollTable' || isUnanswered(data[field.id])) continue;
    const month = payrollMonth(field, (other) => data[other]);
    const note = footnotes.get(field.id);
    layout.size = [A4[1], A4[0]];
    drawPayrollTable(layout, readPayroll(data[field.id]), {
      title: `${field.label}${month === undefined ? '' : `, ${monthTitle(month)}`}${note === undefined ? '' : ` [${note}]`}`,
      shaded: field.role !== firstRole,
      late: field.supplements !== undefined,
    });
  }
  if (layout.size !== A4) {
    layout.size = A4;
    layout.newPage();
  }

  if (footnotes.size > 0) {
    const notes = provenance.lines
      .filter((l) => [...footnotes.values()].includes(l.number))
      .map(
        (line) =>
          `[${line.number}] Wert geändert in Fassung ${line.version} (${line.roleLabel}), ${STATUS_TEXT[line.status]} am ${formatLocalDateTime(line.signedAtLocal)}; gedeckt durch Unterschriftszeile ${line.number}.`,
      );
    // Each footnote stays whole, the first with the heading (audit 2026-11-16, loop 6: a footnote of
    // two lines lost its second line to the next page).
    const noteHeight = (text: string) =>
      wrap(printable(text), fonts.sans, 8.5, A4[0] - 2 * MARGIN).length * 8.5 * 1.35;
    layout.heading('Abweichende Unterschriftsdaten', 10, noteHeight(notes[0] ?? ''));
    for (const text of notes) {
      layout.ensure(noteHeight(text));
      layout.text(text, { size: 8.5 });
    }
  }

  // --- Notices -----------------------------------------------------------------------------
  if (definition.infoBlocks.length > 0) {
    // Title, its line about the confirmation and the first line of the text stay together.
    const NOTICE_START = 9.5 * 1.35 + 2 * 8 * 1.35;
    layout.heading('Hinweise', 11, NOTICE_START);
    for (const { block, roleLabel: role, acknowledged } of printedNotices(
      definition,
      questionnaire,
    )) {
      layout.ensure(NOTICE_START);
      layout.text(block.title, { font: fonts.bold, size: 9.5 });
      layout.text(
        `${block.acknowledgement === 'paperHandout' ? 'Auf Papier ausgehändigt' : 'In der App gelesen'} – ` +
          `${acknowledged ? `bestätigt von: ${role}` : `noch nicht bestätigt (${role})`} · Stand ${block.asOf.split('-').reverse().join('.')}`,
        { size: 8, color: MUTED },
      );
      layout.text(block.text.replace(/\n\n/g, '\n'), { size: 8, gap: 6 });
    }
  }

  // --- Signature lines -----------------------------------------------------------------------
  // Each block — its line, the drawn picture or typed name, the system note and the hash — stays on
  // one page, and the heading with the first block (audit 2026-11-16: 110 pt were kept, a drawn
  // signature takes about 140).
  const textWidth = A4[0] - 2 * MARGIN;
  const linesOf = (text: string, font: PDFFont, size: number) =>
    wrap(printable(text), font, size, textWidth).length * size * 1.35;
  const signature = provenance.lines.map((line) => {
    const part = questionnaire.parts[line.role]?.find(
      (p) => p.seal?.contentHash === line.contentHash,
    );
    const note = part?.seal?.payload.systemNote;
    const head =
      `[${line.number}] ${line.roleLabel} – Fassung ${line.version}${line.current ? '' : ' (durch eine neuere Fassung ersetzt)'} – ` +
      `${STATUS_TEXT[line.status]} am ${formatLocalDateTime(line.signedAtLocal)} laut Gerät` +
      (line.signerName ? ` – ${line.signerName}` : '');
    const noteText = note
      ? `Systemvermerk: ${note.signedAtLocal} (${note.timeZone}) = ${note.signedAtUtc} · ${note.os} · ` +
        `${note.browser} ${note.browserVersion} · ${note.language} · Eingabe: ${describeInputTypes(note.inputTypes)} · App ${note.appVersion}`
      : undefined;
    const path = part?.signatureStrokes ? strokesPath(part.signatureStrokes) : undefined;
    const typed =
      part?.seal?.payload.signature?.method === 'typed'
        ? `Getippter Name: ${part.seal.payload.signature.typedName}`
        : undefined;
    const height =
      linesOf(head, fonts.bold, 9.5) +
      (path ? 400 * 0.2 + 6 : typed ? linesOf(typed, fonts.sans, 10) : 0) +
      (noteText ? linesOf(noteText, fonts.sans, 7.5) : 0) +
      linesOf(`SHA-256 ${line.contentHash}`, fonts.mono, 7) +
      8;
    return { line, head, noteText, path, typed, height };
  });
  const usable = A4[1] - MARGIN - 8 - BOTTOM;
  layout.ensure(HEADING + Math.min(signature[0]?.height ?? 110, usable - HEADING));
  layout.heading('Unterschriften und Abschlüsse', 11);
  for (const [i, { line, head, noteText, path, typed, height }] of signature.entries()) {
    // The first block shares its page with the heading (loop 6: a block taller than the rest of a
    // fresh page left the heading alone on it).
    layout.ensure(Math.min(height, usable - (i === 0 ? HEADING : 0)));
    layout.text(head, { font: fonts.bold, size: 9.5 });
    if (path) {
      const scale = 0.2;
      layout.ensure(400 * scale + 8);
      layout.page.drawSvgPath(path, {
        x: MARGIN,
        y: layout.y,
        scale,
        borderColor: INK,
        borderWidth: 1.6,
      });
      layout.page.drawLine({
        start: { x: MARGIN, y: layout.y - 400 * scale },
        end: { x: MARGIN + 1000 * scale, y: layout.y - 400 * scale },
        thickness: 0.5,
        color: LINE,
      });
      layout.y -= 400 * scale + 6;
    } else if (typed) {
      layout.text(typed, { size: 10 });
    }
    if (noteText) layout.text(noteText, { size: 7.5, color: MUTED });
    layout.text(`SHA-256 ${line.contentHash}`, { font: fonts.mono, size: 7, color: MUTED, gap: 8 });
  }
  layout.rule();
  const validity = describeValidity(definition);
  if (validity !== undefined) {
    layout.text(`Diese Formularfassung ${validity}.`, { size: 7.5, color: MUTED, gap: 2 });
  }
  if ((definition.limits ?? []).length > 0) {
    layout.text('Was dieser Fragebogen nicht abdeckt:', { size: 7.5, color: MUTED, gap: 1 });
    for (const limit of definition.limits ?? [])
      layout.text(`– ${limit}`, { size: 7.5, color: MUTED, gap: 1 });
  }
  for (const legal of definition.legalNotes)
    layout.text(legal, { size: 7.5, color: MUTED, gap: 2 });

  // --- Prüfblatt -------------------------------------------------------------------------------
  const text = packageText(buildPackage(questionnaire, form));
  const block = encodeDataLines(text, id);
  layout.newPage();
  layout.heading('Prüfblatt', 14);
  const verdict = verifyQuestionnaire(questionnaire, { registry: registryOf([form]) });
  const mono = { font: fonts.mono, size: 7.5 } as const;
  layout.text(`Fragebogen-ID: ${id}`, mono);
  layout.text(`Formular: ${formVersion}`, mono);
  layout.text(`Formular-Hash: ${form.definitionHash}`, mono);
  layout.text(`SHA-256 Datenblock: ${block.sha256}`, { ...mono, gap: 4 });
  layout.text(input.draftForm ? DRAFT_FORM_MESSAGE : ORIGIN_MESSAGES[origin], {
    size: 8.5,
    gap: 4,
  });
  layout.text(
    `Prüfung beim Erstellen der PDF (${formatLocalDateTime(input.created.local)} laut Gerät): ` +
      (verdict.level === 'ok'
        ? 'alle Teile unverändert seit ihrem Abschluss.'
        : verdict.level === 'warnings'
          ? 'unverändert, mit Hinweisen.'
          : 'fehlerhaft.'),
    { font: fonts.bold, size: 9 },
  );
  for (const part of verdict.parts) {
    const role = roleLabel(definition, part.role);
    layout.text(
      `${role}, Fassung ${part.version ?? '–'}: ${LEVEL_LABELS[part.level]}${part.confirmations.length ? ` (bestätigt durch ${part.confirmations.map((c) => (c.kind === 'seal' ? roleLabel(definition, c.role) : c.station)).join(', ')})` : ''}`,
      { size: 8.5 },
    );
    layout.text(`  ${part.contentHash ?? ''}`, { font: fonts.mono, size: 7, color: MUTED });
  }
  const proposals = derive(questionnaire, definition);
  if (isRareCase(questionnaire, definition, proposals)) {
    layout.text(RARE_CASE, { font: fonts.bold, size: 8.5 });
  }
  for (const proposal of proposals) {
    layout.text(`Vorschlag ${proposalLine(proposal)} (Die App entscheidet das nicht.)`, {
      size: 8.5,
    });
  }
  for (const line of findingLines(verdict)) {
    layout.text(`Hinweis: ${line}`, { size: 8 });
  }
  for (const receipt of questionnaire.receipts) {
    layout.text(
      `Eingang ${receipt.station} (${receipt.source === 'datev' ? 'DATEV-Ablage' : 'App'}): ${formatLocalDateTime(receipt.receivedAtLocal)}, Datei ${receipt.fileName}`,
      { size: 8.5 },
    );
  }
  if (layout.replaced) {
    layout.text(
      `Hinweis: ${REPLACED_NOTE} Die genauen Angaben stehen auf den Datenseiten; die App zeigt sie, wenn Sie die Datei dort öffnen.`,
      { font: fonts.bold, size: 8.5 },
    );
  }
  layout.rule();
  for (const sentence of [
    'Geprüft werden die Daten auf den Datenseiten am Ende, nicht der sichtbare Text vorn. Die App liest beim Öffnen die Datenseiten oder – bei einem Ausdruck – die QR-Codes.',
    'Die Unterschriften sind einfache elektronische Signaturen (Art. 3 Nr. 10 eIDAS-Verordnung). Zeitangaben und Systemvermerke stammen von den Geräten der Unterzeichnenden und sind deren Selbstauskunft.',
    'Die Hash-Werte zeigen versehentliche oder einfache Änderungen. Gegen eine vollständige Neuerzeugung schützen erst die Bestätigungen anderer Stationen und die Ablage mit Datum beim Empfänger.',
  ]) {
    layout.text(sentence, { size: 8, color: MUTED, gap: 3 });
  }

  // --- Data pages (text) ---------------------------------------------------------------------
  const LEADING = 9.4;
  let line = 0;
  while (line < block.lines.length) {
    const page = layout.newPage();
    let y = A4[1] - 50;
    page.drawText('Anlage: Daten in maschinenlesbarer Form', {
      x: MARGIN,
      y,
      size: 12,
      font: fonts.bold,
      color: INK,
    });
    y -= 16;
    page.drawText(
      'Nicht bearbeiten. Inhalt identisch mit den Angaben vorn; die App liest diese Seiten wieder ein.',
      { x: MARGIN, y, size: 8, font: fonts.sans, color: MUTED },
    );
    y -= 18;
    for (const header of block.header) {
      page.drawText(header, { x: MARGIN, y, size: 7.5, font: fonts.mono, color: INK });
      y -= LEADING;
    }
    y -= 5;
    while (line < block.lines.length && y > BOTTOM) {
      page.drawText(block.lines[line] ?? '', {
        x: MARGIN,
        y,
        size: 7.5,
        font: fonts.mono,
        color: INK,
      });
      y -= LEADING;
      line++;
    }
  }

  // --- Data pages (QR codes) ------------------------------------------------------------------
  const payloads = qrPayloads(block.compressed, id, block.sha256);
  const matrices = payloads.map(qrMatrix);
  const size = Math.max(...matrices.map((m) => m.length)) * QR_MODULE;
  const gap = QR_GAP_MODULES * QR_MODULE;
  const columns = Math.max(1, Math.floor((A4[0] - 2 * MARGIN + gap) / (size + gap)));
  let index = 0;
  while (index < matrices.length) {
    const page = layout.newPage();
    let top = A4[1] - 50;
    page.drawText('Anlage: Daten als QR-Codes (für Ausdrucke)', {
      x: MARGIN,
      y: top,
      size: 12,
      font: fonts.bold,
      color: INK,
    });
    top -= 16;
    page.drawText(
      printable(
        `Für den Papierweg: Die App liest diese ${matrices.length} Codes von einem Scan oder Foto. Reihenfolge egal; mehrere Fotos möglich.`,
      ),
      { x: MARGIN, y: top, size: 8, font: fonts.sans, color: MUTED },
    );
    top -= gap + 8;
    while (index < matrices.length && top - size > BOTTOM) {
      for (let column = 0; column < columns && index < matrices.length; column++, index++) {
        const matrix = matrices[index] ?? [];
        const left = MARGIN + column * (size + gap);
        // One rectangle per horizontal run of dark modules, all of a code filled at once in black
        // (audit 2026-11-14: drawRectangle per run was three quarters of the time to write a PDF —
        // each call builds, parses and wraps its own path; the geometry is the same).
        const runs: PDFOperator[] = [];
        matrix.forEach((row, r) => {
          for (let c = 0; c < row.length; c++) {
            if (!row[c]) continue;
            let end = c;
            while (row[end + 1]) end++;
            runs.push(
              rectangle(
                left + c * QR_MODULE,
                top - (r + 1) * QR_MODULE,
                (end - c + 1) * QR_MODULE,
                QR_MODULE + 0.01,
              ),
            );
            c = end;
          }
        });
        page.pushOperators(
          pushGraphicsState(),
          setFillingRgbColor(0, 0, 0),
          ...runs,
          fill(),
          popGraphicsState(),
        );
      }
      top -= size + gap;
    }
  }

  // --- Footer ----------------------------------------------------------------------------------
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    page.drawText(
      `Fragebogen-ID ${id.slice(0, 8)} · Daten ${block.sha256.slice(0, 8)} · Formular ${formVersion}${definition.revised ? ` · Stand ${formatGermanDate(definition.revised.slice(0, 10))} ${definition.revised.slice(11, 16)}` : ''} · Seite ${i + 1} von ${pages.length}`,
      { x: MARGIN, y: 28, size: 7.5, font: fonts.sans, color: MUTED },
    );
  });

  if (input.password === undefined) {
    doc.convertToPDFA({ conformance: '2U' });
  } else {
    // PDF/A forbids encryption, so a protected PDF is a plain one with AES-256 (V5/R6); the Kanzlei
    // files the merged PDF without a password. Owner = user password: no restrictions to unlock.
    doc.encrypt({ userPassword: input.password, ownerPassword: input.password });
    // The fonts are embedded first: their dictionaries carry strings too.
    await doc.flush();
    encryptStrings(doc);
  }
  // Without object streams every dictionary stays readable: anyone can check that the file holds
  // no script, no attachment and no launch action (Gemeinsame Grundsätze § 9a BVV).
  const bytes = await doc.save({ useObjectStreams: false });
  return {
    bytes,
    fileName: fileNameFor(definition.id, id, complete ? 'complete' : 'handover'),
    complete,
    protected: input.password !== undefined,
    pages: pages.length,
    dataLines: block.lines.length,
    qrCodes: payloads.length,
    replaced: layout.replaced,
  };
}
