// Findings of the review of the payroll table before it went to the test zone (2026-12-26), each as it
// was triggered. Fictitious data.
import { describe, expect, it } from 'vitest';
import type { FieldDefinition, FieldValue } from './model';
import { normalizeFieldValue } from './normalize';
import {
  calendarToTable,
  cellWay,
  columnInUse,
  draftCells,
  draftOf,
  lateValuesOnly,
  tapsOnly,
  unreadableEntry,
  usualRateOf,
  type DraftRow,
} from './payrollDraft';
import { payrollText } from './payrollGrid';
import { payrollHints } from './payrollHints';
import {
  columnsFromText,
  joinColumns,
  nextMonthPayroll,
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
const SALARY: PayrollColumn = { id: 'c1', kind: 'gehalt', number: '2000', label: 'Gehalt' };
const HOURS: PayrollColumn = { id: 'c2', kind: 'stunden', number: '1000', label: 'Stundenlohn' };
const LOST: PayrollColumn[] = [
  { id: 'urlaubslohn', kind: 'urlaubslohn', number: null, label: 'Urlaubslohn' },
  { id: 'krankheitslohn', kind: 'krankheitslohn', number: null, label: 'Krankheitslohn' },
];
const COLUMNS = [SALARY, HOURS, ...LOST];
const stored = (rows: unknown[], columns: unknown[] = COLUMNS): FieldValue => {
  const result = normalizeFieldValue(field, { columns, rows });
  if (!result.ok) throw new Error(result.issue);
  return result.value;
};
const nextMonth = (rows: unknown[]) => readPayroll(nextMonthPayroll(stored(rows)));
const MAX = { rowId: 'r1', name: 'Max', cells: { c2: '10' }, rates: { c2: '15' } };
const TOBIAS = { rowId: 'r1', name: 'Tobias', cells: { c1: '1500' } };

describe('last month’s amounts', () => {
  it('stand beside the rate, never beside the hours', () => {
    const [max] = nextMonth([MAX]).rows;
    const typed = (rate: string) =>
      payrollText(stored([{ ...max, cells: { c2: '10' }, rates: { c2: rate } }]));
    expect(typed('15')).toContain('10,00 Std.; ');
    expect(typed('15')).toContain('15,00 € je Std. (unverändert)');
    expect(typed('16')).toContain('10,00 Std.');
    expect(typed('16')).toContain('16,00 € je Std. (geändert, bisher 15,00 €)');
  });

  it('are named where the salary is gone, to the employer and the Kanzlei', () => {
    const [tobias] = nextMonth([TOBIAS]).rows;
    const added = stored([tobias, { rowId: 'r2', name: 'Paul', cells: { c1: '900' } }]);
    expect(payrollText(added)).toContain('1.500,00 € (unverändert)');
    expect(payrollText(added)).toContain('900,00 € (neu)');
    // Without a report of last month nothing is known to be new; a late amount is no new salary.
    expect(payrollText(stored([TOBIAS]))).not.toContain('neu');
    expect(payrollText(added, true)).not.toContain('neu');
    const value = stored([{ ...tobias, cells: { krank: '2' } }]);
    expect(payrollText(value)).toContain('– (entfallen, bisher 1.500,00 €)');
    const hints = payrollHints(field, value, '2026-12');
    expect(hints.map(({ id }) => id)).toEqual(['payrollSalary:lohntabelle']);
    expect(hints[0]?.detail[0]).toContain('Tobias');
    expect(hints[0]?.detail[0]).toContain('1.500,00 €');
  });
});

it('a column named like a member of every object is no column', () => {
  const value = {
    columns: [{ id: 'constructor', kind: 'betrag', number: null, label: 'x' }],
    rows: [{ rowId: 'r1', name: 'Max' }],
  };
  expect(payrollText(value)).toContain('Max');
  expect(readPayroll(value).columns).toEqual([]);
});

describe('late values', () => {
  const report = readPayroll(stored([MAX, { rowId: 'r2', name: 'Erika', rates: { c2: '20' } }]));
  const late = draftOf(supplementOf(report, { columns: [], rows: [] }));
  const names = (rows: readonly DraftRow[]) =>
    lateValuesOnly({ ...late, rows }, report).rows.map(({ name }) => name);

  it('keep a corrected rate and an added person, and nobody untouched', () => {
    const [max, erika] = late.rows as [DraftRow, DraftRow];
    expect(names(late.rows)).toEqual([]);
    expect(names([{ ...max, rates: { c2: '15' } }, erika])).toEqual([]);
    expect(names([{ ...max, rates: { c2: '16' } }, erika])).toEqual(['Max']);
    const paul = { ...erika, rowId: 'r3', name: 'Paul', rates: { c2: '14' } };
    expect(names([max, erika, paul])).toEqual(['Paul']);
    expect(names([max, { ...erika, cells: { c2: '3' } }])).toEqual(['Erika']);
  });

  it('show last month’s rate beside a corrected one', () => {
    const kept = lateValuesOnly(
      { ...late, rows: late.rows.map((row) => ({ ...row, rates: { c2: '16' } })) },
      report,
    );
    expect(kept.rows[0]?.before).toEqual({ c2: '15.00' });
  });

  it('keep two people of the same name apart', () => {
    const twins = readPayroll(stored([MAX, { ...MAX, rowId: 'r2', rates: { c2: '17' } }]));
    const fresh = supplementOf(twins, { columns: [], rows: [] });
    expect(fresh.rows.map(({ rates }) => rates.c2)).toEqual(['15.00', '17.00']);
    expect(supplementOf(twins, fresh)).toEqual(fresh);
  });
});

describe('wage types of the same name', () => {
  const PLAIN: PayrollColumn = { ...HOURS, id: 'c3', number: null };

  it('keep their rates in the late values', () => {
    const report = readPayroll(
      stored(
        [{ rowId: 'r1', name: 'Max', rates: { c2: '15', c3: '20' } }],
        [HOURS, PLAIN, ...LOST],
      ),
    );
    const late = supplementOf(report, { columns: [], rows: [] });
    const rateOf = (number: string | null) =>
      late.rows[0]?.rates[
        late.columns.find((c) => c.kind === 'stunden' && c.number === number)?.id ?? ''
      ];
    expect(rateOf('1000')).toBe('15.00');
    expect(rateOf(null)).toBe('20.00');
  });

  it('never get the same number twice from the link', () => {
    const own = [
      { ...SALARY, id: 'c1', number: null, label: 'Zulage' },
      { ...SALARY, id: 'c2', number: '5', label: 'Zulage' },
    ];
    const joined = joinColumns(own, [{ ...SALARY, id: 'c1', number: '5', label: 'Zulage' }]);
    expect(joined.map(({ number }) => number)).toEqual([null, '5']);
  });
});

describe('the calendar', () => {
  const [row] = draftOf(readPayroll(stored([MAX]))).rows as [DraftRow];
  const columns = draftOf({ columns: COLUMNS, rows: [] }).columns;
  const entry = (date: string, what: string, hours: string) => ({ date, what, hours });

  it('is not emptied while an entry cannot be read', () => {
    const days = [entry('2026-11-02', 'c2', '8'), entry('2026-11-03', 'c2', '7:30')];
    expect(unreadableEntry(columns, { ...row, days })?.at).toBe('r1/tag/2026-11-03/0');
    const good = { ...row, days: days.slice(0, 1) };
    expect(unreadableEntry(columns, good)).toBeUndefined();
    expect(calendarToTable(columns, good).cells.c2).toBe('8,00');
  });

  it('shows the list, not the taps, where a day has two entries', () => {
    const [tobias] = draftOf(readPayroll(stored([TOBIAS]))).rows as [DraftRow];
    const one = [entry('2026-11-02', 'halberUrlaub', '')];
    expect(tapsOnly(columns, { ...tobias, days: one })).toBe(true);
    const two = [...one, entry('2026-11-02', 'krank', '')];
    expect(tapsOnly(columns, { ...tobias, days: two })).toBe(false);
  });

  it('counts for the question before a column of absence goes', () => {
    const days = [entry('2026-11-02', 'krank', '8')];
    expect(columnInUse({ columns, rows: [{ ...row, days }] }, 'krankheitslohn')).toBe(true);
    expect(columnInUse({ columns, rows: [{ ...row, days }] }, 'urlaubslohn')).toBe(false);
  });
});

it('reads holiday money of an old list as an amount', () => {
  const kinds = (text: string) => columnsFromText(text)?.map(({ kind }) => kind);
  expect(kinds('1500 Urlaubsgeld')).toEqual(['betrag']);
  expect(kinds('1000 Stundenlohn\n1200 Urlaubslohn\n1500 Urlaubsgeld')).toEqual([
    'stunden',
    'betrag',
    'urlaubslohn',
    'krankheitslohn',
  ]);
});

// Tobias 2026-12-26: „den Stundenlohn von Lohnart 1000 oder einen eigenen zu erfassenden“.
describe('a rate of its own for sickness', () => {
  const sick = (own: object) =>
    stored([{ ...MAX, cells: { krankheitslohn: '4' }, rates: { c2: '15', ...own } }]);

  it('is shown beside the hours; who has none is paid the usual one', () => {
    expect(payrollText(sick({}))).not.toContain('Krankheitslohn: 15,00');
    expect(payrollText(sick({ krankheitslohn: '16,5' }))).toContain(
      'Krankheitslohn: 4,00 Std.; Krankheitslohn: 16,50 € je Std.',
    );
    const both = stored([
      { ...MAX, cells: { krankheitslohn: '4' }, rates: { c2: '15', krankheitslohn: '16,5' } },
      { ...MAX, rowId: 'r2', name: 'Erika', cells: { krankheitslohn: '4' } },
    ]);
    expect(payrollText(both)).toContain('Krankheitslohn: 15,00 € je Std. (wie Stundenlohn)');
  });

  it('stays for the next month and says when it changed', () => {
    const [max] = readPayroll(nextMonthPayroll(sick({ krankheitslohn: '16,5' }))).rows;
    expect(max).toMatchObject({ rates: { c2: '15.00', krankheitslohn: '16.50' }, cells: {} });
    const rates = { c2: '15', krankheitslohn: '17' };
    expect(payrollText(stored([{ ...max, rates }]))).toContain(
      '17,00 € je Std. (geändert, bisher 16,50 €)',
    );
  });

  it('is proposed in its box as the usual rate, never beside a salary', () => {
    const { columns, rows } = draftOf(
      readPayroll(stored([MAX, { ...TOBIAS, rowId: 'r2', rates: { c2: '15' } }])),
    );
    const box = draftCells(columns).find(
      ({ kind, id }) => kind === 'rate' && id === 'krankheitslohn',
    );
    if (!box || !rows[0] || !rows[1]) throw new Error('no box');
    expect(usualRateOf(columns, rows[0], box)).toEqual({ rate: '15,00', label: 'Stundenlohn' });
    expect(usualRateOf(columns, rows[1], box)).toBeUndefined();
  });

  it('lacking any rate, the hours lost are named', () => {
    const value = stored([{ ...MAX, cells: { krankheitslohn: '4' }, rates: {} }]);
    expect(payrollHints(field, value, '2026-11').map(({ id }) => id)).toContain(
      'payrollRate:lohntabelle',
    );
  });
});

// Tobias 2026-12-26: „Bei Gehaltsempfängern erfassen wir nur die Tage im Kalender ohne Lohnart“.
describe('a person with a salary', () => {
  const ways = (row: object) => {
    const { columns, rows } = draftOf(readPayroll(stored([row])));
    const [first] = rows;
    if (!first) throw new Error('no row');
    const lost = ['urlaub', 'urlaubslohn', 'krank', 'krankheitslohn'];
    return draftCells(columns)
      .filter(({ id }) => lost.includes(id))
      .map((cell) => cellWay(columns, first, cell));
  };

  it('enters absence in the calendar only, without a wage type', () => {
    expect(ways(TOBIAS)).toEqual(['calendar', 'none', 'none', 'calendar', 'none', 'none']);
    expect(ways(MAX)).toEqual(Array(6).fill('type'));
  });

  it('can still change what stands there', () => {
    const cells = { c1: '1500', krank: '2', krankheitslohn: '8' };
    expect(ways({ ...TOBIAS, cells })).toEqual([
      'calendar',
      'none',
      'none',
      'type',
      'type',
      'none',
    ]);
  });
});
