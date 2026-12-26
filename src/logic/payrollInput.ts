// Normalising a payroll table (canon 1): what the screen hands over as typed text, and what a file
// holds, become the one stored form. Its cells go through the same normalisers as every other number
// and amount; they are handed in, because normalize.ts itself calls this module.
import { parseIsoDate } from './dates';
import type { Checked, IssueBounds, IssueCode } from './issues';
import { isPlainObject } from './jcs';
import type { FieldValue } from './model';
import {
  ABSENCE_IDS,
  calendarSum,
  cellField,
  COLUMN_ID,
  completeColumns,
  ENTRY_HOURS_FIELD,
  isDayMark,
  isLostKind,
  isWorked,
  MAX_PAYROLL_COLUMNS,
  MAX_PAYROLL_ENTRIES,
  MAX_WAGE_LABEL,
  MAX_WAGE_NUMBER,
  PAYROLL_KINDS,
  RATE_FIELD,
  storedPayroll,
  type CellField,
  type PayrollColumn,
  type PayrollEntry,
  type PayrollKind,
  type PayrollRow,
} from './payrollTable';

/** The normalisers of normalize.ts a table needs. */
export interface CellNormalizers {
  text: (raw: string) => Checked<string>;
  cell: (raw: string, field: CellField) => Checked<string>;
  rowId: RegExp;
}

export type PayrollResult =
  | { ok: true; value: FieldValue; warnings: readonly IssueCode[] }
  | {
      ok: false;
      issue: IssueCode;
      /** The input the refusal is about (`PAYROLL_KEYS`); absent for a table that is malformed. */
      at?: string;
      bounds?: IssueBounds;
    };

/** Names one input of a table: the screen finds the box a refusal is about by it. */
export const PAYROLL_KEYS = {
  column: (columnId: string, part: 'number' | 'label') => `spalte/${columnId}/${part}`,
  person: (rowId: string, part: 'number' | 'name') => `${rowId}/${part}`,
  cell: (rowId: string, columnId: string) => `${rowId}/wert/${columnId}`,
  rate: (rowId: string, columnId: string) => `${rowId}/satz/${columnId}`,
  /** The nth entry of a day. */
  entry: (rowId: string, date: string, nth: number) => `${rowId}/tag/${date}/${nth}`,
};

/** Personnel numbers are the employer's own; names as in the other forms. */
const MAX_PERSON_NUMBER = 20;
const MAX_PERSON_NAME = 100;

/** A refusal somewhere inside the table; caught in `normalizePayroll` only. */
class Refused extends Error {
  constructor(
    readonly issue: IssueCode,
    readonly at?: string,
    readonly bounds?: IssueBounds,
  ) {
    super(issue);
  }
}

const malformed = () => new Refused('value.type');

function objectOf(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!isPlainObject(raw) || Object.keys(raw).some((key) => !keys.includes(key))) throw malformed();
  return raw;
}

function listOf(raw: unknown): readonly unknown[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw malformed();
  return raw;
}

/** The typed texts of a row's cells; empty ones are left out. */
function typedCells(raw: unknown): [string, string][] {
  if (raw === undefined) return [];
  if (!isPlainObject(raw)) throw malformed();
  return Object.entries(raw).flatMap(([id, value]): [string, string][] => {
    if (value === null || value === undefined) return [];
    if (typeof value !== 'string') throw malformed();
    return value.trim() === '' ? [] : [[id, value]];
  });
}

const COLUMN_KEYS = ['id', 'kind', 'number', 'label'];
/** Holidays and sickness may have a rate of their own. */
const RATED_KINDS: readonly PayrollKind[] = ['stunden', 'urlaubslohn', 'krankheitslohn'];
const ROW_KEYS = ['rowId', 'number', 'name', 'leaves', 'cells', 'rates', 'before', 'days'];

export function normalizePayroll(
  raw: unknown,
  maxRows: number,
  normalizers: CellNormalizers,
): PayrollResult {
  if (raw === null) return { ok: true, value: null, warnings: [] };
  try {
    const { columns: rawColumns, rows: rawRows } = objectOf(raw, ['columns', 'rows']);
    const columns = readColumns(listOf(rawColumns), normalizers);
    const people = listOf(rawRows);
    if (people.length > maxRows) throw new Refused('rows.tooMany', undefined, { maxRows });
    const seen = new Set<string>();
    const rows = people.flatMap((row) => normalizeRow(row, columns, seen, normalizers) ?? []);
    const value = columns.length + rows.length === 0 ? null : storedPayroll({ columns, rows });
    return { ok: true, value, warnings: [] };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    const { issue, at, bounds } = error;
    return { ok: false, issue, ...(at && { at }), ...(bounds && { bounds }) };
  }
}

function text(
  raw: unknown,
  { text: normalize }: CellNormalizers,
  maxLength: number,
  at: string,
): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') throw malformed();
  const checked = normalize(raw);
  if (!checked.ok) throw new Refused(checked.issue, at);
  if (Array.from(checked.value).length > maxLength) {
    throw new Refused('text.tooLong', at, { maxLength });
  }
  return checked.value === '' ? null : checked.value;
}

function cell(raw: string, field: CellField, at: string, { cell: normalize }: CellNormalizers) {
  const checked = normalize(raw, field);
  if (!checked.ok) throw new Refused(checked.issue, at, field);
  return checked.value;
}

