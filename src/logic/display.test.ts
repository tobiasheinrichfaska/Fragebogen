import { describeInputTypes, displayValue, printedValue, editValue, EMPTY_VALUE } from './display';
import type { FieldDefinition, FieldType } from './model';
import { normalizeFieldValue } from './normalize';

const field = (type: FieldType, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  id: 'f',
  role: 'person',
  type,
  label: 'Feld',
  required: false,
  purpose: 'Test',
  ...extra,
});

const OPTIONS = [
  { id: 'a', label: 'Erste' },
  { id: 'b', label: 'Zweite' },
];

describe('displayValue', () => {
  it.each<[FieldType, unknown, string]>([
    ['text', 'Erika Musterfrau', 'Erika Musterfrau'],
    ['date', '2026-11-02', '02.11.2026'],
    ['money', '1234567.50', '1.234.567,50 €'],
    ['money', '0.05', '0,05 €'],
    ['boolean', true, 'Ja'],
    ['boolean', false, 'Nein'],
    ['iban', 'DE89370400440532013000', 'DE89 3704 0044 0532 0130 00'],
    ['taxId', '86095742719', '86 095 742 719'],
    ['svNumber', '65170590M520', '65 170590 M 520'],
    ['betriebsnummer', '12345671', '12345671'],
  ])('%s %j → %j', (type, value, shown) => {
    expect(displayValue(field(type), value as never)).toBe(shown);
  });

  it.each<[FieldType, string, string]>([
    ['money', '12.00', '12,00 €'],
    ['money', '123.00', '123,00 €'],
    ['money', '1234.00', '1.234,00 €'],
    ['money', 'abc', 'abc,00 €'],
    ['number', '-1234567.5', '\u22121.234.567,5'],
    ['number', '999', '999'],
  ])('groups the digits of %s %j → %j', (type, value, shown) => {
    expect(displayValue(field(type), value)).toBe(shown);
  });

  // Audit 2026-12-24: the grouping looked to the end of the number at every digit, so a crafted link
  // of 1,500 characters with a number of 300,000 digits froze the tab for minutes.
  it.each<FieldType>(['money', 'number'])('groups a crafted endless %s at once', (type) => {
    const started = performance.now();
    const shown = displayValue(field(type), '1'.repeat(150_000));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(shown.startsWith('111.111.111.')).toBe(true);
  });

  it('shows option labels, not ids', () => {
    expect(displayValue(field('choice', { options: OPTIONS }), 'b')).toBe('Zweite');
    expect(displayValue(field('multiChoice', { options: OPTIONS }), ['a', 'b'])).toBe(
      'Erste, Zweite',
    );
  });

  // Chrome evaluation 2026-11-13 (B10): „Dienstag, Donnerstag, Freitag, Mittwoch, Montag“.
  it('shows several choices in the order of the options, not sorted by id', () => {
    const days = [
      { id: 'mo', label: 'Montag' },
      { id: 'di', label: 'Dienstag' },
      { id: 'mi', label: 'Mittwoch' },
    ];
    const stored = normalizeFieldValue(field('multiChoice', { options: days }), ['mo', 'mi', 'di']);
    if (!stored.ok) throw new Error(stored.issue);
    expect(stored.value).toEqual(['di', 'mi', 'mo']);
    expect(displayValue(field('multiChoice', { options: days }), stored.value)).toBe(
      'Montag, Dienstag, Mittwoch',
    );
  });

  it('shows ids that are no options last, in stored order and as often as stored', () => {
    const stored = ['x', 'b', 'x', 'a', 'a'];
    expect(displayValue(field('multiChoice', { options: OPTIONS }), stored)).toBe(
      'Erste, Zweite, x, x',
    );
  });

  // Audit 2026-12-24: options times chosen ids, so a crafted sealed part froze every screen that
  // showed it for about 15 seconds.
  it('shows tens of thousands of choices at once', () => {
    const options = Array.from({ length: 25_000 }, (_, i) => ({ id: `o${i}`, label: `L${i}` }));
    const stored = ['o1', 'o0', ...Array.from({ length: 60_000 }, (_, i) => `x${i}`)];
    const started = performance.now();
    const shown = displayValue(field('multiChoice', { options }), stored);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(shown.startsWith('L0, L1, x0, x1, ')).toBe(true);
  });

  // Tobias 2026-12-26: what a consent covers stands as a list in the PDF.
  it('prints several long choices as a list, short ones side by side', () => {
    const options = [
      { id: 'est', label: 'Einkommensteuererklärung' },
      { id: 'ebilanz', label: 'E-Bilanz' },
      { id: 'mo', label: 'Montag' },
    ];
    const printed = (value: string[]) => printedValue(field('multiChoice', { options }), value);
    expect(printed(['ebilanz', 'est'])).toBe('– Einkommensteuererklärung\n– E-Bilanz');
    expect(printed(['ebilanz', 'mo'])).toBe('E-Bilanz, Montag');
    expect(printed(['est'])).toBe('Einkommensteuererklärung');
    expect(printedValue(field('multiChoice', { options }), null)).toBe(EMPTY_VALUE);
    expect(printedValue(field('text'), 'Erika')).toBe('Erika');
  });

  // Audit 2026-12-25: the column label once per row, so a crafted sealed table exceeded the longest
  // string there is; the screen went blank and the Kanzlei lost its inbox.
  it('ends a crafted endless table with the number of rows left out', () => {
    const columns = [field('text', { id: 'spalte', label: 'L'.repeat(600_000) })];
    const rows = Array.from({ length: 300_000 }, () => ({}));
    const shown = displayValue(field('repeatGroup', { columns }), rows);
    expect(shown.length).toBeLessThan(2_000_000);
    expect(shown).toMatch(/^1\. L+: –\n2\. L+: –\n… weitere Zeilen: 299998$/);
  });

  it('shows every row of a full table with long answers', () => {
    const columns = Array.from({ length: 20 }, (_, i) =>
      field('text', { id: `c${i}`, label: `Spalte ${i}` }),
    );
    const row = Object.fromEntries(columns.map(({ id }) => [id, 'x'.repeat(200)]));
    const lines = displayValue(
      field('repeatGroup', { columns }),
      Array.from({ length: 100 }, () => row),
    ).split('\n');
    expect(lines).toHaveLength(100);
    expect(lines.at(-1)).toMatch(/^100\. Spalte 0: x/);
  });

  it('shows unanswered fields as a dash', () => {
    expect(displayValue(field('text'), null)).toBe(EMPTY_VALUE);
    expect(displayValue(field('text'), undefined)).toBe(EMPTY_VALUE);
  });
});

