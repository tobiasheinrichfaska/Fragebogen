// The payroll table of the monthly report (field type `payrollTable`, Tobias 2026-12-26): one row per
// person, one column per wage type (Lohnart). Unlike the columns of a `repeatGroup` these are data of
// the questionnaire: the Kanzlei gives them per client in the bookmark link, the employer adds others.
//
// Hours, holidays and sickness may come from a calendar with several entries a day. A sum is never
// stored: a cell the calendar has entries for holds none of its own, and everybody reads it with
// `cellOf`. So no cell can contradict the calendar, on screen or in a file.
//
// Everything here reads values of files, too: whatever has an unexpected shape is left out
// (`readPayroll`), nothing throws.
import { dayNumber, formatGermanDate, parseIsoDate } from './dates';
import { germanNumber, money } from './germanNumbers';
import { isPlainObject } from './jcs';
import type { FieldDefinition, FieldType, FieldValue, IsoDate } from './model';

/**
 * What a column holds. `gehalt`: an amount that stays from month to month; `betrag`: one of this
 * month; `stunden`: hours with a rate per hour; `zuschlag`: hours without one, which lie within the
 * hours worked; `urlaubslohn` / `krankheitslohn`: the hours lost to holidays and sickness.
 */
export const PAYROLL_KINDS = [
  'gehalt',
  'stunden',
  'zuschlag',
  'betrag',
  'tage',
  'anzahl',
  'urlaubslohn',
  'krankheitslohn',
] as const;
export type PayrollKind = (typeof PAYROLL_KINDS)[number];

/** How a kind reads in the list to choose from. */
export const PAYROLL_KIND_LABELS: Readonly<Record<PayrollKind, string>> = {
  gehalt: 'fester Betrag im Monat (Gehalt)',
  stunden: 'Stunden mit Stundensatz',
  zuschlag: 'Stunden ohne Satz (z. B. Zuschlag)',
  betrag: 'Betrag nur für diesen Monat',
  tage: 'Tage',
  anzahl: 'Anzahl',
  urlaubslohn: 'Stunden Urlaub (Stundenlohn)',
  krankheitslohn: 'Stunden Krankheit (Stundenlohn)',
};

/** The word for a kind in the text of the bookmark link: "1000 Stundenlohn; Stunden". */
const KIND_WORDS: Readonly<Record<PayrollKind, string>> = {
  gehalt: 'Gehalt',
  stunden: 'Stunden',
  zuschlag: 'Zuschlag',
  betrag: 'Betrag',
  tage: 'Tage',
  anzahl: 'Anzahl',
  urlaubslohn: 'Urlaubslohn',
  krankheitslohn: 'Krankheitslohn',
};

/** The two columns that belong to the calendar; their ids are their kinds. */
const LOST_KINDS = ['urlaubslohn', 'krankheitslohn'] as const;
type LostKind = (typeof LOST_KINDS)[number];
export const isLostKind = (kind: PayrollKind): kind is LostKind =>
  kind === 'urlaubslohn' || kind === 'krankheitslohn';

/** Days of absence: always there beside the wage types. */
export const ABSENCE_IDS = ['urlaub', 'krank'] as const;
export type AbsenceId = (typeof ABSENCE_IDS)[number];
export const ABSENCE_LABELS: Readonly<Record<AbsenceId, string>> = {
  urlaub: 'Urlaub',
  krank: 'Krank',
};

/** What a calendar entry may say besides the id of a column with hours. */
export const DAY_MARKS = ['urlaub', 'halberUrlaub', 'krank'] as const;
export type DayMark = (typeof DAY_MARKS)[number];
export const DAY_MARK_LABELS: Readonly<Record<DayMark, string>> = {
  urlaub: 'Urlaub',
  halberUrlaub: 'halber Urlaubstag',
  krank: 'krank',
};
export const isDayMark = (what: string): what is DayMark =>
  (DAY_MARKS as readonly string[]).includes(what);

