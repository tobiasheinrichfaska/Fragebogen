// The sums of a payroll table to compare with the payroll program (Tobias 2026-12-26). Fictitious data.
import { describe, expect, it } from 'vitest';
import { payrollSums, sumNotes } from './payrollSums';
import { readPayroll } from './payrollTable';

const COLUMNS = [
  { id: 'c1', kind: 'gehalt', number: '2000', label: 'Gehalt' },
  { id: 'c2', kind: 'stunden', number: '1000', label: 'Stundenlohn' },
  { id: 'c3', kind: 'zuschlag', number: '1100', label: 'Nachtzuschlag 25 %' },
  { id: 'c4', kind: 'betrag', number: null, label: 'Prämie' },
  { id: 'c5', kind: 'anzahl', number: null, label: 'Essen' },
  { id: 'urlaubslohn', kind: 'urlaubslohn', number: '1200', label: 'Urlaubslohn' },
  { id: 'krankheitslohn', kind: 'krankheitslohn', number: '1300', label: 'Krankheitslohn' },
];
const sums = (rows: object[], columns: object[] = COLUMNS) =>
  payrollSums(readPayroll({ columns, rows }));
const line = (rows: object[], key: string, columns?: object[]) => {
  const found = sums(rows, columns).lines.find((one) => one.key === key);
  return found && [found.quantity, found.amount];
};

describe('the sums of a payroll table', () => {
  const rows = [
    { rowId: 'r1', name: 'Tobias', cells: { c1: '1500.00', c4: '100.00', urlaub: '2.0' } },
    {
      rowId: 'r2',
      name: 'Max',
      rates: { c2: '15.00' },
      days: ['2026-11-03:c2:10.00', '2026-11-03:c3:2.00', '2026-11-04:krank:4.00'],
    },
  ];

  it('give every wage type, everybody and all together', () => {
    const { lines, gross, grossOf, open } = sums(rows);
    expect(lines.map(({ title, quantity, amount }) => [title, quantity, amount])).toEqual([
      ['Gehalt (2000)', '', '1.500,00 €'],
      ['Stundenlohn (1000)', '10,00 Std.', '150,00 €'],
      ['Nachtzuschlag 25 % (1100)', '2,00 Std.', '7,50 €'],
      ['Prämie', '', '100,00 €'],
      ['Urlaub', '2 Tage', ''],
      ['Krank', '1 Tag', ''],
      ['Krankheitslohn (1300)', '4,00 Std.', '60,00 €'],
    ]);
    expect([...grossOf]).toEqual([
      ['r1', '1.600,00 €'],
      ['r2', '217,50 €'],
    ]);
    expect(gross).toBe('1.817,50 €');
    expect(open).toEqual([]);
  });

  it('round each person to the cent and add exactly', () => {
    const third = (rowId: string) => ({ rowId, cells: { c2: '0.33' }, rates: { c2: '13.35' } });
    // 0.33 × 13.35 = 4.4055 → 4.41, twice 8.82.
    expect(line([third('r1'), third('r2')], 'c2')).toEqual(['0,66 Std.', '8,82 €']);
  });

  it.each([
    ['hours without a rate', { cells: { c2: '8.00' } }, 'Stundenlohn (1000) 8,00 Std.'],
    ['a count', { cells: { c5: '3.00' } }, 'Essen 3'],
    [
      'lost hours beside a salary, which goes on',
      { cells: { c1: '1500.00', krankheitslohn: '8.00' }, rates: { c2: '15.00' } },
      'Krankheitslohn (1300) 8,00 Std.',
    ],
  ])('name %s instead of guessing an amount', (_what, row, text) => {
    const result = sums([{ rowId: 'r1', ...row }]);
    expect(result.open).toEqual([text]);
    expect(sumNotes(result).join(' ')).toContain(`nicht enthalten: ${text}.`);
  });

  it('take a surcharge only from a share its name gives', () => {
    const amount = (label: string) =>
      line(
        [{ rowId: 'r1', cells: { c3: '2.00' }, rates: { c2: '10.00' } }],
        'c3',
        COLUMNS.map((column) => (column.id === 'c3' ? { ...column, label } : column)),
      )?.[1];
    expect(amount('Nachtzuschlag 25%')).toBe('5,00 €');
    expect(amount('Zuschlag 12,5 %')).toBe('2,50 €');
    expect(amount('Nachtzuschlag')).toBe('');
    expect(amount('Überstunden 125 %')).toBe('');
    expect(amount('Zuschlag 25 % oder 40 %')).toBe('');
  });

  // Tobias 2026-12-26: „den Stundenlohn von Lohnart 1000 oder einen eigenen zu erfassenden“.
  describe('of holidays and sickness', () => {
    const second = { ...COLUMNS[1], id: 'c6', number: '1050', label: 'Bereitschaft' };
    const sick = (rates: object, columns: object[] = [second, ...COLUMNS]) =>
      line([{ rowId: 'r1', rates, cells: { krankheitslohn: '8.00' } }], 'krankheitslohn', columns);

    it('rest on wage type 1000, also with a second rate', () => {
      expect(sick({ c2: '15.00', c6: '10.00' })).toEqual(['8,00 Std.', '120,00 €']);
    });
    it('rest on the first wage paid by the hour where none has that number', () => {
      const plain = COLUMNS.map((column) => ({ ...column, number: null }));
      expect(sick({ c2: '15.00', c6: '10.00' }, [...plain, second])?.[1]).toBe('120,00 €');
    });
    it('rest on the only rate the person has', () => {
      expect(sick({ c6: '10.00' })).toEqual(['8,00 Std.', '80,00 €']);
    });
    it('rest on a rate of their own', () => {
      expect(sick({ c2: '15.00', krankheitslohn: '16.50' })?.[1]).toBe('132,00 €');
    });
    it('are named without any rate', () => {
      expect(sick({})).toEqual(['8,00 Std.', '']);
    });
  });

  it('take no surcharge where a person has two rates', () => {
    const second = { ...COLUMNS[1], id: 'c6', label: 'Bereitschaft' };
    const row = { rowId: 'r1', rates: { c2: '15.00', c6: '10.00' }, cells: { c3: '8.00' } };
    expect(line([row], 'c3', [...COLUMNS, second])).toEqual(['8,00 Std.', '']);
  });

  it('read a file with anything in it', () => {
    expect(sums([{ rowId: 'r1', cells: { c1: 'viel', c4: '-3' } }]).lines).toEqual([]);
    expect(sums([]).gross).toBe('');
  });
});
