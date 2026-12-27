// A payroll table while somebody types in it: every cell as typed text, in German. Pure steps the
// screen calls; what is typed is checked only when the table is taken over (payrollInput.ts), so
// nothing changes under the person's fingers.
import { weekday } from './calendar';
import { formatGermanDate, MONTH_NAMES } from './dates';
import { germanNumber, money } from './germanNumbers';
import type { IssueBounds, IssueCode } from './issues';
import type { IsoDate } from './model';
import { nextRowId, normalizeTyped } from './normalize';
import { amountChange, type AmountChange } from './payrollGrid';
import { PAYROLL_KEYS } from './payrollInput';
import {
  ABSENCE_IDS,
  ABSENCE_LABELS,
  calendarSum,
  cellField,
  cellText,
  columnTitle,
  completeColumns,
  DAY_MARKS,
  DEFAULT_COLUMNS,
  ENTRY_HOURS_FIELD,
  isDayMark,
  isLostKind,
  isSalaried,
  isWorked,
  nextColumnId,
  RATE_FIELD,
  unitOf,
  usualRate,
  withoutCalendar,
  withUnit,
  type AbsenceId,
  type PayrollColumn,
  type PayrollKind,
  type PayrollRow,
  type PayrollTable,
} from './payrollTable';

/** An entry of a day; `hours` as typed, empty while there are none. */
export interface DraftEntry {
  date: IsoDate;
  what: string;
  hours: string;
}

/** A row whose texts are as typed; the cells of columns nobody typed in are absent. */
export interface DraftRow extends Omit<PayrollRow, 'number' | 'name' | 'days'> {
  number: string;
  name: string;
  days: readonly DraftEntry[];
}

/** A column whose number is as typed. */
export interface DraftColumn extends Omit<PayrollColumn, 'number'> {
  number: string;
}

export interface PayrollDraft {
  columns: readonly DraftColumn[];
  rows: readonly DraftRow[];
}

const typedNumber = (value: string) => germanNumber(value);
const typedMoney = (value: string) => money(value).replace(' €', '');

export const draftColumn = (column: PayrollColumn): DraftColumn => ({
  ...column,
  number: column.number ?? '',
});
/** The column as far as it is known: for its heading and the sums. */
export const columnOf = (column: DraftColumn): PayrollColumn => ({
  ...column,
  number: column.number.trim() === '' ? null : column.number.trim(),
});

function draftRow(columns: readonly PayrollColumn[], row: PayrollRow): DraftRow {
  const targets = new Map<string, PayrollColumn | AbsenceId>(columns.map((c) => [c.id, c]));
  for (const id of ABSENCE_IDS) targets.set(id, id);
  const cells = Object.entries(row.cells).map(([id, value]) => {
    const target = targets.get(id) ?? 'urlaub';
    if (cellField(target).type === 'money') return [id, typedMoney(value)];
    return [id, typeof target === 'string' ? cellText(target, value) : typedNumber(value)];
  });
  return {
    ...row,
    number: row.number ?? '',
    name: row.name ?? '',
    cells: Object.fromEntries(cells) as Record<string, string>,
    rates: Object.fromEntries(
      Object.entries(row.rates).map(([id, rate]) => [id, typedMoney(rate)]),
    ),
    days: row.days.map(({ date, what, hours }) => ({
      date,
      what,
      hours: hours === null ? '' : typedNumber(hours),
    })),
  };
}

const blankRow = (rows: readonly DraftRow[]): DraftRow => ({
  rowId: nextRowId(rows),
  number: '',
  name: '',
  leaves: false,
  cells: {},
  rates: {},
  before: {},
  days: [],
});

/** The stored table to type in; an empty one begins with the usual columns and a first row. */
export function draftOf(table: PayrollTable): PayrollDraft {
  const columns = table.columns.length === 0 ? DEFAULT_COLUMNS : table.columns;
  const rows = table.rows.map((row) => draftRow(columns, row));
  return { columns: columns.map(draftColumn), rows: rows.length === 0 ? [blankRow([])] : rows };
}

const blank = (text: string | undefined) => (text ?? '').trim() === '';

/** Whether nothing at all stands in a row; a rate or salary of last month counts as something. */
const isBlankRow = (row: DraftRow) =>
  blank(row.number) &&
  blank(row.name) &&
  !row.leaves &&
  row.days.length === 0 &&
  [...Object.values(row.cells), ...Object.values(row.rates)].every(blank);