export interface PayrollColumn {
  /** "c1", "c2", … — or the kind of the two columns of the calendar. */
  id: string;
  kind: PayrollKind;
  /** Number of the wage type, e.g. "1000"; null while the employer does not know it. */
  number: string | null;
  label: string;
}

/** One entry of a day: hours of a column, or an absence with or without its hours. */
export interface PayrollEntry {
  date: IsoDate;
  /** A `DayMark` or the id of a column with hours. */
  what: string;
  hours: string | null;
}

export interface PayrollRow {
  rowId: string;
  /** Personnel number. */
  number: string | null;
  name: string | null;
  /** Leaves this month: not in next month's report. */
  leaves: boolean;
  /** Values typed by hand, by column id or `AbsenceId`. */
  cells: Readonly<Record<string, string>>;
  /** Rate per hour, by the id of a `stunden` column; of holidays and sickness only one of their own. */
  rates: Readonly<Record<string, string>>;
  /** Last month's salary or rate, by column id: filled by the takeover, never typed. */
  before: Readonly<Record<string, string>>;
  days: readonly PayrollEntry[];
}

export interface PayrollTable {
  columns: readonly PayrollColumn[];
  rows: readonly PayrollRow[];
}

export const MAX_PAYROLL_COLUMNS = 20;
/** Entries of one person in a month: several a day, and never a list that stops the page. */
export const MAX_PAYROLL_ENTRIES = 200;
export const MAX_WAGE_LABEL = 60;
export const MAX_WAGE_NUMBER = 10;

export const COLUMN_ID = /^c[1-9]\d{0,2}$/;
const ENTRY = /^(\d{4}-\d{2}-\d{2}):([a-zA-Z][a-zA-Z0-9]{0,31})(?::(\d{1,2}\.\d{2}))?$/;

