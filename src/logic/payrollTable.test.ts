// The payroll table of the monthly report: typed input, sums of the calendar, the wage types of the
// bookmark link, the way from month to month, the late values and what looks wrong. Fictitious data.
import { describe, expect, it } from 'vitest';
import type { FieldDefinition, FieldValue } from './model';
import { missingCells, normalizeFieldValue, normalizePayrollTable } from './normalize';
import { payrollGrid, payrollText } from './payrollGrid';
import { payrollHints, payrollMonth } from './payrollHints';
import { PAYROLL_KEYS } from './payrollInput';
import {
  cellOf,
  columnsFromText,
  columnsText,
  completeColumns,
  DEFAULT_COLUMNS,
  isUnanswered,
  joinColumns,
  nextMonthPayroll,
  payrollExcess,
  readPayroll,
  storedPayroll,
  supplementOf,
  withoutCalendar,
  type PayrollColumn,
} from './payrollTable';

const field: FieldDefinition = {
  id: 'lohntabelle',
  role: 'arbeitgeber',
  type: 'payrollTable',
  label: 'Lohntabelle',
  required: true,
  purpose: 'Test',
  monthFrom: 'monat',
  maxRows: 100,
};
const COLUMNS: PayrollColumn[] = [
  { id: 'c1', kind: 'gehalt', number: '2000', label: 'Gehalt' },
  { id: 'c2', kind: 'stunden', number: '1000', label: 'Stundenlohn' },
  { id: 'c3', kind: 'zuschlag', number: '1100', label: 'Nachtzuschlag' },
  { id: 'c4', kind: 'betrag', number: null, label: 'Prämie' },
  { id: 'urlaubslohn', kind: 'urlaubslohn', number: '1200', label: 'Urlaubslohn' },
  { id: 'krankheitslohn', kind: 'krankheitslohn', number: '1300', label: 'Krankheitslohn' },
];
const TOBIAS = { rowId: 'r1', number: '34', name: 'Tobias', cells: { c1: '1.500' } };
const MAX = { rowId: 'r2', number: '33', name: 'Max', cells: { c2: '10' }, rates: { c2: '15' } };

function stored(rows: unknown[], columns: unknown[] = COLUMNS): FieldValue {
  const result = normalizeFieldValue(field, { columns, rows });
  if (!result.ok) throw new Error(result.issue);
  return result.value;
}
const table = (rows: unknown[], columns?: unknown[]) => readPayroll(stored(rows, columns));
const refusal = (rows: unknown[], columns: unknown[] = COLUMNS) => {
  const result = normalizePayrollTable(field, { columns, rows });
  return result.ok ? undefined : { issue: result.issue, at: result.at };
};
const hintIds = (rows: unknown[], month = '2026-11') =>
  payrollHints(field, stored(rows), month).map(({ id }) => id.split(':')[0]);

