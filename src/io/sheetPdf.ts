// The Erfassungsblatt of a hand-over to a payroll program as a PDF of its own for the Personalakte
// (one Unterlage per file, Gemeinsame Grundsätze § 9a BVV): whom it is about, the questionnaire parts
// it rests on (content hashes), what the Kanzlei entered, every value in the order of the program's
// masks, what was left out and what to check. PDF/A-2u, no script, no attachment, no data pages.
import fontkit from '@cantoo/fontkit';
import { PDFDocument, type RGB } from '@cantoo/pdf-lib';
import { APP_VERSION } from '../appInfo';
import type { AppConfig } from '../logic/appConfig';
import type { EmployeeMode, ExportMapping } from '../logic/exportMapping';
import { sheetFileName } from '../logic/fileNames';
import type { LugImport, NeededInput } from '../logic/lugImport';
import type { FormDefinition, Questionnaire } from '../logic/model';
import { latestSealed } from '../logic/questionnaire';
import { formatLocalDateTime } from '../logic/time';
import {
  A4,
  BOTTOM,
  formVersionText,
  INK,
  Layout,
  MARGIN,
  MUTED,
  REPLACED_NOTE,
  wrap,
  type PdfFonts,
} from './pdfWriter';

export interface SheetPdfInput {
  questionnaire: Questionnaire;
  definition: FormDefinition;
  /** The form is only a draft in this build. */
  draftForm?: boolean;
  mapping: ExportMapping;
  result: LugImport;
  inputs: NeededInput[];
  mandant: string;
  mode?: EmployeeMode;
  config: AppConfig;
  /** Device time of creation. */
  created: { local: string; utc: string };
}

export const MODE_TEXT: Readonly<Record<EmployeeMode, string>> = {
  neu: 'neu anlegen',
  vorhanden: 'vorhandenen Mitarbeiter ergänzen',
};

/** A line on the right of a row: of the value or, smaller, of the note under it. */
interface SheetLine {
  text: string;
  size: number;
  leading: number;
  color: RGB;
}

const LABEL_LEADING = 11.5;
/** What a row may take under the heading of its mask on a page of its own (`Layout.heading`). */
const TALLEST_ROW = A4[1] - MARGIN - 8 - BOTTOM - 9.5 * 3;

const rowHeight = (label: readonly string[], valued: readonly SheetLine[]) =>
  Math.max(
    valued.reduce((sum, { leading }) => sum + leading, 0),
    label.length * LABEL_LEADING,
  ) + 3;