const HOUR_KINDS: ReadonlySet<PayrollKind> = new Set(['stunden', 'zuschlag', ...LOST_KINDS]);
export const holdsHours = (column: PayrollColumn): boolean => HOUR_KINDS.has(column.kind);
/** Whether the calendar can hold hours of this column by its id. */
export const isWorked = (column: PayrollColumn): boolean =>
  column.kind === 'stunden' || column.kind === 'zuschlag';

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function texts(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

export const entryText = ({ date, what, hours }: PayrollEntry): string =>
  `${date}:${what}${hours === null ? '' : `:${hours}`}`;

export function parseEntry(text: unknown): PayrollEntry | undefined {
  const match = typeof text === 'string' ? ENTRY.exec(text) : null;
  const date = match?.[1] ?? '';
  if (!match || parseIsoDate(date) === null) return undefined;
  return { date, what: match[2] ?? '', hours: match[3] ?? null };
}

function readColumn(raw: unknown): PayrollColumn[] {
  if (!isPlainObject(raw)) return [];
  const { id, kind, label } = raw;
  if (typeof id !== 'string' || typeof label !== 'string') return [];
  if (!(PAYROLL_KINDS as readonly unknown[]).includes(kind)) return [];
  // An id looks values up: a file may name one like a member of every object ("constructor").
  if (!COLUMN_ID.test(id) && id !== kind) return [];
  return [{ id, kind: kind as PayrollKind, number: textOrNull(raw.number), label }];
}

function readRow(raw: unknown): PayrollRow[] {
  if (!isPlainObject(raw) || typeof raw.rowId !== 'string') return [];
  return [
    {
      rowId: raw.rowId,
      number: textOrNull(raw.number),
      name: textOrNull(raw.name),
      leaves: raw.leaves === true,
      cells: texts(raw.cells),
      rates: texts(raw.rates),
      before: texts(raw.before),
      days: Array.isArray(raw.days) ? raw.days.flatMap((day) => parseEntry(day) ?? []) : [],
    },
  ];
}

const NO_TABLE: PayrollTable = { columns: [], rows: [] };

/** A stored table; anything malformed is left out, a value that is none has neither columns nor people. */
export function readPayroll(value: unknown): PayrollTable {
  if (!isPlainObject(value)) return NO_TABLE;
  return {
    columns: Array.isArray(value.columns) ? value.columns.flatMap(readColumn) : [],
    rows: Array.isArray(value.rows) ? value.rows.flatMap(readRow) : [],
  };
}

/** The table as it is stored: its keys always in this order, so equal tables read equal as text. */
export function storedPayroll({ columns, rows }: PayrollTable): FieldValue {
  return {
    columns: columns.map(({ id, kind, number, label }) => ({ id, kind, number, label })),
    rows: rows.map(({ rowId, number, name, leaves, cells, rates, before, days }) => ({
      rowId,
      number,
      name,
      leaves,
      cells: { ...cells },
      rates: { ...rates },
      before: { ...before },
      days: days.map(entryText),
    })),
  };
}

/**
 * Whether an answer is still to come: nothing is stored, or a payroll table without people — its
 * columns alone, e.g. those of the bookmark link, are none. No other answer is a plain object.
 */
export function isUnanswered(value: FieldValue | undefined): boolean {
  if (value === undefined || value === null) return true;
  return isPlainObject(value) && !(Array.isArray(value.rows) && value.rows.length > 0);
}

// ---------------------------------------------------------------------------
// Cells and sums
// ---------------------------------------------------------------------------

/** Hundredths, so sums stay exact. */
const hundredths = (hours: string): number => Math.round(Number(hours) * 100);
const fromHundredths = (sum: number): string => (sum / 100).toFixed(2);

function sumOf(entries: readonly PayrollEntry[]): string | null {
  const given = entries.flatMap(({ hours }) => (hours === null ? [] : [hundredths(hours)]));
  return given.length === 0 ? null : fromHundredths(given.reduce((sum, hours) => sum + hours, 0));
}

const isHoliday = ({ what }: PayrollEntry) => what === 'urlaub' || what === 'halberUrlaub';
const isSick = ({ what }: PayrollEntry) => what === 'krank';

/** Days of absence of the calendar: a day counts once, however many entries it has. */
function absentDays(entries: readonly PayrollEntry[], id: AbsenceId): string | null {
  const halves = new Map<IsoDate, number>();
  for (const entry of entries.filter(id === 'krank' ? isSick : isHoliday)) {
    const added = entry.what === 'halberUrlaub' ? 1 : 2;
    halves.set(entry.date, Math.min(2, (halves.get(entry.date) ?? 0) + added));
  }
  if (halves.size === 0) return null;
  return ([...halves.values()].reduce((sum, half) => sum + half, 0) / 2).toFixed(1);
}

export interface PayrollCell {
  /** As stored: "10.00"; null while it is empty. */
  value: string | null;
  /** The sum of the calendar: changed there only. */
  linked: boolean;
}

/** What the calendar gives for a cell; null where it has no entry for it. */
export function calendarSum(
  { days }: Pick<PayrollRow, 'days'>,
  target: PayrollColumn | AbsenceId,
): string | null {
  if (typeof target === 'string') return absentDays(days, target);
  if (target.kind === 'urlaubslohn') return sumOf(days.filter(isHoliday));
  if (target.kind === 'krankheitslohn') return sumOf(days.filter(isSick));
  return isWorked(target) ? sumOf(days.filter(({ what }) => what === target.id)) : null;
}

/** A person's value in a column or their days of absence: the calendar's sum, else what was typed. */
export function cellOf(row: PayrollRow, target: PayrollColumn | AbsenceId): PayrollCell {
  const sum = calendarSum(row, target);
  if (sum !== null) return { value: sum, linked: true };
  const typed = row.cells[typeof target === 'string' ? target : target.id];
  return { value: typed ?? null, linked: false };
}

/** Whether something is to be paid or noted for the person; a rate alone is nothing yet. */
export const hasValue = (row: PayrollRow): boolean =>
  Object.keys(row.cells).length > 0 || row.days.length > 0;

/** Whether the person has a fixed salary: then days of absence are enough, their hours change no pay. */
export function isSalaried(
  columns: readonly PayrollColumn[],
  { cells }: Pick<PayrollRow, 'cells'>,
): boolean {
  // A salary of 0 is none; read while it is typed, too ("1.500,00").
  return columns.some(({ id, kind }) => kind === 'gehalt' && /[1-9]/.test(cells[id] ?? ''));
}

/** Whether the person is paid by the hour: hours or a rate, and no salary. */
export function isHourly(columns: readonly PayrollColumn[], row: PayrollRow): boolean {
  return (
    !isSalaried(columns, row) &&
    columns.some(
      (column) =>
        column.kind === 'stunden' &&
        (row.rates[column.id] !== undefined || cellOf(row, column).value !== null),
    )
  );
}

/**
 * Days of holiday or sickness of somebody paid by the hour whose hours lost are not known, so they
 * have no amount: "2.0"; null without any. In the calendar each entry has its own hours, typed ones
 * stand for all days.
 */
export function daysWithoutHours(
  columns: readonly PayrollColumn[],
  row: PayrollRow,
  absence: AbsenceId,
): string | null {
  if (!isHourly(columns, row)) return null;
  const kind = absence === 'krank' ? 'krankheitslohn' : 'urlaubslohn';
  const column = columns.find((one) => one.kind === kind);
  const lost = column && cellOf(row, column);
  if (lost?.linked === true) {
    return absentDays(
      row.days.filter(({ hours }) => hours === null),
      absence,
    );
  }
  const { value } = cellOf(row, absence);
  return (lost?.value ?? null) !== null || value === null || Number(value) === 0 ? null : value;
}

/** The wage the hours lost are paid with: wage type 1000, else the first one paid by the hour. */
function usualWage(columns: readonly PayrollColumn[]): PayrollColumn | undefined {
  const wages = columns.filter(({ kind }) => kind === 'stunden');
  return wages.find(({ number }) => number === '1000') ?? wages[0];
}

/**
 * What an hour lost to holidays or sickness is paid with, unless a rate of its own is entered (Tobias
 * 2026-12-26): the rate of the usual wage, else the only one of the person. None beside a salary,
 * which goes on.
 */
export function usualRate(
  columns: readonly PayrollColumn[],
  row: PayrollRow,
): { rate: string; label: string } | undefined {
  if (isSalaried(columns, row)) return undefined;
  const wage = usualWage(columns);
  const rated = columns.filter(({ id, kind }) => kind === 'stunden' && row.rates[id] !== undefined);
  const from =
    rated.find((column) => column === wage) ?? (rated.length === 1 ? rated[0] : undefined);
  const rate = from && row.rates[from.id];
  return from && rate !== undefined ? { rate, label: from.label } : undefined;
}

/** The person with the sums of the calendar as typed values and an empty calendar. */
export function withoutCalendar(columns: readonly PayrollColumn[], row: PayrollRow): PayrollRow {
  const cells = { ...row.cells };
  for (const target of [...columns, ...ABSENCE_IDS]) {
    const sum = calendarSum(row, target);
    if (sum !== null) cells[typeof target === 'string' ? target : target.id] = sum;
  }
  return { ...row, cells, days: [] };
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

/** What a table begins with while the bookmark link names no wage types. */
export const DEFAULT_COLUMNS: readonly PayrollColumn[] = [
  { id: 'c1', kind: 'gehalt', number: null, label: 'Gehalt' },
  { id: 'c2', kind: 'stunden', number: null, label: 'Stundenlohn' },
  { id: 'urlaubslohn', kind: 'urlaubslohn', number: null, label: 'Urlaubslohn' },
  { id: 'krankheitslohn', kind: 'krankheitslohn', number: null, label: 'Krankheitslohn' },
];

/** With the two columns of the calendar at the end: who is paid by the hour needs them. */
export function completeColumns(columns: readonly PayrollColumn[]): PayrollColumn[] {
  const own = columns.filter(({ kind }) => !isLostKind(kind));
  const needed = own.some(({ kind }) => kind === 'stunden');
  const lost = LOST_KINDS.flatMap((kind) => {
    const given = columns.find((column) => column.kind === kind);
    return given ?? (needed ? (DEFAULT_COLUMNS.find((column) => column.kind === kind) ?? []) : []);
  });
  return [...own, ...lost];
}

/** Id for a new column: one above the highest number. */
export function nextColumnId(columns: readonly { id: string }[]): string {
  const numbers = columns.map(({ id }) => (COLUMN_ID.test(id) ? Number(id.slice(1)) : 0));
  return `c${Math.max(0, ...numbers) + 1}`;
}

/** "Stundenlohn (1000)"; the label alone while it has no number. */
export const columnTitle = ({ label, number }: Pick<PayrollColumn, 'label' | 'number'>): string =>
  number === null ? label : `${label} (${number})`;

const folded = (text: string) => text.trim().toLocaleLowerCase('de-DE');

/** What makes two columns of different tables the same wage type, the surest sign first. */
const SAME_WAGE: readonly ((a: PayrollColumn, b: PayrollColumn) => boolean)[] = [
  (a, b) => a.number === b.number && folded(a.label) === folded(b.label),
  (a, b) => a.number !== null && a.number === b.number,
  (a, b) => (a.number === null || b.number === null) && folded(a.label) === folded(b.label),
  (a) => isLostKind(a.kind),
];

/** Which column of `others` is the same wage type, by the id of the own one; none is given twice. */
function sameWageTypes(
  own: readonly PayrollColumn[],
  others: readonly PayrollColumn[],
): Map<string, PayrollColumn> {
  const found = new Map<string, PayrollColumn>();
  const free = new Set(others);
  for (const same of SAME_WAGE) {
    for (const column of own) {
      if (found.has(column.id)) continue;
      const match = [...free].find((other) => other.kind === column.kind && same(column, other));
      if (!match) continue;
      found.set(column.id, match);
      free.delete(match);
    }
  }
  return found;
}

/**
 * The columns with those of `more` they lack, e.g. a wage type the Kanzlei has put into the link since
 * last month. A number the own column lacks is taken over; everything else stays as it is. `left`: those
 * a full table has no room for, to be named.
 */
export function joinColumns(
  own: readonly PayrollColumn[],
  more: readonly PayrollColumn[],
): { columns: PayrollColumn[]; left: PayrollColumn[] } {
  const known = sameWageTypes(own, more);
  const joined = own.map((column) => {
    const number = known.get(column.id)?.number;
    return column.number === null && number ? { ...column, number } : column;
  });
  const taken = new Set(known.values());
  const left: PayrollColumn[] = [];
  for (const column of more.filter((other) => !taken.has(other))) {
    const next = isLostKind(column.kind) ? column : { ...column, id: nextColumnId(joined) };
    // Hours bring the two columns of absence along: they need room, too.
    if (completeColumns([...joined, next]).length <= MAX_PAYROLL_COLUMNS) joined.push(next);
    // Without the hours nobody misses the columns of absence.
    else if (!isLostKind(column.kind)) left.push(column);
  }
  return { columns: completeColumns(joined), left };
}

/** Wage types a full table has no room for, as a message; undefined without any. */
export function columnsLeftOut(left: readonly PayrollColumn[]): string | undefined {
  if (left.length === 0) return undefined;
  const names = left.map((column) => `„${columnTitle(column)}“`).join(', ');
  return left.length === 1
    ? `Die Lohnart ${names} passt nicht mehr in die Lohntabelle (höchstens ${MAX_PAYROLL_COLUMNS}). Bitte nennen Sie sie bei den Besonderheiten.`
    : `Die Lohnarten ${names} passen nicht mehr in die Lohntabelle (höchstens ${MAX_PAYROLL_COLUMNS}). Bitte nennen Sie sie bei den Besonderheiten.`;
}

/** The columns as text for the bookmark link, one a line: "1000 Stundenlohn; Stunden". */
export function columnsText(columns: readonly PayrollColumn[]): string {
  return columns
    .map(({ number, label, kind }) =>
      // A label that begins like a number needs one before it; 0 stands for none.
      `${number ?? (/^\d/.test(label) ? '0' : '')} ${label}; ${KIND_WORDS[kind]}`.trimStart(),
    )
    .join('\n');
}

/** A list of the first draft ("1000 Stundenlohn", no kind) still reads; the kind follows from the words. */
function kindFrom(label: string): PayrollKind {
  if (/zuschlag/i.test(label)) return 'zuschlag';
  if (/krank/i.test(label)) return 'krankheitslohn';
  // Holiday money and the like are amounts.
  if (/urlaub/i.test(label)) return /lohn|entgelt|stunde/i.test(label) ? 'urlaubslohn' : 'betrag';
  if (/gehalt|festlohn|vergütung/i.test(label)) return 'gehalt';
  return /stunde|lohn/i.test(label) ? 'stunden' : 'betrag';
}

/** The columns of a list in the bookmark link; undefined where a line cannot be one. */
export function columnsFromText(text: string): PayrollColumn[] | undefined {
  const lines = text.split('\n').flatMap((line) => (line.trim() === '' ? [] : [line.trim()]));
  if (lines.length === 0 || lines.length > MAX_PAYROLL_COLUMNS) return undefined;
  const columns: PayrollColumn[] = [];
  for (const line of lines) {
    const at = line.lastIndexOf(';');
    const word = folded(line.slice(at + 1));
    const named = at < 0 ? undefined : PAYROLL_KINDS.find((k) => folded(KIND_WORDS[k]) === word);
    const wage = named === undefined ? line : line.slice(0, at).trim();
    const match = /^(?:(\d{1,10})\s+)?(\S.*)$/.exec(wage);
    const label = match?.[2] ?? '';
    if (label === '' || Array.from(label).length > MAX_WAGE_LABEL) return undefined;
    const guessed = kindFrom(label);
    const twice = (one: PayrollKind) =>
      isLostKind(one) && columns.some((column) => column.kind === one);
    const kind = named ?? (twice(guessed) ? 'betrag' : guessed);
    if (twice(kind)) return undefined;
    const id = isLostKind(kind) ? kind : nextColumnId(columns);
    const number = match?.[1] ?? null;
    columns.push({
      id,
      kind,
      number: number === null || /^0+$/.test(number) ? null : number,
      label,
    });
  }
  const complete = completeColumns(columns);
  return complete.length > MAX_PAYROLL_COLUMNS ? undefined : complete;
}

// ---------------------------------------------------------------------------
// From month to month
// ---------------------------------------------------------------------------

/** Whether a column's value stays the same every month: the salary itself, of hours only the rate. */
const staysInRates = ({ kind }: PayrollColumn) => kind === 'stunden' || isLostKind(kind);
export const staysInCells = ({ kind }: PayrollColumn) => kind === 'gehalt';

const pick = (from: Readonly<Record<string, string>>, columns: readonly PayrollColumn[]) =>
  Object.fromEntries(columns.flatMap(({ id }) => (from[id] === undefined ? [] : [[id, from[id]]])));

/**
 * Last month's table as the start of the next: people without those who left, the columns, salaries and
 * rates — each with last month's value beside it; hours, absences and one-off amounts are empty.
 */
export function nextMonthPayroll(value: FieldValue): FieldValue {
  const { columns, rows } = readPayroll(value);
  const next = rows
    .filter((row) => !row.leaves)
    .map((row): PayrollRow => {
      const cells = pick(row.cells, columns.filter(staysInCells));
      const rates = pick(row.rates, columns.filter(staysInRates));
      return { ...row, leaves: false, cells, rates, before: { ...cells, ...rates }, days: [] };
    });
  return columns.length === 0 && next.length === 0 ? null : storedPayroll({ columns, rows: next });
}

/**
 * Whether the table holds only what came from last month's report: people with their salaries and rates,
 * nothing about this month. It is an answer, but nobody has been asked for this month yet.
 */
export function awaitsMonth(value: FieldValue | undefined): boolean {
  const { rows } = readPayroll(value ?? null);
  return (
    rows.length > 0 &&
    rows.every(
      ({ cells, before, days }) =>
        days.length === 0 && Object.entries(cells).every(([id, cell]) => before[id] === cell),
    )
  );
}

/** By number where both have one, else by name. */
export const samePerson = (a: PayrollRow, b: PayrollRow): boolean =>
  a.number !== null && b.number !== null
    ? a.number === b.number
    : a.name !== null && b.name !== null && folded(a.name) === folded(b.name);

/**
 * The table of late values for the month before (`supplements`) with the people and columns of the
 * report: what it holds already stays, whoever or whatever it lacks is added empty. The rates are
 * those of last month where they changed since; somebody with a salary then gets none, because hours
 * lost beside it are not paid on top. People are found by number or name, never by the id of
 * their row: a removed row's id is given again.
 */
export function supplementOf(report: PayrollTable, own: PayrollTable): PayrollTable {
  const { columns } = joinColumns(own.columns, report.columns);
  const same = sameWageTypes(report.columns, columns);
  const rows = [...own.rows];
  const known = [...own.rows];
  let last = Math.max(0, ...rows.map(({ rowId }) => Number(/^r(\d+)$/.exec(rowId)?.[1] ?? 0)));
  for (const person of report.rows) {
    // One to one: two people of the same name stay two.
    const at = known.findIndex((row) => samePerson(row, person));
    if (at >= 0) {
      known.splice(at, 1);
      continue;
    }
    const lastMonth = pick(person.before, ratedColumns(report));
    const inOwn = (from: Readonly<Record<string, string>>) =>
      Object.fromEntries(
        Object.entries(from).flatMap(([id, rate]) => {
          const column = same.get(id);
          return column ? [[column.id, rate]] : [];
        }),
      );
    const reported = Object.keys(person.before).length > 0;
    const former = reported ? person.before : person.cells;
    // A rate for holidays or sickness that is new this month was not last month's.
    const newlyLost = (id: string) =>
      reported && person.before[id] === undefined && isLostKind(id as PayrollKind);
    const current = Object.fromEntries(
      Object.entries(person.rates).filter(([id]) => !newlyLost(id)),
    );
    const salaried = isSalaried(report.columns, { cells: former });
    rows.push({
      rowId: `r${++last}`,
      number: person.number,
      name: person.name,
      leaves: false,
      cells: {},
      rates: salaried ? {} : inOwn({ ...current, ...lastMonth }),
      // A rate corrected afterwards shows what it was; one of this month alone is no former one.
      before: salaried ? {} : inOwn(lastMonth),
      days: [],
    });
  }
  return { columns, rows };
}

const ratedColumns = ({ columns }: PayrollTable) => columns.filter(staysInRates);

// ---------------------------------------------------------------------------
// For people: names and texts (the read-only table: payrollGrid.ts)
// ---------------------------------------------------------------------------

/** "33 Max", what is there of it; `Zeile 3` for a row without either. */
export function personName(row: Pick<PayrollRow, 'number' | 'name'>, index: number): string {
  return [row.number, row.name].filter((part) => part !== null).join(' ') || `Zeile ${index + 1}`;
}

/** "1,5" instead of "1,50" and "2" instead of "2,0": days and counts read better short. */
const short = (value: string) => germanNumber(value.replace(/\.?0+$/, ''));

/** Unit behind the values of a column; none where the amount names it itself. */
export function unitOf(target: PayrollColumn | AbsenceId): string {
  if (typeof target === 'string' || target.kind === 'tage') return 'Tage';
  return holdsHours(target) ? 'Std.' : '';
}

/** "12,00 Std.", "1 Tag", "2 Tage"; the text alone where the unit is ''. */
export const withUnit = (text: string, unit: string): string =>
  `${text} ${text === '1' && unit === 'Tage' ? 'Tag' : unit}`.trim();

/** A stored cell without its unit: "1.500,00 €", "10,00", "1,5". */
export function cellText(target: PayrollColumn | AbsenceId, value: string): string {
  if (typeof target === 'string') return value.includes('.') ? short(value) : value;
  if (target.kind === 'gehalt' || target.kind === 'betrag') return money(value);
  if (holdsHours(target)) return germanNumber(value);
  return value.includes('.') ? short(value) : value;
}

/** "4,00 Std. Stundenlohn", "krank 4,00 Std.", "Urlaub". */
function describeEntry(columns: readonly PayrollColumn[], { what, hours }: PayrollEntry): string {
  const label = isDayMark(what)
    ? DAY_MARK_LABELS[what]
    : (columns.find(({ id }) => id === what)?.label ?? what);
  return hours === null ? label : `${label} ${germanNumber(hours)} Std.`;
}

/** "03.11.: Stundenlohn 4,00 Std. + krank 4,00 Std.; 04.–06.11.: Urlaub"; '' without entries. */
export function describeDays(
  columns: readonly PayrollColumn[],
  days: readonly PayrollEntry[],
): string {
  const byDate = new Map<IsoDate, string[]>();
  for (const entry of days) {
    byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), describeEntry(columns, entry)]);
  }
  const runs: { from: IsoDate; to: IsoDate; text: string }[] = [];
  for (const [date, entries] of [...byDate].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const text = entries.join(' + ');
    const last = runs.at(-1);
    if (last?.text === text && dayNumber(date) === dayNumber(last.to) + 1) last.to = date;
    else runs.push({ from: date, to: date, text });
  }
  const day = (date: IsoDate) => formatGermanDate(date).slice(0, 6);
  return runs
    .map(({ from, to, text }) => {
      const same = from.slice(0, 7) === to.slice(0, 7);
      const start = same ? day(from).slice(0, 3) : day(from);
      return `${from === to ? day(from) : `${start}–${day(to)}`}: ${text}`;
    })
    .join('; ');
}

