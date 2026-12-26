// The sheet an employer hands out on paper: a notice of the form with lines for both signatures, e.g. the
// duty to carry identity papers (§ 2a Abs. 2 SchwarzArbG: „nachweislich und schriftlich“; Tobias
// 2026-12-26). One page to print, no answers but the names already given, nothing to read back.
import fontkit from '@cantoo/fontkit';
import { PDFDocument } from '@cantoo/pdf-lib';
import { APP_VERSION } from '../appInfo';
import { noticeFileName } from '../logic/fileNames';
import { A4, INK, Layout, MARGIN, MUTED, type PdfFonts } from './pdfWriter';

export interface NoticePdfInput {
  title: string;
  /** What the sheet says (`InfoBlock.sheet`). */
  text: string;
  /** As far as the employer has given them; an empty line to fill in by hand otherwise. */
  employer?: string | undefined;
  person?: string | undefined;
  questionnaireId: string;
  /** Device time of creation. */
  created: { local: string; utc: string };
}

/** A line to write on, with what belongs there below it. */
function signingLine(layout: Layout, left: string, right: string): void {
  layout.ensure(52);
  layout.y -= 34;
  const split = MARGIN + 170;
  for (const [x, end, label] of [
    [MARGIN, split - 16, left],
    [split, A4[0] - MARGIN, right],
  ] as const) {
    layout.page.drawLine({
      start: { x, y: layout.y + 11 },
      end: { x: end, y: layout.y + 11 },
      thickness: 0.7,
      color: INK,
    });
    layout.page.drawText(layout.printable(label), {
      x,
      y: layout.y,
      size: 8,
      font: layout.fonts.sans,
      color: MUTED,
    });
  }
  layout.y -= 14;
}

export async function writeNoticePdf(
  input: NoticePdfInput,
  fontBytes: PdfFonts,
): Promise<{ bytes: Uint8Array; fileName: string; pages: number; replaced: boolean }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = {
    sans: await doc.embedFont(fontBytes.sans, { subset: true }),
    bold: await doc.embedFont(fontBytes.bold, { subset: true }),
    mono: await doc.embedFont(fontBytes.mono, { subset: true }),
  };
  const created = new Date(input.created.utc);
  doc.setTitle(input.title);
  doc.setAuthor('Fragebogen-App');
  doc.setCreator(`Fragebogen ${APP_VERSION}`);
  doc.setProducer(`Fragebogen ${APP_VERSION}`);
  doc.setLanguage('de-DE');
  doc.setCreationDate(created);
  doc.setModificationDate(created);

  const layout = new Layout(doc, fonts);
  const blank = '________________________________________________';
  layout.text(input.title, { font: fonts.bold, size: 15, gap: 12 });
  layout.text(`Arbeitgeber: ${input.employer ?? blank}`, { size: 11, gap: 6 });
  layout.text(`Beschäftigte Person: ${input.person ?? blank}`, { size: 11, gap: 14 });
  layout.text(input.text, { size: 11, gap: 16 });
  layout.heading('Für den Arbeitgeber', 11);
  layout.text('Dieses Blatt habe ich der oben genannten Person ausgehändigt.', { size: 10 });
  signingLine(layout, 'Ort, Datum', 'Unterschrift des Arbeitgebers');
  layout.heading('Für die beschäftigte Person', 11);
  layout.text('Ich habe diesen Hinweis auf Papier erhalten und gelesen.', { size: 10 });
  signingLine(layout, 'Ort, Datum', 'Unterschrift der beschäftigten Person');
  layout.y -= 10;
  layout.text(
    'Bitte zweimal ausdrucken: ein Blatt für die beschäftigte Person, das unterschriebene für den Arbeitgeber. Er bewahrt es auf, solange die Beschäftigung dauert, und legt es bei einer Prüfung vor.',
    { size: 8.5, color: MUTED },
  );
  doc.convertToPDFA({ conformance: '2U' });
  const bytes = await doc.save({ useObjectStreams: false });
  return {
    bytes,
    fileName: noticeFileName(input.questionnaireId),
    pages: doc.getPageCount(),
    replaced: layout.replaced,
  };
}
