import { deflateSync, inflateSync } from 'fflate';
import {
  CHARS_PER_LINE,
  DATA_LINES_MESSAGES,
  decodeDataLines,
  encodeDataLines,
  fromBase64Url,
  inflatePackage,
  MAX_PACKAGE_BYTES,
  toBase64Url,
} from './dataPages';

const ID = '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
const TEXT = JSON.stringify({
  hinweis: 'Erfundene Testdaten – Müller, Straße, „Zitat“',
  werte: Array.from({ length: 120 }, (_, i) => `Wert ${i} ${'x'.repeat(i % 17)}`),
});

function allLines(text = TEXT, id = ID): string[] {
  const block = encodeDataLines(text, id);
  return [...block.header, ...block.lines];
}

describe('base64url', () => {
  it('round-trips every length and byte value', () => {
    for (let length = 0; length < 40; length++) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 97 + length * 13) % 256);
      expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
    }
  });

  it.each(['ab+c', 'ab/c', 'abc=', 'a', 'ab c'])('refuses %j', (text) => {
    expect(fromBase64Url(text)).toBeUndefined();
  });
});

describe('encodeDataLines / decodeDataLines', () => {
  it('round-trips the exact text', () => {
    expect(decodeDataLines(allLines())).toMatchObject({
      ok: true,
      text: TEXT,
      questionnaireId: ID,
    });
  });

  it('reads lines in any order and with extra whitespace (pdf.js output)', () => {
    const shuffled = allLines()
      .reverse()
      .map((line) => line.replace(/ /g, '   '));
    expect(decodeDataLines(['Anlage: Daten', ...shuffled, 'Seite 3 von 3'])).toMatchObject({
      ok: true,
      text: TEXT,
    });
  });

  it('keeps every line inside the page: at most 106 characters', () => {
    const block = encodeDataLines(TEXT, ID);
    for (const line of [...block.header, ...block.lines]) {
      expect(line.length).toBeLessThanOrEqual(4 + 1 + CHARS_PER_LINE + 1 + 4);
    }
  });

  // Audit 2026-12-25: the PDF of the Kanzlei prints the name of every file it read in, and a name can
  // hold a header; the intact data pages then counted as damaged.
  it('takes the header of the data pages, not one repeated in the readable part before them', () => {
    const fake = encodeDataLines('{}', ID);
    const before = [`FRAGEBOGEN-DATEN 7 ID ${ID} ZEILEN 1 BYTES 1`, ...fake.header, ...fake.lines];
    expect(decodeDataLines([...before, 'Eingang', ...allLines()])).toMatchObject({
      ok: true,
      text: TEXT,
    });
  });

  // Audit 2026-12-26: of two PDFs joined into one file only the last questionnaire was read, and the
  // app said „Geprüft: … unverändert“; nothing named the first one.
  describe('with the data of several print-outs', () => {
    const others: [string, string[]][] = [
      ['another questionnaire', allLines(`${TEXT} `, ID.replace('3f', '4f'))],
      ['another state of the same questionnaire', allLines(TEXT.replace('Müller', 'Meier'))],
      ['a longer one', allLines(JSON.stringify([TEXT, TEXT.replaceAll('x', 'y')]))],
    ];

    it.each(others)('refuses %s in the same file, whichever comes first', (_, other) => {
      const own = allLines();
      const mixed = { ok: false, issue: 'mixed' };
      expect(decodeDataLines(['Seite 1', ...own, 'Seite 9', ...other])).toMatchObject(mixed);
      expect(decodeDataLines(['Seite 1', ...other, 'Seite 9', ...own])).toMatchObject(mixed);
      // Also where a page of the first one is damaged or missing.
      expect(decodeDataLines([...other.slice(0, 2), ...other.slice(5), ...own])).toMatchObject(
        mixed,
      );
    });

    it('reads the same print-out twice', () => {
      expect(decodeDataLines([...allLines(), 'Seite 1', ...allLines()])).toMatchObject({
        ok: true,
        text: TEXT,
      });
    });
  });

  it('names a damaged and a missing line', () => {
    const lines = allLines();
    const damaged = lines.map((line, i) =>
      i === 3
        ? line.replace(/ ([A-Za-z0-9_-])/, (_m, c: string) => ` ${c === 'A' ? 'B' : 'A'}`)
        : line,
    );
    const result = decodeDataLines(damaged.filter((_, i) => i !== 5));
    expect(result).toEqual({
      ok: false,
      issue: 'badLines',
      detail: ['Zeile 2 beschädigt', 'Zeile 4 fehlt'],
    });
  });

  it('names only a few missing lines when the header claims a huge count', () => {
    const header = `FRAGEBOGEN-DATEN 1 ID ${ID} ZEILEN 999999 BYTES 100`;
    const result = decodeDataLines([header, `SHA256 ${'0'.repeat(64)}`]);
    expect(result).toMatchObject({ ok: false, issue: 'badLines' });
    if (result.ok) return;
    expect(result.detail.length).toBeLessThanOrEqual(11);
    expect(result.detail.at(-1)).toBe('… und 999989 weitere');
  });

  it.each<[string, (lines: string[]) => string[], string]>([
    ['no data pages at all', () => ['Personalfragebogen', 'Seite 1 von 2'], 'notFound'],
    [
      'a newer format version',
      (l) => l.map((x) => x.replace('FRAGEBOGEN-DATEN 1 ', 'FRAGEBOGEN-DATEN 2 ')),
      'unknownVersion',
    ],
    ['a missing digest line', (l) => l.filter((x) => !x.startsWith('SHA256')), 'digestLineMissing'],
    [
      'a wrong digest',
      (l) => l.map((x) => (x.startsWith('SHA256') ? `SHA256 ${'0'.repeat(64)}` : x)),
      'digestMismatch',
    ],
    ['a wrong length', (l) => l.map((x) => x.replace(/BYTES \d+$/, 'BYTES 7')), 'lengthMismatch'],
  ])('refuses %s', (_label, change, issue) => {
    expect(decodeDataLines(change(allLines()))).toMatchObject({ ok: false, issue });
  });

  it('has a German message for every issue', () => {
    for (const message of Object.values(DATA_LINES_MESSAGES)) expect(message).toMatch(/\.$/);
  });
});