export async function writeSheetPdf(
  input: SheetPdfInput,
  fontBytes: PdfFonts,
): Promise<{ bytes: Uint8Array; fileName: string; pages: number; replaced: boolean }> {
  const { questionnaire, definition, mapping, result } = input;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = {
    sans: await doc.embedFont(fontBytes.sans, { subset: true }),
    bold: await doc.embedFont(fontBytes.bold, { subset: true }),
    mono: await doc.embedFont(fontBytes.mono, { subset: true }),
  };
  const id = questionnaire.questionnaireId;
  const created = new Date(input.created.utc);
  doc.setTitle(`Erfassungsblatt ${mapping.title} – Fragebogen ${id.slice(0, 8)}`);
  doc.setAuthor('Fragebogen-App');
  doc.setSubject(`Fragebogen-ID ${id}`);
  doc.setCreator(`Fragebogen ${APP_VERSION}`);
  doc.setProducer(`Fragebogen ${APP_VERSION}`);
  doc.setLanguage('de-DE');
  doc.setCreationDate(created);
  doc.setModificationDate(created);

  const layout = new Layout(doc, fonts);
  const small = { size: 8.5, color: MUTED } as const;
  // A heading takes the first line under it along, so it never ends a page alone.
  const line = 8.5 * 1.35;
  const { employee } = result;
  layout.text(`Erfassungsblatt ${mapping.title}`, { font: fonts.bold, size: 16, gap: 2 });
  layout.text(
    [
      input.config.kanzleiName,
      `Fragebogen-ID ${id}`,
      `Formular ${formVersionText(definition, input.draftForm)}`,
    ]
      .filter(Boolean)
      .join(' · '),
    { ...small, gap: 6 },
  );
  layout.text(
    `Mandant ${input.mandant || '–'} · Mitarbeiter ${employee.number || '–'}` +
      (input.mode ? ` (${MODE_TEXT[input.mode]})` : '') +
      ` · ${[employee.name, employee.firstName].filter(Boolean).join(', ') || '–'}` +
      (employee.start ? ` · Eintritt ${employee.start}` : ''),
    { font: fonts.bold, size: 10, gap: 2 },
  );
  layout.text(
    `Erstellt am ${formatLocalDateTime(input.created.local)} laut Gerät · App ${APP_VERSION}. ` +
      (result.text === undefined
        ? `Noch keine Importdatei: ${result.blocking.join(' ')}`
        : 'Die Importdatei enthält die Werte dieses Blatts ohne die als nicht übertragen markierten.'),
    { ...small, gap: 6 },
  );

  layout.heading('Grundlage', 10, line);
  const sealed = definition.roles.filter((role) => latestSealed(questionnaire, role.id)?.seal);
  if (sealed.length === 0) layout.text('Grundlage: noch kein abgeschlossener Teil.', { size: 8.5 });
  for (const role of sealed) {
    const part = latestSealed(questionnaire, role.id);
    if (!part?.seal) continue;
    layout.text(`${role.label}, Fassung ${part.seal.payload.version}`, { size: 8.5 });
    layout.text(`SHA-256 ${part.seal.contentHash}`, { font: fonts.mono, size: 7, color: MUTED });
  }

  if (input.inputs.length > 0) {
    layout.heading('Von der Kanzlei eingetragen', 10, line);
    for (const needed of input.inputs) {
      const shown = needed.input.options?.find((o) => o.value === needed.value);
      layout.text(
        `${needed.input.label}: ${needed.value ? `${needed.value}${shown ? ` – ${shown.label}` : ''}` : '– (fehlt)'}` +
          (needed.context.length
            ? ` (Angabe im Fragebogen: ${needed.context.map((c) => `${c.label}: ${c.value}`).join('; ')})`
            : ''),
        { size: 8.5 },
      );
    }
  }

  const labelWidth = 220;
  const valueWidth = A4[0] - 2 * MARGIN - labelWidth - 8;
  const drawRow = (label: readonly string[], valued: readonly SheetLine[]) => {
    label.forEach((text, i) => {
      layout.page.drawText(text, {
        x: MARGIN,
        y: layout.y - i * LABEL_LEADING,
        size: 8.5,
        font: fonts.sans,
        color: MUTED,
      });
    });
    let y = layout.y;
    for (const { text, size, leading, color } of valued) {
      layout.page.drawText(text, { x: MARGIN + labelWidth, y, size, font: fonts.sans, color });
      y -= leading;
    }
    layout.y -= rowHeight(label, valued);
  };
  let mask: string | undefined;
  for (const row of result.sheet) {
    const value = row.problem ? `– (${row.problem})` : row.value || '–';
    const valueLines = wrap(layout.printable(value), fonts.sans, 9, valueWidth);
    const noteLines =
      row.note === undefined
        ? []
        : wrap(layout.printable(`Hinweis: ${row.note}`), fonts.sans, 7.5, valueWidth);
    const valued: SheetLine[] = [
      ...valueLines.map((text) => ({
        text,
        size: 9,
        leading: 12,
        color: row.problem ? MUTED : INK,
      })),
      ...noteLines.map((text) => ({ text, size: 7.5, leading: 10, color: MUTED })),
    ];
    const label = (text: string) => wrap(layout.printable(text), fonts.sans, 8.5, labelWidth - 6);
    const labelLines = label(row.field);
    // A row stays together; one taller than a page goes on over the next ones, its label repeated
    // (audit 2026-12-25).
    const height = rowHeight(labelLines, valued);
    const start = height > TALLEST_ROW ? rowHeight(labelLines, valued.slice(0, 3)) : height;
    if (row.mask !== mask) {
      mask = row.mask;
      layout.heading(row.mask.split('|').join(' › '), 9.5, start);
    }
    layout.ensure(start);
    let shown = labelLines;
    for (let at = 0; at < valued.length;) {
      let end = at + 1;
      const fits = (to: number) => layout.y - rowHeight(shown, valued.slice(at, to)) >= BOTTOM;
      while (end < valued.length && fits(end + 1)) end++;
      drawRow(shown, valued.slice(at, end));
      at = end;
      if (at < valued.length) layout.newPage();
      shown = label(`${row.field} (Fortsetzung)`);
    }
  }

  if (result.problems.length > 0) {
    layout.heading(`Nicht übertragen – in ${mapping.title} selbst erfassen`, 10, line);
    for (const problem of result.problems) layout.text(`– ${problem}`, { size: 8.5 });
  }
  if (result.notes.length > 0) {
    layout.heading('Übertragen, bitte im Importprotokoll prüfen', 10, line);
    for (const note of result.notes) layout.text(`– ${note}`, { size: 8.5 });
  }
  if (result.checks.length > 0) {
    layout.heading('Vorschläge der App – bitte prüfen', 10, line);
    for (const check of result.checks) layout.text(`– ${check}`, { size: 8.5 });
  }
  if (result.stays.length > 0) {
    layout.heading(
      `Frühere Einträge beendet die Datei nicht – in ${mapping.title} prüfen`,
      10,
      line,
    );
    for (const entry of result.stays) layout.text(`– ${entry}`, { size: 8.5 });
  }
  if ((mapping.howTo ?? []).length > 0) {
    layout.heading('Einspielen', 10, line);
    for (const step of mapping.howTo ?? []) layout.text(step, { size: 8.5 });
  }
  if (layout.replaced) {
    layout.heading('Hinweis zur Schrift', 10, line);
    layout.text(`${REPLACED_NOTE} Die genauen Angaben zeigt die App.`, { size: 8.5 });
  }

  const pages = doc.getPages();
  pages.forEach((page, i) => {
    page.drawText(
      layout.printable(
        `Erfassungsblatt ${mapping.title} · Fragebogen-ID ${id.slice(0, 8)} · Seite ${i + 1} von ${pages.length}`,
      ),
      { x: MARGIN, y: 28, size: 7.5, font: fonts.sans, color: MUTED },
    );
  });
  doc.convertToPDFA({ conformance: '2U' });
  const bytes = await doc.save({ useObjectStreams: false });
  return {
    bytes,
    fileName: sheetFileName(mapping.target, input.mandant, employee.number, id),
    pages: pages.length,
    replaced: layout.replaced,
  };
}