describe('editValue', () => {
  it.each<[FieldType, string]>([
    ['date', '02.11.2026'],
    ['money', '1.234,50'],
    ['text', 'Musterweg 1'],
    ['svNumber', '65170590M520'],
  ])('%s gives text that normalises back to the stored value', (type, typed) => {
    const stored = normalizeFieldValue(field(type), typed);
    if (!stored.ok) throw new Error(stored.issue);
    const again = normalizeFieldValue(field(type), editValue(field(type), stored.value));
    expect(again).toEqual(stored);
  });

  // Chrome evaluation 2026-11-13 (B30): back on the page, „DE89370400440532013000“ stood ungrouped.
  it.each<[FieldType, string, string]>([
    ['iban', 'DE89370400440532013000', 'DE89 3704 0044 0532 0130 00'],
    ['taxId', '86095742719', '86 095 742 719'],
    ['svNumber', '65170590M520', '65 170590 M 520'],
  ])('shows %s in its groups for editing, as everywhere else', (type, stored, shown) => {
    expect(editValue(field(type), stored)).toBe(shown);
    expect(normalizeFieldValue(field(type), shown)).toMatchObject({ ok: true, value: stored });
  });

  it('is empty for unanswered and non-text values', () => {
    expect(editValue(field('text'), null)).toBe('');
    expect(editValue(field('boolean'), true)).toBe('');
  });
});

// Chrome evaluation 2026-11-13 (B29): the system note said „Eingabe: mouse, keyboard“.
describe('describeInputTypes', () => {
  it('names the ways of input in German, in their order', () => {
    expect(describeInputTypes(['mouse', 'keyboard'])).toBe('Maus, Tastatur');
    expect(describeInputTypes(['touch', 'pen'])).toBe('Finger, Stift');
  });
});
