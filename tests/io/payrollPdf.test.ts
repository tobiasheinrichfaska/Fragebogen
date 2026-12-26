// The payroll table in the PDF (2026-12-26): pages in landscape with every person, every column and the
// calendars, names on each part, nothing outside the margins. Fictitious data.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import { buildStartPoint, parseStartPoint } from '../../src/logic/startPoints';
import { formVersion } from '../support/formFiles';
import { keepForPdfa } from '../support/pdfaOut';
import { CREATED, FONTS } from '../support/pdfLongValues';
import { note, QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('lohnmeldung', '1.0.0');
const START = join(
  __dirname,
  '../../manual_tests/startpunkte/monatsmeldung-november-unterschrieben.json',
);

interface Table {
  columns: Record<string, unknown>[];
  rows: Record<string, unknown>[];
}

async function written(change: (table: Table) => void = () => undefined) {
  const parsed = parseStartPoint(JSON.parse(readFileSync(START, 'utf8')));
  if (!parsed.ok || !('form' in parsed.point)) throw new Error('start point');
  const { point } = parsed;
  change((point.parts[0]?.answers as Record<string, unknown>).lohntabelle as Table);
  let n = 0;
  const built = buildStartPoint(point, form, {
    questionnaireId: QUESTIONNAIRE_ID,
    nonce: () => String(++n).padStart(32, '0'),
    now: CREATED,
    systemNote: note(CREATED.local, CREATED.utc),
  });
  if (!built.ok) throw new Error(built.problems.join(' '));
  const { questionnaire } = built.session;
  const input = { questionnaire, form, origin: 'embedded', config: {}, created: CREATED } as const;
  return (await writeQuestionnairePdf(input, FONTS)).bytes;
}

interface Piece {
  text: string;
  x: number;
  y: number;
  end: number;
}

/** The pages with their size and their pieces of text. */
async function pagesOf(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  return Promise.all(
    Array.from({ length: doc.numPages }, async (_, i) => {
      const page = await doc.getPage(i + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      const pieces = (await page.getTextContent()).items.flatMap((item): Piece[] => {
        if (!('str' in item) || item.str.trim() === '') return [];
        const [x = 0, y = 0] = item.transform.slice(4) as number[];
        return [{ text: item.str, x, y, end: x + item.width }];
      });
      return { width, height, pieces, text: pieces.map(({ text }) => text).join(' ') };
    }),
  );
}
const landscape = (pages: Awaited<ReturnType<typeof pagesOf>>) =>
  pages.filter(({ width, height }) => width > height);

describe('the payroll table in the PDF', () => {
  it('stands on a page in landscape, the calendars below it', async () => {
    const bytes = await written();
    keepForPdfa('lohntabelle.pdf', bytes);
    const pages = await pagesOf(bytes);
    expect(pages[0]?.text).toContain('3 Personen, siehe Tabelle auf den folgenden Seiten');
    const [table, ...more] = landscape(pages);
    expect(more).toEqual([]);
    for (const text of [
      'Lohntabelle, November 2026',
      'Nachtzuschlag',
      '33 Erika Musterfrau',
      '12,00',
      '14,50 €',
      '1.500,00 €',
      '(scheidet aus)',
      '02.11.: Stundenlohn 8,00 Std. + Nachtzuschlag 25 % 2,00 Std.',
      // To compare with the payroll program (Tobias 2026-12-26).
      'Summen zum Abgleich: Lohntabelle, November 2026',
      'Stundenlohn (1000) 12,00 Std. 174,00 €',
      'Nachtzuschlag 25 % (1100) 2,00 Std. 7,25 €',
      'Gesamtbrutto 4.371,25 €',
      'Gehälter und Stundensätze einer früheren Meldung liegen hier nicht vor.',
    ]) {
      expect(table?.text).toContain(text);
    }
    // The signature follows on an upright page.
    const after = pages[pages.findIndex((page) => page === table) + 1];
    expect(after && after.height > after.width).toBe(true);
  }, 30_000);

  it('says of salary and rate whether they are as last month', async () => {
    const bytes = await written((table) => {
      const [erika, tobias, max] = table.rows;
      table.rows = [
        { ...erika, rates: { c2: '15' }, before: { c2: '14.50' } },
        { ...tobias, before: { c1: '1500.00' } },
        { ...max },
      ];
    });
    keepForPdfa('lohntabelle-vergleich.pdf', bytes);
    const [table] = landscape(await pagesOf(bytes));
    // "geändert, bisher 14,50 €" in two lines of a narrow column.
    for (const text of ['geändert,', 'bisher 14,50 €', 'unverändert', 'neu', '1.500,00 €']) {
      expect(table?.pieces.map((piece) => piece.text)).toContain(text);
    }
    expect(table?.text).toContain('verglichen mit der eingelesenen Meldung des Vormonats');
  }, 30_000);

  it('names everybody in every part and stays within the margins', async () => {
    const people = 60;
    const bytes = await written((table) => {
      table.columns = [
        ...table.columns,
        ...Array.from({ length: 15 }, (_, i) => ({
          id: `c${i + 10}`,
          kind: 'betrag',
          number: String(3000 + i),
          label: `Sonderzahlungsvereinbarung Teil ${i + 1}`,
        })),
      ];
      table.rows = Array.from({ length: people }, (_, i) => ({
        rowId: `r${i + 1}`,
        number: String(1000 + i),
        name: `Person${i + 1} mit einem recht langen Familiennamen`,
        cells: Object.fromEntries([
          ['c1', '1.234.567,89'],
          ...Array.from({ length: 15 }, (_, c) => [`c${c + 10}`, '98.765,43']),
        ]),
        days: ['2026-11-03:krank', '2026-11-09:urlaub'],
      }));
    });
    const wide = landscape(await pagesOf(bytes));
    const parts = Math.max(
      ...wide.map(({ text }) => Number(/Teil \d+ von (\d+)\)/.exec(text)?.[1] ?? 0)),
    );
    expect(parts).toBeGreaterThan(1);
    for (let i = 1; i <= people; i++) {
      const named = wide.filter(({ pieces }) =>
        pieces.some(({ text }) => text.startsWith(`Person${i} `)),
      );
      expect(named.length, `person ${i}`).toBeGreaterThanOrEqual(parts);
    }
    for (const { width, pieces } of wide) {
      const outside = pieces.filter(
        ({ x, y, end }) => x < 41 || end > width - 41 || (y < 56 && y !== 28),
      );
      expect(outside).toEqual([]);
    }
  }, 60_000);
});