describe('typed input', () => {
  it('stores the example of the plan', () => {
    expect(payrollText(stored([TOBIAS, MAX]))).toBe(
      '1. 34 Tobias: Gehalt (2000): 1.500,00 €\n' +
        '2. 33 Max: Stundenlohn (1000): 10,00 Std.; Stundenlohn (1000): 15,00 € je Std.',
    );
  });

  it('maps its own output to itself', () => {
    const value = stored([
      TOBIAS,
      {
        ...MAX,
        days: ['2026-11-04:krank', '2026-11-03:c2:4', '2026-11-03:c2:3,5', '2026-11-04:krank'],
        cells: { c4: '25,5', urlaub: '1,5' },
      },
    ]);
    const again = normalizeFieldValue(field, value);
    expect(again).toMatchObject({ ok: true, value });
    expect(JSON.stringify(again.ok && again.value)).toBe(JSON.stringify(value));
  });

  it('drops empty rows and keeps the columns alone, which are no answer', () => {
    const value = stored([{ rowId: 'r1', name: '  ', cells: { c1: ' ' } }]);
    expect(readPayroll(value).rows).toHaveLength(0);
    expect(readPayroll(value).columns).toHaveLength(COLUMNS.length);
    expect(isUnanswered(value)).toBe(true);
    expect(isUnanswered(stored([TOBIAS]))).toBe(false);
    expect(stored([], [])).toBeNull();
  });

  it('adds the columns for holiday and sick pay to hours', () => {
    expect(completeColumns([DEFAULT_COLUMNS[1] as PayrollColumn])).toHaveLength(3);
    expect(completeColumns([DEFAULT_COLUMNS[0] as PayrollColumn])).toHaveLength(1);
  });

  it.each([
    [
      'an amount',
      [{ ...TOBIAS, cells: { c1: 'viel' } }],
      'money.format',
      PAYROLL_KEYS.cell('r1', 'c1'),
    ],
    ['hours', [{ ...MAX, cells: { c2: '745' } }], 'number.aboveMax', PAYROLL_KEYS.cell('r2', 'c2')],
    ['half days', [{ ...MAX, cells: { krank: '1,3' } }], 'number.step', 'r2/wert/krank'],
    [
      'a rate',
      [{ ...MAX, rates: { c2: '1,234' } }],
      'money.decimals',
      PAYROLL_KEYS.rate('r2', 'c2'),
    ],
    ['a rate of a salary', [{ ...MAX, rates: { c1: '5' } }], 'rows.unknownColumn', undefined],
    [
      'the second entry of a day',
      [{ ...MAX, days: ['2026-11-03:c2:4', '2026-11-03:krank:25'] }],
      'number.aboveMax',
      PAYROLL_KEYS.entry('r2', '2026-11-03', 1),
    ],
    [
      'an entry of hours without hours',
      [{ ...MAX, days: ['2026-11-03:c2:'] }],
      'payroll.entryHours',
      PAYROLL_KEYS.entry('r2', '2026-11-03', 0),
    ],
    [
      'a day that does not exist',
      [{ ...MAX, days: ['2026-11-31:krank'] }],
      'calendar.format',
      undefined,
    ],
    [
      'an entry of an amount',
      [{ ...MAX, days: ['2026-11-03:c4:4'] }],
      'calendar.format',
      undefined,
    ],
    ['the same row twice', [MAX, MAX], 'rows.rowId', undefined],
    ['an unknown key', [{ ...MAX, extra: 1 }], 'value.type', undefined],
  ])('refuses %s', (_what, rows, issue, at) => {
    expect(refusal(rows)).toEqual({ issue, at });
  });

  it('refuses a wage type without a name or with letters in its number', () => {
    const column = { id: 'c1', kind: 'betrag', number: null, label: ' ' };
    expect(refusal([], [column])).toEqual({ issue: 'payroll.wageLabel', at: 'spalte/c1/label' });
    expect(refusal([], [{ ...column, label: 'Prämie', number: '10a' }])).toEqual({
      issue: 'ziffern.format',
      at: 'spalte/c1/number',
    });
    const many = Array.from({ length: 21 }, (_, i) => ({ ...column, id: `c${i + 1}`, label: 'x' }));
    expect(refusal([], many)?.issue).toBe('payroll.tooManyColumns');
  });

  it('misses the name of a person', () => {
    expect(missingCells(field, stored([{ rowId: 'r1', number: '34' }, MAX]))).toEqual([
      { rowId: 'r1', column: 'name' },
    ]);
  });
});

describe('sums of the calendar', () => {
  const { columns, rows } = table([
    {
      ...MAX,
      cells: { c2: '99', c4: '5', urlaub: '9' },
      days: [
        '2026-11-03:c2:4',
        '2026-11-03:krank:4',
        '2026-11-04:c2:0,1',
        '2026-11-04:c2:0,2',
        '2026-11-05:halberUrlaub:4',
        '2026-11-05:urlaub',
        '2026-11-06:halberUrlaub',
        '2026-11-07:krank',
      ],
    },
  ]);
  const max = rows[0];
  if (!max) throw new Error('no row');
  const column = (id: string) => columns.find((one) => one.id === id) as PayrollColumn;

  it('adds the entries exactly and never keeps a typed value beside them', () => {
    expect(cellOf(max, column('c2'))).toEqual({ value: '4.30', linked: true });
    expect(cellOf(max, column('krankheitslohn'))).toEqual({ value: '4.00', linked: true });
    expect(cellOf(max, 'krank')).toEqual({ value: '2.0', linked: true });
    // One day never counts more than one.
    expect(cellOf(max, 'urlaub')).toEqual({ value: '1.5', linked: true });
    expect(cellOf(max, column('c4'))).toEqual({ value: '5.00', linked: false });
    expect(max.cells).toEqual({ c4: '5.00' });
  });

  it('keeps the sums when the calendar is given up', () => {
    const typed = withoutCalendar(columns, max);
    expect(typed.days).toEqual([]);
    expect(typed.cells).toEqual({
      c2: '4.30',
      c4: '5.00',
      urlaubslohn: '4.00',
      krankheitslohn: '4.00',
      urlaub: '1.5',
      krank: '2.0',
    });
    // Stored again it is accepted as it is.
    expect(normalizeFieldValue(field, storedPayroll({ columns, rows: [typed] })).ok).toBe(true);
  });

  it('reads as text, equal days in a row together', () => {
    const value = stored([
      { ...MAX, cells: {}, days: ['2026-11-03:krank', '2026-11-04:krank', '2026-11-05:c2:4'] },
    ]);
    expect(payrollGrid(readPayroll(value)).rows[0]?.days).toBe(
      '03.–04.11.: krank; 05.11.: Stundenlohn 4,00 Std.',
    );
  });
});