/** Whether a person stands in the table, typed completely or not. */
export const hasPeople = ({ rows }: PayrollDraft): boolean => rows.some((row) => !isBlankRow(row));

/** Whether a person has a value: what the late values keep of a person. */
export const hasTypedValue = (row: DraftRow): boolean =>
  row.days.length > 0 || Object.values(row.cells).some((text) => !blank(text));

/** What an entry of the calendar begins with: the first wage paid by the hour. */
export const firstHours = (columns: readonly DraftColumn[]): string | undefined =>
  columns.find((column) => column.kind === 'stunden')?.id;

/** An entry nobody has chosen anything for, or whose usual hours were deleted, is none. */
const isLeftOut = ({ what, hours }: DraftEntry, usual: string | undefined): boolean =>
  what === '' || (what === usual && blank(hours));

/**
 * The typed table as it is checked and stored. An entry whose hours were deleted is none; one of
 * another kind keeps its place and is refused by name, so no surcharge goes without a word.
 */
export function rawOf({ columns, rows }: PayrollDraft): Record<string, unknown> {
  const usual = firstHours(columns);
  return {
    columns: columns.map(({ id, kind, number, label }) => ({ id, kind, number, label })),
    rows: rows
      .filter((row) => !isBlankRow(row))
      .map(({ days, ...row }) => ({
        ...row,
        days: days
          .filter((entry) => !isLeftOut(entry, usual))
          .map(({ date, what, hours }) => `${date}:${what}${blank(hours) ? '' : `:${hours}`}`),
      })),
  };
}

/** The row as far as its texts can be read: for the sums shown while typing. */
export function readable(row: DraftRow): PayrollRow {
  return {
    ...row,
    number: blank(row.number) ? null : row.number.trim(),
    name: blank(row.name) ? null : row.name.trim(),
    cells: Object.fromEntries(Object.entries(row.cells).filter(([, text]) => !blank(text))),
    rates: Object.fromEntries(Object.entries(row.rates).filter(([, text]) => !blank(text))),
    days: row.days.flatMap(({ date, what, hours }) => {
      const checked = blank(hours) ? undefined : normalizeTyped(hours, ENTRY_HOURS_FIELD);
      const known = checked?.ok === true ? checked.value : null;
      // Hours of a wage that cannot be read yet are nothing to add.
      return known === null && !isDayMark(what) ? [] : [{ date, what, hours: known }];
    }),
  };
}

