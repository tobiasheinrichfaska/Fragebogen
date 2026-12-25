// A value taller than a page goes on over the next pages (audit 2026-11-16): the readable part drew
// each value in one piece, so a table of 30 or 100 people ran off the bottom of the page — only 8
// people were readable, although the data pages carried all and called themselves „identisch mit
// den Angaben vorn“. Fictitious data from the start point of the Monatsmeldung.
import type { PDFFont } from '@cantoo/pdf-lib';
import { readPdfText } from '../../src/io/pdfReader';
import { wrap } from '../../src/io/pdfWriter';
import { keepForPdfa } from '../support/pdfaOut';
import { pageOf, pages, pdfWith, PDFJS, readable } from '../support/pdfLongValues';
import { pieces } from '../support/pdfPieces';

describe('a value taller than a page in the readable part', () => {
  it.each([30, 100])(
    'shows all %i people of the table',
    async (people) => {
      const bytes = await pdfWith(people);
      const text = await readable(bytes);
      for (let i = 1; i <= people; i++) expect(text).toContain(`Beispiel, Person ${i}`);
    },
    60_000,
  );

  it('draws nothing below the bottom margin but the footer', async () => {
    const bytes = await pdfWith(100);
    keepForPdfa('lange-werte.pdf', bytes);
    const low = (await pieces(bytes)).filter((p) => p.y < 56 && p.y !== 28);
    expect(low).toEqual([]);
  }, 60_000);

  it('goes on with a long text over the next page', async () => {
    const text = Array.from({ length: 120 }, (_, i) => `Zeile ${i + 1} der Besonderheiten`).join(
      '\n',
    );
    const bytes = await pdfWith(2, text);
    const shown = await readable(bytes);
    for (const line of ['Zeile 1 der', 'Zeile 60 der', 'Zeile 120 der']) {
      expect(shown).toContain(line);
    }
    const low = (await pieces(bytes)).filter((p) => p.y < 56 && p.y !== 28);
    expect(low).toEqual([]);
  }, 60_000);

  it('names the field again where it goes on', async () => {
    const text = await readable(await pdfWith(30));
    expect(text).toContain('(Fortsetzung)');
  }, 60_000);
});

// Audit 2026-11-16, round 3: where a value breaks. A value that fits on a page stays whole, a row of
// a table is never torn apart, and a heading never stands alone at the end of a page.
describe('where a value goes on over the next page', () => {
  it('keeps every row of a table on one page', async () => {
    // Between the first line of a row and the next row a page may only end right before the next
    // row: the footer is the last line of a page.
    const { lines } = await readPdfText(PDFJS, await pdfWith(30));
    // A row's first line may stand next to the label („Mitarbeitende 1. Familienname …“).
    const at = (i: number) =>
      lines.findIndex((line) => new RegExp(`(^|\\s)${i}\\. Familienname`).test(line));
    for (let i = 1; i < 30; i++) {
      const between = lines.slice(at(i), at(i + 1));
      expect(at(i), `row ${i}`).toBeGreaterThanOrEqual(0);
      expect(
        between.slice(0, -1).filter((line) => line.startsWith('Fragebogen-ID')),
        `row ${i}`,
      ).toEqual([]);
    }
  }, 60_000);

  it.each([410, 420, 1200])(
    'keeps a heading with the first line of a long paragraph (%i words)',
    async (words) => {
      const text = Array.from({ length: words }, (_, i) => `w${i + 1}`).join(' ');
      const byPage = await pages(await pdfWith(1, text));
      const alone = [...byPage].filter(([, texts]) => texts.length === 1);
      expect(alone).toEqual([]);
      // Not alone, but also not left behind at the end of a full page (audit 2026-12-24).
      const heading = [...byPage].filter(([, texts]) => texts.includes('Besonderheiten'));
      expect(pageOf(byPage, 'w1 ')).toBeDefined();
      expect(heading.map(([page]) => page)).toEqual([pageOf(byPage, 'w1 ')]);
    },
    60_000,
  );
});

// Audit 2026-12-24: a word wider than the column was measured nearly whole again for every character
// of every line, so 3,000 characters without a space took 37 s and a crafted file froze the tab.
describe('a word wider than the column', () => {
  /** A font whose letters are 0.3 or 0.9 of the size wide, counting the characters it measures. */
  function countingFont() {
    const counted = { characters: 0 };
    const widthOfTextAtSize = (text: string, size: number) => {
      counted.characters += text.length;
      return [...text].reduce((sum, char) => sum + (char === 'i' ? 0.3 : 0.9) * size, 0);
    };
    return { counted, font: { widthOfTextAtSize } as unknown as PDFFont };
  }

  it('fills every line as far as it goes and loses nothing', () => {
    const { font: plain } = countingFont();
    const word = 'iiWiWWWiiiiW'.repeat(40);
    const lines = wrap(`vorn ${word}`, plain, 10, 100);
    expect(lines[0]).toBe('vorn');
    expect(lines.slice(1).join('')).toBe(word);
    lines.slice(1, -1).forEach((line, i) => {
      expect(plain.widthOfTextAtSize(line, 10)).toBeLessThanOrEqual(100);
      const following = lines[i + 2]?.[0] ?? '';
      expect(plain.widthOfTextAtSize(line + following, 10)).toBeGreaterThan(100);
    });
  });

  it('is cut one character a line in a column narrower than a character', () => {
    expect(wrap('WWW', countingFont().font, 10, 5)).toEqual(['W', 'W', 'W']);
  });

  it('is measured in proportion to its length', () => {
    const { counted, font: counting } = countingFont();
    wrap('-'.repeat(2000), counting, 9.5, 330);
    expect(counted.characters).toBeLessThan(2000 * 20);
  });
});
