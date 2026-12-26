// A payroll table to read, on screen, in the PDF and as text: only columns somebody has a value in. A
// salary or rate stays in the payroll program from month to month, so each says whether it is as last
// month, changed or new (Tobias 2026-12-26); the calendars stand below as text.
import { money } from './germanNumbers';
import type { FieldValue } from './model';
import {
  ABSENCE_LABELS,
  cellOf,
  cellText,
  columnTitle,
  describeDays,
  isLostKind,
  personName,
  readPayroll,
  staysInCells,
  unitOf,
  usualRate,
  withUnit,
  type AbsenceId,
  type PayrollColumn,
  type PayrollKind,
  type PayrollRow,
  type PayrollTable,
} from './payrollTable';

export interface PayrollGridColumn {
  key: string;
  /** Label, number and unit, each a line of the head. */
  label: string;
  number: string | null;
  unit: string;
}

/** How a salary or rate stands to last month's report. */
export interface AmountChange {
  text: string;
  /** False for "unverändert": nothing to enter in the payroll program. */
  changed: boolean;
}

export interface PayrollGridCell {
  /** '' while empty. */
  text: string;
  change?: AmountChange;
}

export interface PayrollGridRow {
  rowId: string;
  number: string;
  name: string;
  cells: PayrollGridCell[];
  leaves: boolean;
  /** The calendar as text; '' without entries. */
  days: string;
}

export interface PayrollGrid {
  columns: PayrollGridColumn[];
  rows: PayrollGridRow[];
  /** Whether there is a report of last month to compare with. */
  compared: boolean;
}

/** Whether the table goes on from last month's report: only then is an amount without a former one new. */
export const isCompared = (rows: readonly Pick<PayrollRow, 'before'>[]): boolean =>
  rows.some(({ before }) => Object.keys(before).length > 0);

/**
 * A salary or rate beside last month's. `late`: the table of late values, where an amount without a
 * former one is no new salary but a further payment.
 */
export function amountChange(
  before: string | undefined,
  now: string | undefined,
  { compared, late }: { compared: boolean; late: boolean },
): AmountChange | undefined {
  if (before === undefined) {
    return compared && !late && now !== undefined ? { text: 'neu', changed: true } : undefined;
  }
  if (now === undefined) return { text: `entfallen, bisher ${money(before)}`, changed: true };
  return now === before
    ? { text: 'unverändert', changed: false }
    : { text: `geändert, bisher ${money(before)}`, changed: true };
}

type Shown = PayrollGridColumn & { cell: (row: PayrollRow) => PayrollGridCell };

export function payrollGrid({ columns, rows }: PayrollTable, late = false): PayrollGrid {
  const compared = isCompared(rows);
  const standing = (row: PayrollRow, id: string, now: string | undefined, text: string) => {
    const change = amountChange(row.before[id], now, { compared, late });
    return { text: text === '' && change ? '–' : text, ...(change && { change }) };
  };
  const absence = (id: AbsenceId): Shown => ({
    key: id,
    label: ABSENCE_LABELS[id],
    number: null,
    unit: 'Tage',
    cell: (row) => {
      const { value } = cellOf(row, id);
      return { text: value === null ? '' : cellText(id, value) };
    },
  });
  const wage = (column: PayrollColumn): Shown[] => {
    const { id, label, number } = column;
    const amount: Shown = {
      key: id,
      label,
      number,
      unit: unitOf(column),
      cell: (row) => {
        const { value } = cellOf(row, column);
        const text = value === null ? '' : cellText(column, value);
        // Of hours it is the rate that stays from month to month.
        return staysInCells(column) ? standing(row, id, value ?? undefined, text) : { text };
      },
    };
    if (column.kind !== 'stunden') return [amount];
    const rate: Shown = {
      key: `${id}-satz`,
      label,
      number,
      unit: 'je Std.',
      cell: (row) => {
        const value = row.rates[id];
        return standing(row, id, value, value === undefined ? '' : money(value));
      },
    };
    return [amount, rate];
  };
  /** The hours lost, and their rate as soon as somebody has one of their own. */
  const lost = (kind: PayrollKind) =>
    columns
      .filter((column) => column.kind === kind)
      .flatMap((column): Shown[] => {
        const { id, label, number } = column;
        if (!rows.some(({ rates, before }) => (rates[id] ?? before[id]) !== undefined)) {
          return wage(column);
        }
        const cell = (row: PayrollRow): PayrollGridCell => {
          const own = row.rates[id];
          const usual = cellOf(row, column).value === null ? undefined : usualRate(columns, row);
          if (own !== undefined || !usual) {
            return standing(row, id, own, own === undefined ? '' : money(own));
          }
          const former = row.before[id];
          const text = `wie ${usual.label}${former === undefined ? '' : `, bisher ${money(former)}`}`;
          return { text: money(usual.rate), change: { text, changed: former !== undefined } };
        };
        return [...wage(column), { key: `${id}-satz`, label, number, unit: 'je Std.', cell }];
      });
  const shown = [
    ...columns.filter(({ kind }) => !isLostKind(kind)).flatMap(wage),
    absence('urlaub'),
    ...lost('urlaubslohn'),
    absence('krank'),
    ...lost('krankheitslohn'),
  ].filter(({ cell }) => rows.some((row) => cell(row).text !== ''));
  return {
    compared,
    columns: shown.map(({ key, label, number, unit }) => ({ key, label, number, unit })),
    rows: rows.map((row, i) => ({
      rowId: row.rowId,
      number: row.number ?? '',
      name: row.name ?? (row.number === null ? personName(row, i) : ''),
      cells: shown.map(({ cell }) => cell(row)),
      leaves: row.leaves,
      days: describeDays(columns, row.days),
    })),
  };
}

/** The table as plain text, one line per person; '' without people. */
export function payrollText(value: FieldValue, late = false): string {
  const { columns, rows } = payrollGrid(readPayroll(value), late);
  return rows
    .map((row, i) => {
      const values = columns.flatMap(({ label, number, unit }, c) => {
        const { text = '', change } = row.cells[c] ?? {};
        if (text === '') return [];
        const shown = withUnit(text, unit);
        return [`${columnTitle({ label, number })}: ${shown}${change ? ` (${change.text})` : ''}`];
      });
      const parts = [
        ...(values.length === 0 ? ['keine Werte'] : values),
        ...(row.days === '' ? [] : [`Kalender: ${row.days}`]),
        ...(row.leaves ? ['scheidet aus'] : []),
      ];
      const person = [row.number, row.name].filter((part) => part !== '').join(' ');
      return `${i + 1}. ${person}: ${parts.join('; ')}`;
    })
    .join('\n');
}
