// A page never ends with a heading or the title of a notice.
// Tried over a whole sweep: one line more each time moves the text over the end of a page (audit
// 2026-11-16). The sweeps stand in files of their own, because a file runs in one piece and
// measuring the coverage slows them down many times; the single cases are in pdfLongValues.test.ts.
import { pageOf, pages, pdfWith } from '../support/pdfLongValues';
import { pieces } from '../support/pdfPieces';

describe('the end of a page', () => {
  it('keeps the heading of the signature lines with the first of them', async () => {
    const headingPages = new Set<number | undefined>();
    for (let count = 34; count <= 44; count++) {
      const text = Array.from({ length: count }, (_, i) => `Zeile ${i + 1}`).join('\n');
      const byPage = await pages(await pdfWith(2, text));
      const heading = pageOf(byPage, 'Unterschriften und Abschlüsse');
      expect(heading, `${count} lines`).toBeDefined();
      expect(heading, `${count} lines`).toBe(pageOf(byPage, '[1] '));
      headingPages.add(heading);
    }
    // The sweep moved the heading over a page break (audit 2026-12-25: it never came near one).
    expect(headingPages.size).toBeGreaterThan(1);
  }, 120_000);

  // Audit 2026-11-16, round 4: the checks before missed a heading at the end of an otherwise full
  // page. Headings and the titles of the notices are bold, the text under them is not: the last
  // line of a page before the Prüfblatt is never bold.
  it('never ends a page with a heading or the title of a notice', async () => {
    const cases: [string, Parameters<typeof pdfWith>][] = [
      ...Array.from({ length: 60 }, (_, i): [string, Parameters<typeof pdfWith>] => [
        `${i + 1} lines`,
        [2, Array.from({ length: i + 1 }, (_, n) => `Zeile ${n + 1}`).join('\n')],
      ]),
      ...Array.from({ length: 12 }, (_, i): [string, Parameters<typeof pdfWith>] => [
        `${i + 1} people`,
        [i + 1],
      ]),
      ...[5, 7].flatMap((count) =>
        [1, 2].map((lastMonth): [string, Parameters<typeof pdfWith>] => [
          `${count} lines, ${lastMonth} of last month`,
          [
            2,
            Array.from({ length: count }, (_, n) => `Zeile ${n + 1}`).join('\n'),
            undefined,
            lastMonth,
          ],
        ]),
      ),
    ];
    const ends: string[] = [];
    for (const [name, args] of cases) {
      const found = await pieces(await pdfWith(...args));
      const bold = found.find((piece) => piece.text === 'Unterschriften und Abschlüsse')?.font;
      // Without the heading's font the check below would pass empty (audit 2026-11-16, round 5).
      expect(bold, name).toBeDefined();
      const check = found.find((piece) => piece.text.startsWith('Prüfblatt'))?.page ?? Infinity;
      const pages = [...new Set(found.map((piece) => piece.page))].filter((page) => page < check);
      for (const page of pages) {
        const body = found.filter((piece) => piece.page === page && piece.y !== 28);
        const lowest = body.reduce((low, piece) => (piece.y < low.y ? piece : low));
        if (lowest.font === bold) ends.push(`${name}: „${lowest.text}“ ends page ${page}`);
      }
    }
    expect(ends).toEqual([]);
  }, 300_000);
});