describe('wage types in the bookmark link', () => {
  it('reads back what it wrote', () => {
    const odd: PayrollColumn[] = [
      { id: 'c1', kind: 'zuschlag', number: null, label: '2 Schichten; Betrag' },
      ...COLUMNS.slice(1, 3).map((column, i) => ({ ...column, id: `c${i + 2}` })),
      ...COLUMNS.slice(4),
    ];
    for (const columns of [COLUMNS, odd, [...DEFAULT_COLUMNS]]) {
      expect(columnsFromText(columnsText(columns))).toEqual(columns);
    }
  });

  it('reads a list without kinds, as the first draft had it', () => {
    const columns = columnsFromText('1000 Stundenlohn\n\n2000 Gehalt\n1100 Nachtzuschlag\nPrämie');
    expect(columns?.map(({ number, kind }) => [number, kind])).toEqual([
      ['1000', 'stunden'],
      ['2000', 'gehalt'],
      ['1100', 'zuschlag'],
      [null, 'betrag'],
      [null, 'urlaubslohn'],
      [null, 'krankheitslohn'],
    ]);
  });

  it('refuses text that is no list of wage types', () => {
    expect(columnsFromText('')).toBeUndefined();
    expect(columnsFromText('x'.repeat(61))).toBeUndefined();
    expect(columnsFromText('a; Krankheitslohn\nb; Krankheitslohn')).toBeUndefined();
    expect(columnsFromText(Array.from({ length: 21 }, () => 'a; Tage').join('\n'))).toBeUndefined();
  });

  it('adds what is missing and a number not known yet, and changes nothing else', () => {
    const own: PayrollColumn[] = [
      { id: 'c5', kind: 'gehalt', number: null, label: 'gehalt' },
      { id: 'c7', kind: 'betrag', number: '3000', label: 'Prämie' },
    ];
    expect(
      joinColumns(own, COLUMNS).columns.map(({ id, number, label }) => [id, number, label]),
    ).toEqual([
      ['c5', '2000', 'gehalt'],
      ['c7', '3000', 'Prämie'],
      ['c8', '1000', 'Stundenlohn'],
      ['c9', '1100', 'Nachtzuschlag'],
      ['urlaubslohn', '1200', 'Urlaubslohn'],
      ['krankheitslohn', '1300', 'Krankheitslohn'],
    ]);
    expect(joinColumns(COLUMNS, COLUMNS).columns).toEqual(COLUMNS);
  });
});

describe('from month to month', () => {
  const next = readPayroll(
    nextMonthPayroll(
      stored([
        { ...TOBIAS, cells: { c1: '1500', c4: '100', urlaub: '2' } },
        { ...MAX, days: ['2026-11-03:krank:8'] },
        { rowId: 'r3', name: 'Erika', leaves: true, cells: { c1: '900' } },
      ]),
    ),
  );

  it('keeps people, salaries and rates, and empties the rest', () => {
    expect(next.columns).toEqual(COLUMNS);
    expect(next.rows).toEqual([
      expect.objectContaining({
        name: 'Tobias',
        cells: { c1: '1500.00' },
        before: { c1: '1500.00' },
      }),
      expect.objectContaining({ name: 'Max', cells: {}, rates: { c2: '15.00' }, days: [] }),
    ]);
  });

  it('shows the former amount beside a changed one only', () => {
    const [tobias, max] = next.rows;
    const changed = stored([{ ...tobias, cells: { c1: '1600' } }, max]);
    expect(payrollText(changed)).toContain(
      'Gehalt (2000): 1.600,00 € (geändert, bisher 1.500,00 €)',
    );
    expect(payrollText(storedPayroll(next))).not.toContain('bisher');
  });

  it('gives the late values the people and columns, the rates as they were last month', () => {
    const report = table([
      TOBIAS,
      { ...MAX, rates: { c2: '16' }, before: { c2: '15' } },
      { rowId: 'r3', name: 'Neu' },
    ]);
    const own = table(
      [{ rowId: 'r1', name: 'max', cells: { c1: '3' } }],
      [{ id: 'c1', kind: 'stunden', number: '1000', label: 'Stunden' }],
    );
    const late = supplementOf(report, own);
    expect(late.columns.map(({ number }) => number)).toEqual([
      '1000',
      '2000',
      '1100',
      null,
      '1200',
      '1300',
    ]);
    // "max" of the late values has no number: found by the name; nobody comes twice.
    expect(late.rows.map(({ rowId, name }) => [rowId, name])).toEqual([
      ['r1', 'max'],
      ['r2', 'Tobias'],
      ['r3', 'Neu'],
    ]);
    const fresh = supplementOf(report, { columns: [], rows: [] });
    expect(fresh.rows[1]).toMatchObject({ name: 'Max', cells: {}, rates: { c2: '15.00' } });
    expect(supplementOf(report, late)).toEqual(late);
  });
});

