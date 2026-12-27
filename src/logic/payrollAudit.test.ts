// Findings of the quality audit of 2026-12-27 about the payroll table, each as it was triggered.
// Fictitious data.
import { describe, expect, it } from 'vitest';
import type { FieldDefinition, FieldValue } from './model';
import { normalizeFieldValue } from './normalize';
import {
  draftOf,
  lateValuesOnly,
  readable,
  typedChange,
  unreadableEntry,
  type PayrollDraft,
} from './payrollDraft';
import { absenceWithoutHours, payrollHints } from './payrollHints';
import {
  columnsFromText,
  columnsText,
  joinColumns,
  MAX_PAYROLL_COLUMNS,
  payrollExcess,
  readPayroll,
  supplementOf,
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
};
const late: FieldDefinition = { ...field, id: 'nachtraege', supplements: 'lohntabelle' };
const COLUMNS: PayrollColumn[] = [
  { id: 'c1', kind: 'gehalt', number: null, label: 'Gehalt' },
  { id: 'c2', kind: 'stunden', number: null, label: 'Stundenlohn' },
  { id: 'c3', kind: 'zuschlag', number: null, label: 'Nacht 25 %' },
  { id: 'c4', kind: 'betrag', number: null, label: 'Prämie' },
  { id: 'urlaubslohn', kind: 'urlaubslohn', number: null, label: 'Urlaubslohn' },
  { id: 'krankheitslohn', kind: 'krankheitslohn', number: null, label: 'Krankheitslohn' },
];
const stored = (rows: unknown[], columns: readonly unknown[] = COLUMNS): FieldValue => {
  const result = normalizeFieldValue(field, { columns, rows });
  if (!result.ok) throw new Error(result.issue);
  return result.value;
};
const hintsOf = (rows: unknown[], of = field) =>
  payrollHints(of, stored(rows), '2026-11').map(({ id }) => id.split(':')[0]);

describe('a person with days of absence only', () => {
  const max = { rowId: 'r1', name: 'Max' };

  it('is named: neither salary nor rate', () => {
    expect(hintsOf([{ ...max, cells: { urlaub: '20' } }])).toEqual(['payrollNoPay']);
    expect(hintsOf([{ ...max, days: ['2026-11-03:urlaub'] }])).toEqual(['payrollNoPay']);
    expect(hintsOf([{ ...max, cells: { urlaub: '20', c1: '0' } }])).toEqual(['payrollNoPay']);
  });

  it('is not named where something says how they are paid, nor twice, nor for late values', () => {
    expect(hintsOf([{ ...max, cells: { urlaub: '2', c1: '1500' } }])).toEqual([]);
    expect(hintsOf([{ ...max, cells: { urlaub: '2', c4: '100' } }])).toEqual([]);
    expect(hintsOf([{ ...max, cells: { urlaub: '2' }, rates: { c2: '15' } }])).toEqual([
      'payrollLostHours',
    ]);
    expect(hintsOf([{ ...max, cells: { urlaub: '2' }, before: { c1: '1500' } }])).toEqual([
      'payrollSalary',
    ]);
    expect(hintsOf([{ ...max, cells: { urlaub: '2' } }], late)).toEqual([]);
    expect(hintsOf([{ ...max, cells: { urlaub: '0', krank: '0' } }])).toEqual([]);
  });
});

it('days of sickness typed as a sum are named: nobody knows when it began', () => {
  const max = { rowId: 'r1', name: 'Max', cells: { c1: '1500', krank: '3' } };
  expect(hintsOf([max])).toEqual(['payrollSickDate']);
  const dated = { ...max, cells: { c1: '1500' }, days: ['2026-11-03:krank'] };
  expect(hintsOf([dated])).toEqual([]);
});

describe('more hours with a surcharge than hours worked', () => {
  const max = { rowId: 'r1', name: 'Max', rates: { c2: '15' } };

  it('are named', () => {
    expect(hintsOf([{ ...max, cells: { c2: '80', c3: '700' } }])).toEqual(['payrollSurcharge']);
    expect(hintsOf([{ ...max, cells: { c2: '80', c3: '80' } }])).toEqual([]);
  });

  it('say nothing without hours, beside a salary or as a late value', () => {
    expect(hintsOf([{ ...max, cells: { c3: '7' } }])).toEqual([]);
    expect(hintsOf([{ rowId: 'r1', name: 'Max', cells: { c1: '1500', c3: '7' } }])).toEqual([]);
    expect(hintsOf([{ ...max, cells: { c2: '2', c3: '7' } }], late)).toEqual([]);
  });
});