// ---------------------------------------------------------------------------
// The input of a cell
// ---------------------------------------------------------------------------

export type CellField = Pick<FieldDefinition, 'decimals' | 'min' | 'max' | 'step' | 'unit'> & {
  type: Extract<FieldType, 'money' | 'number'>;
};

/** 31 days of 24 hours. */
const HOURS: CellField = { type: 'number', decimals: 2, max: 744, unit: 'Std.' };
const DAYS: CellField = { type: 'number', decimals: 1, max: 31, step: 0.5, unit: 'Tage' };
export const RATE_FIELD: CellField = { type: 'money' };
export const ENTRY_HOURS_FIELD: CellField = {
  type: 'number',
  decimals: 2,
  min: 0.01,
  max: 24,
  unit: 'Std.',
};

/** How a cell is typed and checked: like a field of that type with these bounds. */
export function cellField(target: PayrollColumn | AbsenceId): CellField {
  if (typeof target === 'string' || target.kind === 'tage') return DAYS;
  if (holdsHours(target)) return HOURS;
  return target.kind === 'anzahl' ? { type: 'number', decimals: 2 } : { type: 'money' };
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** No text of a table made in the app comes near this length. */
const MAX_CELL_TEXT = 200;

/**
 * What a table of a file holds too much of, in German; undefined for every table made in the app.
 * Shown per person and column, a long text would come thousands of times.
 */
export function payrollExcess(value: FieldValue | undefined): string | undefined {
  const { columns, rows } = readPayroll(value);
  if (columns.length > MAX_PAYROLL_COLUMNS) return `mehr als ${MAX_PAYROLL_COLUMNS} Lohnarten`;
  if (rows.some(({ days }) => days.length > MAX_PAYROLL_ENTRIES)) {
    return `mehr als ${MAX_PAYROLL_ENTRIES} Kalendereinträge für eine Person`;
  }
  const long = [
    ...columns.flatMap(({ id, number, label }) => [id, number ?? '', label]),
    ...rows.flatMap(({ rowId, number, name, cells, rates, before }) => [
      rowId,
      number ?? '',
      name ?? '',
      ...Object.values(cells),
      ...Object.values(rates),
      ...Object.values(before),
    ]),
  ].some((text) => text.length > MAX_CELL_TEXT);
  return long ? `einen Text mit mehr als ${MAX_CELL_TEXT} Zeichen` : undefined;
}