describe('what looks wrong', () => {
  it('says nothing about an ordinary month', () => {
    expect(hintIds([TOBIAS, MAX])).toEqual([]);
  });

  it.each([
    ['hours without a rate', [{ ...MAX, rates: {} }], 'payrollRate'],
    ['a person without a value', [{ ...MAX, cells: {} }], 'payrollEmpty'],
    [
      'sickness without the hours lost',
      [{ ...MAX, cells: { c2: '10', krank: '2' } }],
      'payrollLostHours',
    ],
    [
      'a sick day without hours beside one with them',
      [{ ...MAX, days: ['2026-11-03:krank:8', '2026-11-04:krank'] }],
      'payrollLostHours',
    ],
    [
      'lost hours beside a salary',
      [{ ...TOBIAS, cells: { c1: '1500', krankheitslohn: '8' } }],
      'payrollLostSalary',
    ],
    [
      'more than 24 hours a day',
      [{ ...MAX, days: ['2026-11-03:c2:20', '2026-11-03:krank:5'] }],
      'payrollDay',
    ],
    [
      'holiday and sickness on one day',
      [{ ...TOBIAS, days: ['2026-11-03:urlaub', '2026-11-03:krank'] }],
      'payrollBoth',
    ],
    ['days of another month', [{ ...TOBIAS, days: ['2026-10-30:krank'] }], 'payrollOutside'],
    ['a person twice', [TOBIAS, { ...TOBIAS, rowId: 'r9', cells: { c4: '5' } }], 'payrollTwice'],
  ])('names %s', (_what, rows, id) => {
    // Sickness typed as a sum has a hint of its own (payrollAudit.test.ts).
    expect(hintIds(rows).filter((hint) => hint !== 'payrollSickDate')).toEqual([id]);
  });

  it('counts a surcharge within the hours worked', () => {
    expect(hintIds([{ ...MAX, days: ['2026-11-03:c2:20', '2026-11-03:c3:8'] }])).toEqual([]);
  });

  it('knows the month of the late values', () => {
    const valueOf = () => '2027-01';
    expect(payrollMonth(field, valueOf)).toBe('2027-01');
    expect(payrollMonth({ ...field, supplements: 'x' }, valueOf)).toBe('2026-12');
    expect(payrollMonth(field, () => null)).toBeUndefined();
  });
});

describe('a table of a file', () => {
  it('reads anything without failing', () => {
    const odd = [
      'x',
      [],
      { rows: 'x', columns: null },
      { rows: [null, { rowId: 1 }, { rowId: 'r1', cells: [], days: ['x', null] }], columns: [{}] },
    ];
    for (const value of odd) expect(typeof payrollText(value as FieldValue)).toBe('string');
    expect(readPayroll(odd[3]).rows).toHaveLength(1);
  });

  it('is refused with too much in it', () => {
    const column = { id: 'c1', kind: 'betrag', number: null, label: 'x' };
    expect(payrollExcess(stored([TOBIAS, MAX]))).toBeUndefined();
    expect(payrollExcess({ columns: Array.from({ length: 21 }, () => column), rows: [] })).toMatch(
      '20 Lohnarten',
    );
    const days = Array.from({ length: 201 }, () => '2026-11-03:krank');
    expect(payrollExcess({ columns: [], rows: [{ rowId: 'r1', days }] })).toMatch('200');
    expect(payrollExcess({ columns: [], rows: [{ rowId: 'r1', name: 'x'.repeat(201) }] })).toMatch(
      'Text',
    );
  });
});
