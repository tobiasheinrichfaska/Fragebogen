// The first draft of the Monatsmeldung (a table and a text per person) with long answers, written as a PDF: shared by the tests of single
// cases (tests/io/pdfLongValues.test.ts) and of whole sweeps (tests/io/pdf*Ends.test.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readPdfText, type PdfJsLike } from '../../src/io/pdfReader';
import { writeQuestionnairePdf, type PdfFonts } from '../../src/io/pdfWriter';
import { buildStartPoint, parseStartPoint, type StartPoint } from '../../src/logic/startPoints';
import { FIXTURE_FORMS_DIR, readJson, registeredFrom } from './formFiles';
import { pieces } from './pdfPieces';
import { note, QUESTIONNAIRE_ID } from './sample';

const font = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
export const FONTS: PdfFonts = {
  sans: font('NotoSans-Regular.subset.ttf'),
  bold: font('NotoSans-SemiBold.subset.ttf'),
  mono: font('NotoSansMono-Regular.subset.ttf'),
};
export const PDFJS = pdfjs as unknown as PdfJsLike;
export const CREATED = { local: '2026-11-30T10:00:00.000+01:00', utc: '2026-11-30T09:00:00.000Z' };
const form = registeredFrom(readJson(join(FIXTURE_FORMS_DIR, 'lohnmeldung', '0.1.0.json')));
const START = join(__dirname, '..', 'fixtures', 'startpunkte');

/** The signed Monatsmeldung of the start point with `people` people, and `text` as Besonderheiten. */
export async function pdfWith(people: number, text?: string, wageTypes?: string, lastMonth = 0) {
  const parsed = parseStartPoint(readJson(join(START, 'monatsmeldung-0.1.0.json')));
  if (!parsed.ok || !('form' in parsed.point)) throw new Error('start point');
  const point = structuredClone(parsed.point) as StartPoint;
  const [part] = point.parts;
  if (!part) throw new Error('no part');
  const answers = part.answers as Record<string, unknown>;
  answers.mitarbeitende = Array.from({ length: people }, (_, i) => ({
    rowId: `r${i + 1}`,
    maName: `Beispiel, Person ${i + 1}`,
    maVerguetungsart: 'stundenlohn',
    maVerguetung: '14,50',
    maFehltage: ['2026-11-03:urlaub', '2026-11-17:krank'],
    maUrlaubStunden: '6',
    maKrankStunden: '8',
  }));
  answers.monatWerte = [];
  if (text !== undefined) answers.besonderheiten = text;
  if (wageTypes !== undefined) answers.lohnarten = wageTypes;
  if (lastMonth > 0) {
    answers.fragVormonat = true;
    answers.vormonatWerte = Array.from({ length: lastMonth }, (_, i) => ({
      rowId: `r${i + 1}`,
      vormonatPerson: 'Beispiel, Person 1',
      vormonatLohnart: '1000 Stundenlohn',
      vormonatWert: String(i + 1),
    }));
  }
  let n = 0;
  const built = buildStartPoint(point, form, {
    questionnaireId: QUESTIONNAIRE_ID,
    nonce: () => String(++n).padStart(32, '0'),
    now: CREATED,
    systemNote: note(CREATED.local, CREATED.utc, ['keyboard']),
  });
  if (!built.ok) throw new Error(built.problems.join(' '));
  const written = await writeQuestionnairePdf(
    {
      questionnaire: built.session.questionnaire,
      form,
      origin: 'embedded',
      config: {},
      created: CREATED,
    },
    FONTS,
  );
  return written.bytes;
}

/** The readable part: everything before the Prüfblatt. */
export async function readable(bytes: Uint8Array): Promise<string> {
  const { lines } = await readPdfText(PDFJS, bytes);
  const end = lines.findIndex((line) => line.startsWith('Prüfblatt'));
  return lines.slice(0, end < 0 ? undefined : end).join('\n');
}

/** The pages and their text lines, footer left out. */
export async function pages(bytes: Uint8Array): Promise<Map<number, string[]>> {
  const byPage = new Map<number, string[]>();
  for (const piece of await pieces(bytes)) {
    if (piece.y === 28) continue;
    byPage.set(piece.page, [...(byPage.get(piece.page) ?? []), piece.text]);
  }
  return byPage;
}
export const pageOf = (byPage: Map<number, string[]>, start: string) =>
  [...byPage].find(([, texts]) => texts.some((text) => text.startsWith(start)))?.[0];