it('the same person is found with and without a personnel number', () => {
  const max = { name: 'Max Muster', cells: { c1: '1500' } };
  const twice = [
    { ...max, rowId: 'r1', number: '33' },
    { ...max, rowId: 'r2', name: 'max muster' },
  ];
  expect(hintsOf(twice)).toEqual(['payrollTwice']);
  // Two numbers are two people.
  expect(hintsOf([twice[0], { ...max, rowId: 'r2', number: '34' }])).toEqual([]);
});

describe('a pasted number with invisible characters', () => {
  const pasted = ['\u202d15\u202c', '\u200e15,00', '15,00\u200b'];

  it.each(pasted)('is read like in every other field: %j', (text) => {
    const row = {
      rowId: 'r1',
      name: 'Max',
      cells: { c2: text },
      rates: { c2: text },
      days: [`2026-11-03:krank:${text}`],
    };
    const [max] = readPayroll(stored([row])).rows;
    expect(max?.cells.c2).toBe('15.00');
    expect(max?.rates.c2).toBe('15.00');
    expect(max?.days[0]?.hours).toBe('15.00');
  });

  it.each(pasted)('counts in the sums while typing: %j', (text) => {
    const draft = draftOf({ columns: COLUMNS, rows: [] });
    const [blank] = draft.rows;
    if (!blank) throw new Error('no row');
    const row = {
      ...blank,
      before: { c2: '15.00' },
      days: [{ date: '2026-11-03', what: 'krank', hours: text }],
    };
    expect(readable(row).days[0]?.hours).toBe('15.00');
    expect(unreadableEntry(draft.columns, row)).toBeUndefined();
    expect(typedChange(row, 'c2', text, { compared: true, late: false })?.changed).toBe(false);
  });
});

it('sick days without hours beside others with hours are named before the calendar is emptied', () => {
  const [row] = readPayroll(
    stored([
      {
        rowId: 'r1',
        name: 'Max',
        rates: { c2: '15' },
        days: ['2026-11-03:krank:8', '2026-11-04:krank'],
      },
    ]),
  ).rows;
  if (!row) throw new Error('no row');
  expect(absenceWithoutHours({ columns: COLUMNS, rows: [] }, row)).toEqual(['Krankheit 1 Tag']);
});

describe('late values', () => {
  it('take no rate for sickness that is new this month', () => {
    const december = readPayroll(
      stored([
        {
          rowId: 'r1',
          name: 'Max',
          rates: { c2: '16', krankheitslohn: '16,50' },
          before: { c2: '15' },
        },
        { rowId: 'r2', name: 'Neu', rates: { c2: '14', krankheitslohn: '14,50' } },
      ]),
    );
    const [max, added] = supplementOf(december, { columns: [], rows: [] }).rows;
    expect(Object.values(max?.rates ?? {})).toEqual(['15.00']);
    // Without a report of last month nobody knows what it was: this month's stand as the proposal.
    expect(Object.values(added?.rates ?? {})).toEqual(['14.00', '14.50']);
  });

  it('keep nobody because a wage type was renamed', () => {
    const report = readPayroll(stored([{ rowId: 'r1', name: 'Max', rates: { c2: '15' } }]));
    const began = draftOf(supplementOf(report, { columns: [], rows: [] }));
    const renamed: PayrollDraft = {
      ...began,
      columns: began.columns.map((column) =>
        column.kind === 'stunden' ? { ...column, label: 'Stundenlohn alt', number: '7' } : column,
      ),
    };
    expect(lateValuesOnly(renamed, began.rows).rows).toEqual([]);
  });
});

describe('the columns of two tables together', () => {
  const amounts = (count: number): PayrollColumn[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `c${i + 1}`,
      kind: 'betrag',
      number: String(3000 + i),
      label: `Zulage ${i + 1}`,
    }));
  const hours = columnsFromText('1000 Stundenlohn; Stunden') ?? [];

  it.each([17, 18, 19, 20])('are never more than a table takes: %i', (count) => {
    const { columns, left } = joinColumns(amounts(count), hours);
    expect(columns.length).toBeLessThanOrEqual(MAX_PAYROLL_COLUMNS);
    expect(left.map(({ label }) => label)).toEqual(count === 17 ? [] : ['Stundenlohn']);
  });
});

it('a wage type with emojis comes back from the link', () => {
  const column: PayrollColumn = { id: 'c1', kind: 'betrag', number: null, label: '🎁'.repeat(40) };
  expect(columnsFromText(columnsText([column]))).toEqual([column]);
});

it('a row id of a file is measured like every other text', () => {
  const value = { columns: [], rows: [{ rowId: 'r1'.repeat(200), name: 'Max' }] };
  expect(payrollExcess(value)).toContain('200 Zeichen');
});
