// The sheet about the duty to carry identity papers (§ 2a Abs. 2 SchwarzArbG): one page to print and
// sign, readable text, PDF/A markers, nothing machine-readable, no name in the file name. Invented data.
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { writeNoticePdf, type NoticePdfInput } from '../../src/io/noticePdf';
import { readPdfText, type PdfJsLike } from '../../src/io/pdfReader';
import type { PdfFonts } from '../../src/io/pdfWriter';
import { formVersion } from '../support/formFiles';
import { keepForPdfa } from '../support/pdfaOut';
import { QUESTIONNAIRE_ID } from '../support/sample';

const font = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
const FONTS: PdfFonts = {
  sans: font('NotoSans-Regular.subset.ttf'),
  bold: font('NotoSans-SemiBold.subset.ttf'),
  mono: font('NotoSansMono-Regular.subset.ttf'),
};
const notice = formVersion('sofortmeldung', '1.4.0').definition.infoBlocks.find(
  (block) => block.id === 'mitfuehrungspflicht',
);
if (notice?.sheet === undefined) throw new Error('no sheet');
const base: NoticePdfInput = {
  title: notice.title,
  text: notice.sheet,
  questionnaireId: QUESTIONNAIRE_ID,
  created: { local: '2026-12-26T10:00:00.000+01:00', utc: '2026-12-26T09:00:00.000Z' },
};
const textOf = async (input: NoticePdfInput) => {
  const written = await writeNoticePdf(input, FONTS);
  const read = await readPdfText(pdfjs as unknown as PdfJsLike, written.bytes.slice());
  return { written, text: read.lines.join(' ').replace(/\s+/g, ' ') };
};

it('fits on one page with both names, the law and a line for each signature', async () => {
  const { written, text } = await textOf({
    ...base,
    employer: 'Beispiel Bau GmbH',
    person: 'Erika Musterfrau',
  });
  keepForPdfa('hinweisblatt.pdf', written.bytes);
  expect(written.pages).toBe(1);
  expect(written.replaced).toBe(false);
  for (const part of [
    'Arbeitgeber: Beispiel Bau GmbH',
    'Beschäftigte Person: Erika Musterfrau',
    'Personalausweis, Pass, Passersatz oder Ausweisersatz',
    '§ 2a Abs. 1 Schwarzarbeitsbekämpfungsgesetz',
    'Unterschrift des Arbeitgebers',
    'Unterschrift der beschäftigten Person',
    'Er bewahrt es auf, solange die Beschäftigung dauert',
  ]) {
    expect(text).toContain(part);
  }
  expect(written.fileName).toMatch(/^Hinweisblatt_[0-9a-f]{8}\.pdf$/);
  const raw = Buffer.from(written.bytes).toString('latin1');
  expect(raw).toContain('pdfaid:part');
  expect(raw).not.toMatch(/\/JavaScript|\/EmbeddedFile|\/Launch/);
});

it('leaves lines to write on where a name is not known yet, still on one page', async () => {
  const { written, text } = await textOf(base);
  expect(written.pages).toBe(1);
  expect(text).toMatch(/Arbeitgeber: _{20,}/);
  expect(text).toMatch(/Beschäftigte Person: _{20,}/);
});

it('stays readable with the longest names', async () => {
  const { written, text } = await textOf({
    ...base,
    employer: 'Muster '.repeat(30),
    person: 'Ö'.repeat(60),
  });
  expect(written.pages).toBe(1);
  expect(text).toContain('Unterschrift der beschäftigten Person');
});