// Audit 2026-11-14: the size limit was checked only after inflating in full, so 400 KB of deflated
// zeros (a "bomb") took 400 MB and seconds before they were refused — through a link, QR codes or
// data pages alike. Inflating now stops as soon as the limit is passed.
describe('inflatePackage and its size limit', () => {
  const bomb = deflateSync(new Uint8Array(64 * 1024 * 1024), { level: 9 });

  it('stops inflating at the limit instead of inflating everything first', () => {
    // Cut off near its end: inflated in full, the stream ends too early ("corrupt"); a reader that
    // stops at the limit never gets there.
    const cut = bomb.subarray(0, bomb.length - 16);
    expect(() => inflateSync(cut)).toThrow();
    expect(inflatePackage(cut, { sha256Prefix: '' })).toEqual({ ok: false, issue: 'tooLarge' });
    expect(inflatePackage(bomb, { sha256Prefix: '' })).toEqual({ ok: false, issue: 'tooLarge' });
  });

  it('still reads a package of exactly the limit and names a broken stream corrupt', () => {
    const text = 'x'.repeat(MAX_PACKAGE_BYTES);
    const read = inflatePackage(deflateSync(new TextEncoder().encode(text)), { sha256Prefix: '' });
    expect(read.ok && read.text.length).toBe(MAX_PACKAGE_BYTES);
    expect(inflatePackage(Uint8Array.from([1, 2, 3, 4, 5]), { sha256Prefix: '' })).toEqual({
      ok: false,
      issue: 'corrupt',
    });
  });
});