function readColumns(raw: readonly unknown[], normalizers: CellNormalizers): PayrollColumn[] {
  const seen = new Set<string>();
  const columns = raw.map((column): PayrollColumn => {
    const { id, kind, number, label } = objectOf(column, COLUMN_KEYS);
    if (typeof id !== 'string' || seen.has(id)) throw malformed();
    if (!(PAYROLL_KINDS as readonly unknown[]).includes(kind)) throw malformed();
    const known = kind as PayrollKind;
    if (isLostKind(known) ? id !== known : !COLUMN_ID.test(id)) throw malformed();
    seen.add(id);
    const numberAt = PAYROLL_KEYS.column(id, 'number');
    const labelAt = PAYROLL_KEYS.column(id, 'label');
    const wageNumber = text(number, normalizers, MAX_WAGE_NUMBER, numberAt);
    if (wageNumber !== null && !/^\d+$/.test(wageNumber)) {
      throw new Refused('ziffern.format', numberAt);
    }
    const name = text(label, normalizers, MAX_WAGE_LABEL, labelAt);
    if (name === null) throw new Refused('payroll.wageLabel', labelAt);
    const none = wageNumber === null || /^0+$/.test(wageNumber);
    return { id, kind: known, number: none ? null : wageNumber, label: name };
  });
  const complete = completeColumns(columns);
  if (complete.length > MAX_PAYROLL_COLUMNS) throw new Refused('payroll.tooManyColumns');
  return complete;
}

function normalizeRow(
  raw: unknown,
  columns: readonly PayrollColumn[],
  seen: Set<string>,
  normalizers: CellNormalizers,
): PayrollRow | undefined {
  const given = objectOf(raw, ROW_KEYS);
  const { rowId, leaves } = given;
  if (typeof rowId !== 'string' || !normalizers.rowId.test(rowId) || seen.has(rowId)) {
    throw new Refused('rows.rowId');
  }
  seen.add(rowId);
  if (leaves !== undefined && typeof leaves !== 'boolean') throw malformed();
  const days = normalizeDays(given.days, rowId, columns, normalizers);

  const cells: Record<string, string> = {};
  const targets = [...columns, ...ABSENCE_IDS];
  const typed = new Map(typedCells(given.cells));
  // In the order of the columns, whatever order the input had: equal rows are equal as text.
  for (const target of targets) {
    const id = typeof target === 'string' ? target : target.id;
    const value = typed.get(id);
    typed.delete(id);
    // The calendar's sum counts; a value beside it would never be seen.
    if (value === undefined || calendarSum({ days }, target) !== null) continue;
    cells[id] = cell(value, cellField(target), PAYROLL_KEYS.cell(rowId, id), normalizers);
  }
  if (typed.size > 0) throw new Refused('rows.unknownColumn');

  const amounts = (value: unknown, kinds: readonly PayrollKind[]) => {
    const left = new Map(typedCells(value));
    const result: Record<string, string> = {};
    for (const { id, kind } of columns) {
      const amount = left.get(id);
      if (amount === undefined || !kinds.includes(kind)) continue;
      left.delete(id);
      result[id] = cell(amount, RATE_FIELD, PAYROLL_KEYS.rate(rowId, id), normalizers);
    }
    if (left.size > 0) throw new Refused('rows.unknownColumn');
    return result;
  };
  const row: PayrollRow = {
    rowId,
    number: text(
      given.number,
      normalizers,
      MAX_PERSON_NUMBER,
      PAYROLL_KEYS.person(rowId, 'number'),
    ),
    name: text(given.name, normalizers, MAX_PERSON_NAME, PAYROLL_KEYS.person(rowId, 'name')),
    leaves: leaves === true,
    cells,
    rates: amounts(given.rates, RATED_KINDS),
    before: amounts(given.before, [...RATED_KINDS, 'gehalt']),
    days,
  };
  const empty =
    row.number === null &&
    row.name === null &&
    !row.leaves &&
    [row.cells, row.rates, row.before, row.days].every((part) => Object.keys(part).length === 0);
  return empty ? undefined : row;
}

/** `date:what` or `date:what:hours`, the hours as typed. */
const TYPED_ENTRY = /^(\d{4}-\d{2}-\d{2}):([a-zA-Z0-9]+)(?::([\s\S]*))?$/;

function normalizeDays(
  raw: unknown,
  rowId: string,
  columns: readonly PayrollColumn[],
  normalizers: CellNormalizers,
): PayrollEntry[] {
  const given = listOf(raw);
  if (given.length > MAX_PAYROLL_ENTRIES) throw new Refused('payroll.tooManyEntries');
  const worked = new Set(columns.filter(isWorked).map(({ id }) => id));
  const onDay = new Map<string, number>();
  const absent = new Set<string>();
  const entries = given.flatMap((entry): PayrollEntry[] => {
    const match = typeof entry === 'string' ? TYPED_ENTRY.exec(entry) : null;
    const [, date = '', what = '', typed = ''] = match ?? [];
    if (parseIsoDate(date) === null) throw new Refused('calendar.format');
    if (!isDayMark(what) && !worked.has(what)) throw new Refused('calendar.format');
    const nth = onDay.get(date) ?? 0;
    onDay.set(date, nth + 1);
    const at = PAYROLL_KEYS.entry(rowId, date, nth);
    if (typed.trim() === '') {
      if (!isDayMark(what)) throw new Refused('payroll.entryHours', at);
      // The same absence twice without hours says nothing more.
      const key = `${date}:${what}`;
      if (absent.has(key)) return [];
      absent.add(key);
      return [{ date, what, hours: null }];
    }
    return [{ date, what, hours: cell(typed, ENTRY_HOURS_FIELD, at, normalizers) }];
  });
  return entries.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
}