/** How a typed salary or rate stands to last month's: "unverändert", "geändert, bisher 15,00 €", "neu". */
export function typedChange(
  row: DraftRow,
  columnId: string,
  typed: string,
  table: { compared: boolean; late: boolean },
): AmountChange | undefined {
  const read = blank(typed) ? undefined : normalizeTyped(typed, RATE_FIELD);
  return amountChange(row.before[columnId], read?.ok === true ? read.value : read && typed, table);
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

export function changeRow(
  draft: PayrollDraft,
  rowId: string,
  change: (row: DraftRow) => DraftRow,
): PayrollDraft {
  return { ...draft, rows: draft.rows.map((row) => (row.rowId === rowId ? change(row) : row)) };
}

export const addRow = (draft: PayrollDraft): PayrollDraft => ({
  ...draft,
  rows: [...draft.rows, blankRow(draft.rows)],
});

export const removeRow = (draft: PayrollDraft, rowId: string): PayrollDraft => ({
  ...draft,
  rows: draft.rows.filter((row) => row.rowId !== rowId),
});

/** A further column of this kind without a name yet; one with hours brings those of absence along. */
export function addColumn(
  columns: readonly DraftColumn[],
  kind: PayrollKind,
): { columns: DraftColumn[]; id: string } {
  if (isLostKind(kind)) {
    const usual = DEFAULT_COLUMNS.find((column) => column.kind === kind);
    return { columns: usual ? [...columns, draftColumn(usual)] : [...columns], id: kind };
  }
  const id = nextColumnId(columns);
  return { columns: withLostColumns([...columns, { id, kind, number: '', label: '' }]), id };
}

function withLostColumns(columns: readonly DraftColumn[]): DraftColumn[] {
  const typed = new Map(columns.map((column) => [column.id, column]));
  return completeColumns(columns.map(columnOf)).map(
    (column) => typed.get(column.id) ?? draftColumn(column),
  );
}

/** The columns of absence belong to hours: they go with the last of those only. */
export const canRemoveColumn = (columns: readonly DraftColumn[], column: DraftColumn): boolean =>
  !isLostKind(column.kind) || !columns.some(({ kind }) => kind === 'stunden');

/**
 * Whether last month's report has a salary or rate in a column: it stays then, empty if need be, because
 * the payroll office has to learn that they are gone. The next report no longer has them.
 */
export const holdsLastMonth = ({ rows }: PayrollDraft, columnId: string): boolean =>
  rows.some(({ before }) => before[columnId] !== undefined);

/** Without a column and everything typed in it, calendar entries included. */
export function removeColumn(draft: PayrollDraft, columnId: string): PayrollDraft {
  const without = (cells: Readonly<Record<string, string>>) =>
    Object.fromEntries(Object.entries(cells).filter(([id]) => id !== columnId));
  return {
    columns: draft.columns.filter(({ id }) => id !== columnId),
    rows: draft.rows.map((row) => ({
      ...row,
      cells: without(row.cells),
      rates: without(row.rates),
      before: without(row.before),
      days: row.days.filter(({ what }) => what !== columnId),
    })),
  };
}

/** Whether anything is typed in a column or summed up there from the calendar. */
export function columnInUse({ columns, rows }: PayrollDraft, columnId: string): boolean {
  const column = columns.find(({ id }) => id === columnId);
  return rows.some(
    (row) =>
      !blank(row.cells[columnId]) ||
      !blank(row.rates[columnId]) ||
      row.days.some(({ what }) => what === columnId) ||
      (column !== undefined && calendarSum(readable(row), columnOf(column)) !== null),
  );
}

// ---------------------------------------------------------------------------
// The table on screen
// ---------------------------------------------------------------------------

export type DraftCell =
  | { kind: 'amount'; id: string; target: PayrollColumn | AbsenceId }
  | { kind: 'rate'; id: string; target: PayrollColumn };

export interface DraftHead {
  label: string;
  number: string | null;
  unit: string;
  /** The whole name for a screen reader: "Stundenlohn (1000), je Std.". */
  name: string;
}

/** The cells of a row from left to right; the days of absence stand beside their hours. */
export function draftCells(columns: readonly DraftColumn[]): (DraftCell & DraftHead)[] {
  const head = (target: PayrollColumn | AbsenceId, unit: string): DraftHead => {
    const { label, number } =
      typeof target === 'string' ? { label: ABSENCE_LABELS[target], number: null } : target;
    const title = columnTitle({ label, number });
    return { label, number, unit, name: unit === '' ? title : `${title}, ${unit}` };
  };
  const amount = (target: PayrollColumn | AbsenceId) => ({
    kind: 'amount' as const,
    id: typeof target === 'string' ? target : target.id,
    target,
    ...head(target, unitOf(target) || '€'),
  });
  const wages = columns.map(columnOf);
  const rate = (target: PayrollColumn) => ({
    kind: 'rate' as const,
    id: target.id,
    target,
    ...head(target, '€ je Std.'),
  });
  const lost = (kind: PayrollKind) =>
    wages
      .filter((column) => column.kind === kind)
      .flatMap((column) => [amount(column), rate(column)]);
  return [
    ...wages
      .filter(({ kind }) => !isLostKind(kind))
      .flatMap((column) => {
        const own = amount(column);
        // A count has no unit of its own.
        if (column.kind === 'anzahl') return [{ ...own, ...head(column, 'Anzahl') }];
        return column.kind === 'stunden' ? [own, rate(column)] : [own];
      }),
    amount('urlaub'),
    ...lost('urlaubslohn'),
    amount('krank'),
    ...lost('krankheitslohn'),
  ];
}

/** The calendar's sum for a cell as text, undefined where it is typed by hand. */
export function linkedText(row: PayrollRow, target: PayrollColumn | AbsenceId): string | undefined {
  const sum = calendarSum(row, target);
  return sum === null ? undefined : cellText(target, sum);
}

// ---------------------------------------------------------------------------
// The calendar of a person
// ---------------------------------------------------------------------------

export interface EntryKind {
  id: string;
  label: string;
}

/** What an entry may be: hours of a column, holiday or sickness. */
export function entryKinds(columns: readonly DraftColumn[]): EntryKind[] {
  return [
    ...columns
      .filter((column) => isWorked(columnOf(column)))
      .map((column) => ({ id: column.id, label: columnTitle(columnOf(column)) })),
    { id: 'urlaub', label: 'Urlaub' },
    { id: 'halberUrlaub', label: 'halber Urlaubstag' },
    { id: 'krank', label: 'krank' },
  ];
}

/**
 * Whether a tap on a day is enough for the person: a salary, no hours in the calendar and one entry a
 * day at most, because a day to tap shows only one.
 */
export function tapsOnly(columns: readonly DraftColumn[], row: DraftRow): boolean {
  return (
    isSalaried(columns.map(columnOf), readable(row)) &&
    row.days.every(({ what, hours }) => isDayMark(what) && blank(hours)) &&
    new Set(row.days.map(({ date }) => date)).size === row.days.length
  );
}

/**
 * How a cell of a person is entered. With a salary only days of absence count, and those in the
 * calendar (Tobias 2026-12-26); what stands in such a cell all the same can still be changed.
 */
export function cellWay(
  columns: readonly DraftColumn[],
  row: DraftRow,
  { kind, id, target }: DraftCell,
): 'type' | 'calendar' | 'none' {
  const absence = typeof target === 'string';
  if (!absence && !isLostKind(target.kind)) return 'type';
  // Emptied just now it stays a box: the person may be about to type another value.
  if ((kind === 'rate' ? row.rates : row.cells)[id] !== undefined) return 'type';
  if (!isSalaried(columns.map(columnOf), readable(row))) return 'type';
  return absence ? 'calendar' : 'none';
}

/** The rate of the hours lost while none of their own is typed: "15,00", and whose it is. */
export function usualRateOf(
  columns: readonly DraftColumn[],
  row: DraftRow,
  { kind, target }: DraftCell,
): { rate: string; label: string } | undefined {
  if (kind !== 'rate' || !isLostKind(target.kind)) return undefined;
  return usualRate(columns.map(columnOf), readable(row));
}

/** What a tap on a day enters: always the same mark, or one after the other. */
export const TAP_CHOICES = [...DAY_MARKS, 'reihum'] as const;
export type TapChoice = (typeof TAP_CHOICES)[number];

/**
 * A tap on a day gives it the chosen mark, and the same mark again empties it; `reihum` goes on with each
 * tap: Urlaub → halber Urlaubstag → krank → empty.
 */
export function tapDay(row: DraftRow, date: IsoDate, choice: TapChoice): DraftRow {
  const current = row.days.find((entry) => entry.date === date)?.what;
  const others = row.days.filter((entry) => entry.date !== date);
  const next =
    choice === 'reihum'
      ? DAY_MARKS[DAY_MARKS.findIndex((mark) => mark === current) + 1]
      : current === choice
        ? undefined
        : choice;
  return {
    ...row,
    days: next === undefined ? others : [...others, { date, what: next, hours: '' }],
  };
}

/** The entries of a day; one still empty where there is none, to type the hours in at once. */
export function entriesOf(
  columns: readonly DraftColumn[],
  row: DraftRow,
  date: IsoDate,
): readonly DraftEntry[] {
  const own = row.days.filter((entry) => entry.date === date);
  return own.length > 0 ? own : [{ date, what: firstHours(columns) ?? '', hours: '' }];
}

/** Names the box of each entry of a day as a refusal does: those left out when stored do not count. */
export function entryKeys(
  columns: readonly DraftColumn[],
  rowId: string,
  entries: readonly DraftEntry[],
): string[] {
  const usual = firstHours(columns);
  let nth = 0;
  return entries.map((entry, i) =>
    isLeftOut(entry, usual)
      ? `${rowId}/tag/${entry.date}/leer${i}`
      : PAYROLL_KEYS.entry(rowId, entry.date, nth++),
  );
}

/** The day with these entries instead; it is empty again once none of them says anything. */
export function withDay(
  columns: readonly DraftColumn[],
  row: DraftRow,
  date: IsoDate,
  entries: readonly DraftEntry[],
): DraftRow {
  const usual = firstHours(columns);
  const others = row.days.filter((entry) => entry.date !== date);
  const none = entries.every((entry) => isLeftOut(entry, usual));
  return { ...row, days: none ? others : [...others, ...entries] };
}

/** The sums of a person's calendar as a line: "Stundenlohn 42,50 Std., Urlaub 2 Tage". */
export function calendarTotals(columns: readonly DraftColumn[], row: DraftRow): string[] {
  const read = readable(row);
  return draftCells(columns).flatMap(({ kind, target, label }) => {
    if (kind === 'rate') return [];
    const text = linkedText(read, target);
    return text === undefined ? [] : [`${label} ${withUnit(text, unitOf(target))}`];
  });
}

/** Values typed in the table that a first entry in the calendar will replace. */
export function typedBesideCalendar(columns: readonly DraftColumn[], row: DraftRow): string[] {
  const read = readable(row);
  return draftCells(columns).flatMap(({ kind, target, id, label }) => {
    const fromCalendar = typeof target === 'string' || isWorked(target) || isLostKind(target.kind);
    const typed = row.cells[id];
    if (kind === 'rate' || !fromCalendar || blank(typed)) return [];
    return linkedText(read, target) === undefined ? [`${label} ${typed}`] : [];
  });
}

/** The first entry whose hours cannot be read: the sums would leave it out without a word. */
export function unreadableEntry(
  columns: readonly DraftColumn[],
  row: DraftRow,
): { at: string; issue: IssueCode; bounds?: IssueBounds } | undefined {
  const usual = firstHours(columns);
  for (const date of [...new Set(row.days.map((entry) => entry.date))].sort()) {
    const entries = row.days.filter((entry) => entry.date === date);
    const keys = entryKeys(columns, row.rowId, entries);
    for (const [i, entry] of entries.entries()) {
      const at = keys[i] ?? '';
      if (isLeftOut(entry, usual)) continue;
      if (blank(entry.hours)) {
        if (!isDayMark(entry.what)) return { at, issue: 'payroll.entryHours' };
        continue;
      }
      const checked = normalizeTyped(entry.hours, ENTRY_HOURS_FIELD);
      if (!checked.ok) return { at, issue: checked.issue, bounds: ENTRY_HOURS_FIELD };
    }
  }
  return undefined;
}

/** The person with the calendar's sums typed in the table and an empty calendar. */
export function calendarToTable(columns: readonly DraftColumn[], row: DraftRow): DraftRow {
  const wages = columns.map(columnOf);
  const sums = withoutCalendar(wages, { ...readable(row), cells: {} });
  const { cells } = draftRow(wages, sums);
  return { ...row, cells: { ...row.cells, ...cells }, days: [] };
}

export const entriesOutsideMonth = (row: DraftRow, month: string): readonly DraftEntry[] =>
  row.days.filter(({ date }) => !date.startsWith(`${month}-`));

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
/** "Di 03.11.", and whether it is a day of the weekend. */
export function dayName(date: IsoDate): { text: string; weekend: boolean } {
  const day = weekday(date);
  return { text: `${WEEKDAYS[day]} ${formatGermanDate(date).slice(0, 6)}`, weekend: day > 4 };
}

/** "2026-11" → "November 2026". */
export const monthTitle = (month: string): string =>
  `${MONTH_NAMES[Number(month.slice(5)) - 1] ?? ''} ${month.slice(0, 4)}`;

/**
 * Kept for the late values: people with something to be paid, a corrected rate or not in the report.
 * Whoever stands there as the report proposed them (`proposed`, the rows as the step began) is left out,
 * also after a column was renamed, added or removed.
 */
export function lateValuesOnly(draft: PayrollDraft, proposed: readonly DraftRow[]): PayrollDraft {
  const rates = (row: DraftRow) =>
    draft.columns.map(({ id }) => {
      const typed = row.rates[id];
      const read = blank(typed) ? undefined : normalizeTyped(typed ?? '', RATE_FIELD);
      return read?.ok === true ? read.value : (typed ?? '').trim();
    });
  const asText = (row: DraftRow) =>
    JSON.stringify([row.number.trim(), row.name.trim(), row.leaves, rates(row)]);
  const untouched = new Set(proposed.map(asText));
  return {
    ...draft,
    rows: draft.rows.filter((row) => hasTypedValue(row) || !untouched.has(asText(row))),
  };
}
