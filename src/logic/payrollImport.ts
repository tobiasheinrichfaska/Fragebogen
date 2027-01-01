// The monthly report as a file for the payroll program (Tobias 2026-12-29): sums of the month as one
// line each, holidays and sickness as one line a day. The file holds only what the report gives; what
// it lacks or the program has to be told by hand is named, never guessed.
//
// What stays in the program from month to month is not in it: a salary written again would be paid
// twice. A changed one is named. The report's rate per hour goes along, so the program reckons with it
// even while its own is an older one.
import { weekday } from './calendar';
import { addMonths, dayNumber, formatGermanDate, isIsoMonth } from './dates';
import { money } from './germanNumbers';
import { shortened } from './issues';
import { isPlainObject } from './jcs';
import type { FormDefinition, IsoDate, Questionnaire } from './model';
import type { NumberRange, PayrollFormat, PayrollSlot } from './payrollFormat';
import { amountChange, isCompared } from './payrollGrid';
import {
  ABSENCE_IDS,
  ABSENCE_LABELS,
  cellOf,
  cellText,
  columnTitle,
  holdsHours,
  isDayMark,
  isHourly,
  isLostKind,
  isSalaried,
  personName,
  readPayroll,
  samePerson,
  unitOf,
  usualRate,
  withUnit,
  type AbsenceId,
  type PayrollColumn,
  type PayrollRow,
  type PayrollTable,
} from './payrollTable';
import { currentPart } from './questionnaire';

/** What the Kanzlei types in the station: numbers the report lacks, by the key of `PayrollNumber`. */
export interface PayrollEntries {
  advisor: string;
  /** Undefined until typed: the number of the report counts. */
  client?: string;
  numbers: Readonly<Record<string, string>>;
}

/** A box of the station. */
export interface PayrollNumber {
  key: string;
  label: string;
  value: string;
  help?: string;
  problem?: string;
}

export interface PayrollLine {
  person: string;
  /** "03.11."; '' for a sum of the month. */
  day: string;
  what: string;
  value: string;
  rate: string;
}

export interface PayrollFile {
  /** "MM/JJJJ" */
  month: string;
  /** Whether it holds the late values for the month before. */
  late: boolean;
  lines: PayrollLine[];
  /** Undefined while a number is missing. */
  text?: string;
}

export interface PayrollImport {
  numbers: PayrollNumber[];
  blocking: string[];
  files: PayrollFile[];
  /** Not in the file: to be entered in the program by hand. */
  left: string[];
  /** In the file, but worth a look. */
  notes: string[];
}

type Slots = Partial<Record<PayrollSlot, string>>;
interface Line {
  slots: Slots;
  /** Keys of the numbers, filled in at the end. */
  person: string;
  wage?: string;
  shown: PayrollLine;
}

/** Hundredths of a stored number; undefined for text of a file that is none. */
function hundredths(value: string | null | undefined): number | undefined {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(value ?? '');
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : undefined;
}
/** `850` → "8,50" */
const german = (sum: number) => (sum / 100).toFixed(2).replace('.', ',');
const stored = (sum: number) => (sum / 100).toFixed(2);

const MAX_RATE = 99_999;
const MAX_HOURS = 74_400;
const MAX_HOURS_A_DAY = 2_400;
const MAX_AMOUNT = 999_999_999;

/** The number without leading zeros; undefined where it is none or outside its range. */
function within(text: string | null | undefined, ranges: readonly NumberRange[]) {
  const digits = /^0*([1-9]\d{0,9})$/.exec((text ?? '').trim())?.[1];
  const number = Number(digits);
  return digits !== undefined && ranges.some(([from, to]) => number >= from && number <= to)
    ? digits
    : undefined;
}
const rangeText = (ranges: readonly NumberRange[]) =>
  ranges.map(([from, to]) => `${from} bis ${to}`).join(' oder ');

const dayText = (date: IsoDate) => formatGermanDate(date).slice(0, 6);
const isWeekend = (date: IsoDate) => weekday(date) >= 5;

const folded = (text: string) => text.trim().toLocaleLowerCase('de-DE');

const monthBefore = (month: string) => (isIsoMonth(month) ? addMonths(month, -1) : '');

/** Tables of the report: that of the month and, if asked for, the late values of the month before. */
function tablesOf(definition: FormDefinition, questionnaire: Questionnaire) {
  for (const role of definition.roles) {
    const part = currentPart(questionnaire, role.id);
    const data = part?.data;
    const fields = definition.sections
      .flatMap((section) => section.fields)
      .filter((field) => field.role === role.id);
    const main = fields.find((f) => f.type === 'payrollTable' && f.supplements === undefined);
    if (!data || !main) continue;
    const late = fields.find((f) => f.type === 'payrollTable' && f.supplements === main.id);
    const text = (id: string | undefined) => {
      const value = id === undefined ? undefined : data[id];
      return typeof value === 'string' ? value : '';
    };
    return {
      version: part?.seal?.payload.version ?? 1,
      main: readPayroll(data[main.id]),
      late: late && isPlainObject(data[late.id]) ? readPayroll(data[late.id]) : undefined,
      month: text(main.monthFrom),
      client: text(fields.find((f) => f.masterData === 'mandantennummer')?.id),
      remarks: text(fields.find((f) => f.type === 'text' && f.multiline === true)?.id),
    };
  }
  return undefined;
}

export function payrollImport(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  format: PayrollFormat,
  entries: PayrollEntries,
): PayrollImport {
  const tables = tablesOf(definition, questionnaire);
  const left: string[] = [];
  const notes: string[] = [];
  const blocking: string[] = [];
  if (!tables) return { numbers: [], blocking: [], files: [], left, notes };

  const { ranges, numbers, resolve } = numberBook(format, entries, blocking);
  const all = [tables.main, ...(tables.late ? [tables.late] : [])];
  const names = nameKeys(all);

  /** The number one table gives and the other lacks, unless two people have that name. */
  const numberOf = (row: PayrollRow): string | null => {
    const same = all.flatMap(({ rows }) => rows.filter((other) => samePerson(row, other)));
    const found = new Set(same.map(({ number }) => number).filter((number) => number !== null));
    return found.size === 1 ? ([...found][0] ?? null) : null;
  };

  const linesOf = (table: PayrollTable, late: boolean): Line[] => {
    const { columns, rows } = table;
    const compared = isCompared(rows);
    const lines: Line[] = [];
    const noRate = new Map<string, string[]>();
    const clashing = numbersOfTwo(rows);
    rows.forEach((row, index) => {
      const who = personName(row, index);
      const named = (text: string) => `${who}${late ? ' (Nachtrag)' : ''}: ${text}`;
      const person = names(table, row);
      const number = row.number ?? numberOf(row);
      const add = (
        column: PayrollColumn | undefined,
        slots: Slots,
        shown: Partial<PayrollLine>,
      ) => {
        const wage = column && wageKey(columns, column);
        numbers.person(person, row.name ?? who, number, clashing.has(number ?? ''));
        if (column && wage !== undefined) numbers.wage(wage, column);
        lines.push({
          slots,
          person,
          ...(wage === undefined ? {} : { wage }),
          shown: {
            person: who,
            day: '',
            what: column ? columnTitle(column) : '',
            value: '',
            rate: '',
            ...shown,
          },
        });
      };
      /** A sum of the month; a value no line can hold is named. */
      const sum = (column: PayrollColumn, value: string, rate?: string) => {
        const amount = hundredths(value);
        const factor = hundredths(rate);
        const text = withUnit(cellText(column, value), unitOf(column));
        const limit = holdsHours(column) ? MAX_HOURS : MAX_AMOUNT;
        const fits = rate === undefined || (factor !== undefined && factor <= MAX_RATE);
        if (amount === undefined || amount > limit || !fits) {
          left.push(named(`${columnTitle(column)} ${text}${rate ? ` zu ${money(rate)}` : ''}`));
          return;
        }
        if (amount === 0) return;
        add(
          column,
          { value: german(amount), ...(factor ? { rate: german(factor) } : {}) },
          { value: text, rate: factor ? money(stored(factor)) : '' },
        );
      };

      // In the late values a salary stands in the report itself.
      const salaried =
        isSalaried(columns, row) ||
        (late &&
          tables.main.rows.some(
            (other) => samePerson(row, other) && isSalaried(tables.main.columns, other),
          ));

      for (const column of columns) {
        if (isLostKind(column.kind)) continue;
        const { value } = cellOf(row, column);
        if (column.kind === 'gehalt') {
          const change = amountChange(row.before[column.id], value ?? undefined, {
            compared,
            late,
          });
          if (late && value !== null && hundredths(value) !== 0) {
            left.push(named(`${columnTitle(column)} ${money(value)}`));
          } else if (!late && change?.changed) {
            left.push(
              named(
                value === null
                  ? `${columnTitle(column)} ${change.text}`
                  : `${columnTitle(column)} ${money(value)} (${change.text})`,
              ),
            );
          }
          continue;
        }
        const rate = column.kind === 'stunden' ? row.rates[column.id] : undefined;
        if (column.kind === 'stunden') {
          const change = amountChange(row.before[column.id], rate, { compared, late });
          if (!late && change?.changed) {
            notes.push(
              named(
                `Stundensatz ${columnTitle(column)} ${rate === undefined ? change.text : `${money(rate)} (${change.text})`}. Bitte auch im Programm hinterlegen; Zuschläge rechnet es mit seinem eigenen Satz.`,
              ),
            );
          }
        }
        if (value === null) continue;
        if (column.kind === 'stunden' && !hundredths(rate) && hundredths(value) !== 0) {
          noRate.set(who, [...(noRate.get(who) ?? []), columnTitle(column)]);
        }
        sum(column, value, hundredths(rate) === 0 ? undefined : rate);
      }

      const absent = (id: AbsenceId) => {
        const lost = columns.find(
          (column) => column.kind === (id === 'krank' ? 'krankheitslohn' : 'urlaubslohn'),
        );
        const cell = lost && cellOf(row, lost);
        const days = absentDays(row, id);
        const known = hundredths(cell?.value) ?? 0;
        const own = lost && row.rates[lost.id];
        const rate = salaried ? undefined : (own ?? usualRate(columns, row)?.rate);
        const paid = lost && known > 0 && !salaried;
        const factor = hundredths(rate);
        if (paid && !factor) {
          noRate.set(who, [...(noRate.get(who) ?? []), columnTitle(lost)]);
        }
        const title = ABSENCE_LABELS[id];
        // No line takes such a rate; without it the program would pay by another one.
        if (known > 0 && rate !== undefined && (factor === undefined || factor > MAX_RATE)) {
          left.push(named(`${title} ${german(known)} Std. zu ${money(rate)}`));
          return;
        }
        if (cell && cell.value !== null && hundredths(cell.value) === undefined) {
          left.push(named(`${columnTitle(lost)} ${shortened(cell.value, 40)}`));
        }
        // Late values are the difference to a month already paid: a calendar would replace all of it.
        const monthly = late || days.length === 0;
        // Hours typed as a sum stand for all days, so none of them has its own.
        const total = paid && (monthly || cell?.linked !== true);
        if (total) sum(lost, stored(known), factor ? rate : undefined);
        if (known > 0 && salaried && (monthly || cell?.linked !== true)) {
          left.push(named(`${title} ${german(known)} Std. neben dem Gehalt`));
        }
        if (monthly) {
          const { value } = cellOf(row, id);
          if (value !== null && hundredths(value) !== 0) {
            const dates = days.map(({ date }) => dayText(date)).join(', ');
            left.push(
              named(
                `${title} ${withUnit(cellText(id, value), 'Tage')} im Kalender${dates === '' ? ', die Meldung nennt keine Daten' : ` (${dates})`}`,
              ),
            );
          }
          return;
        }

        const hourly = isHourly(columns, row);
        const perDay = !hourly && id === 'krank' ? numbers.hours(person, who, days, format) : 0;
        const unpaid: string[] = [];
        const missing: string[] = [];
        for (const { date, halves, hours, complete, other } of days) {
          const day = dayText(date);
          // Another month's day would be booked under the same day of this one.
          if (!date.startsWith(tables.month)) continue;
          const slots: Slots = {
            day: String(Number(date.slice(8))),
            absence: format.absence[id],
          };
          const free = id === 'krank' && hours === 0 && isWeekend(date);
          const counted = hours > 0 ? hours : free || other ? 0 : perDay;
          if (counted > MAX_HOURS_A_DAY) {
            missing.push(`${day} mit ${german(counted)} Std.`);
            continue;
          }
          if (id === 'krank' && counted === 0 && !free) {
            missing.push(day);
            continue;
          }
          // An hour lost is paid once: with its day, or with the sum above.
          const wage = paid && !total && counted > 0 ? lost : undefined;
          if (hourly && !total && (!complete || lost === undefined)) unpaid.push(day);
          // Sickness that begins in the course of a day is no whole day.
          const share = free || (id === 'krank' && other) ? 0 : id === 'krank' ? 2 : halves;
          add(
            wage,
            {
              ...slots,
              ...(counted > 0 ? { hours: german(counted) } : {}),
              ...(share > 0 ? { days: german(share * 50) } : {}),
              ...(wage && factor ? { rate: german(factor) } : {}),
            },
            {
              day,
              what: [title, wage && columnTitle(wage)].filter(Boolean).join(' – '),
              value: [
                counted > 0 ? `${german(counted)} Std.` : '',
                share > 0 ? withUnit(share === 2 ? '1' : '0,5', 'Tage') : '',
                free ? 'arbeitsfrei' : '',
              ]
                .filter((part) => part !== '')
                .join(', '),
              rate: wage && factor ? money(stored(factor)) : '',
            },
          );
        }
        if (missing.length > 0) {
          left.push(
            named(
              `${title} am ${missing.join(', ')}: Das Programm braucht zu jedem Krankheitstag die ausgefallenen Stunden`,
            ),
          );
        }
        if (unpaid.length > 0) {
          left.push(
            named(
              `${title} am ${unpaid.join(', ')} ohne alle Stunden: Der Tag steht in der Datei, der Lohn dafür nicht oder nur zum Teil`,
            ),
          );
        }
        const gaps = id === 'krank' ? gapsOf(days.map(({ date }) => date)) : [];
        if (gaps.length > 0) {
          notes.push(
            named(
              `krank vor und nach dem ${gaps.join(' und dem ')}: Dauerte die Krankheit an, braucht das Programm auch diese Tage: beim Einlesen Lücken auffüllen lassen oder nachtragen.`,
            ),
          );
        }
      };
      for (const id of ABSENCE_IDS) absent(id);
      const month = late ? monthBefore(tables.month) : tables.month;
      const outside = row.days.filter(({ date }) => !date.startsWith(month));
      if (outside.length > 0) {
        const dates = [...new Set(outside.map(({ date }) => formatGermanDate(date)))].sort();
        left.push(
          named(
            `Kalendertage eines anderen Monats (${shortened(dates.join(', '), 200)}): Gearbeitete Stunden stehen in den Summen der Datei, Urlaub und Krankheit nicht`,
          ),
        );
      }
      if (row.leaves) left.push(named('scheidet aus – das Ende der Beschäftigung'));
    });
    if (noRate.size > 0) {
      const list = [...noRate].map(([who, titles]) => `${who} (${titles.join(', ')})`);
      notes.push(
        `Ohne Stundensatz in der Meldung${late ? ' (Nachtrag)' : ''}, das Programm nimmt seinen eigenen: ${list.join('; ')}.`,
      );
    }
    if (!late && !compared && rows.length > 0) {
      const salaries = rows.flatMap((row, i) =>
        columns.flatMap((column) => {
          const { value } = cellOf(row, column);
          return column.kind === 'gehalt' && value !== null && hundredths(value) !== 0
            ? [`${personName(row, i)} ${money(value)}`]
            : [];
        }),
      );
      if (salaries.length > 0) {
        left.push(
          `Gehälter, zum Vergleich mit dem Programm (ohne Meldung des Vormonats): ${salaries.join('; ')}`,
        );
      }
    }
    return lines;
  };

  const drafts = [
    { late: false, month: tables.month, lines: linesOf(tables.main, false) },
    ...(tables.late
      ? [
          {
            late: true,
            month: monthBefore(tables.month),
            lines: linesOf(tables.late, true),
          },
        ]
      : []),
  ].filter(({ lines }) => lines.length > 0);
  if (tables.remarks.trim() !== '') {
    left.push(`Besonderheiten: ${shortened(tables.remarks.replaceAll('\n', ' / '), 500)}`);
  }
  if (drafts.length === 0) {
    return { numbers: [], blocking: [], files: [], left, notes };
  }

  if (tables.version > 1) {
    notes.unshift(
      `Das ist Fassung ${tables.version} der Meldung: Wurde die Datei einer früheren schon eingelesen, deren Werte im Programm zuerst löschen, sonst stehen sie doppelt.`,
    );
  }

  if (!isIsoMonth(tables.month)) blocking.push('Der Abrechnungsmonat der Meldung ist kein Monat.');
  const advisor = within(entries.advisor, [ranges.advisor]);
  if (advisor === undefined) {
    blocking.push(`Beraternummer fehlt (${rangeText([ranges.advisor])}).`);
  }
  const client = within(entries.client ?? tables.client, [ranges.client]);
  if (client === undefined) {
    blocking.push(`Mandantennummer fehlt (${rangeText([ranges.client])}).`);
  }
  const resolved = resolve();
  const files = drafts.map(({ late, month, lines }): PayrollFile => {
    const head = isIsoMonth(month) ? `${month.slice(5)}/${month.slice(0, 4)}` : '';
    const file = { month: head, late, lines: lines.map(({ shown }) => shown) };
    if (blocking.length > 0) return file;
    const text = lines.map(({ slots, person, wage }) => {
      const filled: Slots = {
        ...slots,
        person: resolved.get(person) ?? '',
        wage: wage === undefined ? '' : (resolved.get(wage) ?? ''),
      };
      return format.columns.map((slot) => (slot === 'leer' ? '' : (filled[slot] ?? ''))).join(';');
    });
    return { ...file, text: [`${advisor};${client};${head}`, ...text, ''].join('\r\n') };
  });
  return {
    numbers: [
      {
        key: ADVISOR,
        label: 'Beraternummer',
        value: entries.advisor,
        ...(advisor === undefined && entries.advisor.trim() !== ''
          ? { problem: `Bitte ${rangeText([ranges.advisor])}.` }
          : {}),
      },
      {
        key: CLIENT,
        label: 'Mandantennummer',
        value: entries.client ?? tables.client,
        ...(client === undefined ? { problem: `Bitte ${rangeText([ranges.client])}.` } : {}),
      },
      ...numbers.boxes,
    ],
    blocking,
    files,
    left,
    notes,
  };
}

export const ADVISOR = 'advisor';
export const CLIENT = 'client';

/** The description of the lines as the program reads it, once per Kanzlei. */
export const payrollDescription = ({ description }: PayrollFormat): string =>
  [...description.lines, ''].join('\r\n');

interface AbsentDay {
  date: IsoDate;
  /** Half days, at most 2. */
  halves: number;
  /** Hundredths of hours; 0 while none is known. */
  hours: number;
  /** Whether every entry of the day has its hours. */
  complete: boolean;
  /** Whether the day has an entry of another kind: worked, or the other absence. */
  other: boolean;
}

/** The calendar's days of one absence, each once, in their order. */
function absentDays(row: PayrollRow, id: AbsenceId): AbsentDay[] {
  const isOf = (what: string) => (id === 'krank' ? what === 'krank' : /urlaub$/i.test(what));
  const dates = [...new Set(row.days.filter(({ what }) => isOf(what)).map(({ date }) => date))];
  return dates.sort().map((date) => {
    const entries = row.days.filter((entry) => entry.date === date);
    const own = entries.filter(({ what }) => isDayMark(what) && isOf(what));
    const halves = own.reduce((sum, { what }) => sum + (what === 'halberUrlaub' ? 1 : 2), 0);
    return {
      date,
      halves: Math.min(2, halves),
      hours: own.reduce((sum, { hours }) => sum + (hundredths(hours) ?? 0), 0),
      complete: own.every(({ hours }) => (hundredths(hours) ?? 0) > 0),
      other: own.length < entries.length,
    };
  });
}

/** Weekends between two days of sickness the report says nothing about: "07.–08.11.". */
function gapsOf(dates: readonly IsoDate[]): string[] {
  return dates.flatMap((date, i) => {
    const next = dates[i + 1];
    if (next === undefined) return [];
    const from = Number(date.slice(8)) + 1;
    const between = dayNumber(next) - dayNumber(date) - 1;
    const free = Array.from(
      { length: between },
      (_, n): IsoDate => `${date.slice(0, 8)}${String(from + n).padStart(2, '0')}`,
    );
    if (between < 1 || between > 2 || date.slice(0, 7) !== next.slice(0, 7)) return [];
    if (!free.every(isWeekend)) return [];
    const [first = '', last = ''] = [free[0], free.at(-1)];
    return [first === last ? dayText(first) : `${dayText(first).slice(0, 3)}–${dayText(last)}`];
  });
}

/** One key per person over both tables: by name, by the row where a name says nothing or too much. */
function nameKeys(tables: readonly PayrollTable[]) {
  const twice = new Set(
    tables.flatMap(({ rows }) => {
      const names = rows.flatMap(({ name }) => (name === null ? [] : [folded(name)]));
      return names.filter((name, i) => names.indexOf(name) !== i);
    }),
  );
  return (table: PayrollTable, row: PayrollRow): string => {
    if (row.number !== null) return JSON.stringify(['person', 'number', row.number, row.name]);
    return row.name !== null && !twice.has(folded(row.name))
      ? JSON.stringify(['person', folded(row.name)])
      : JSON.stringify(['person', tables.indexOf(table), row.rowId, row.name]);
  };
}

/** Numbers the table gives to people of different names: one of them must be wrong. */
function numbersOfTwo(rows: readonly PayrollRow[]): ReadonlySet<string> {
  const names = new Map<string, string>();
  const twice = new Set<string>();
  for (const { number, name } of rows) {
    if (number === null) continue;
    const known = names.get(number);
    if (known !== undefined && known !== folded(name ?? '')) twice.add(number);
    names.set(number, folded(name ?? ''));
  }
  return twice;
}

/** A wage type by its name and kind, so a number typed for it holds in both tables. */
function wageKey(columns: readonly PayrollColumn[], column: PayrollColumn): string {
  const same = columns.filter(
    ({ label, kind }) => kind === column.kind && folded(label) === folded(column.label),
  );
  return JSON.stringify(['wage', column.kind, folded(column.label), same.indexOf(column)]);
}

/** Collects the numbers the lines need, with a box for each the report does not give. */
function numberBook(format: PayrollFormat, entries: PayrollEntries, blocking: string[]) {
  const ranges = format.numbers;
  const boxes: PayrollNumber[] = [];
  interface Found {
    number: string | undefined;
    name: string;
    person: boolean;
    typed: boolean;
  }
  const found = new Map<string, Found>();
  const need = (
    key: string,
    name: string,
    given: string | null,
    kind: { label: string; ranges: readonly NumberRange[]; person: boolean; twice?: boolean },
  ) => {
    if (found.has(key)) return;
    const reported = kind.twice === true ? undefined : within(given, kind.ranges);
    const typed = entries.numbers[key] ?? '';
    const number = reported ?? within(typed, kind.ranges);
    found.set(key, { number, name, person: kind.person, typed: reported === undefined });
    if (reported !== undefined) return;
    const range = rangeText(kind.ranges);
    boxes.push({
      key,
      label: `${kind.label} für ${name}`,
      value: typed,
      help:
        given === null
          ? 'steht nicht in der Meldung'
          : kind.twice === true
            ? `in der Meldung steht „${shortened(given, 40)}“ auch bei einer anderen Person`
            : `in der Meldung steht „${shortened(given, 40)}“, das Programm nimmt ${range}`,
      ...(typed.trim() !== '' && number === undefined ? { problem: `Bitte ${range}.` } : {}),
    });
  };
  const numbers = {
    boxes,
    person: (key: string, name: string, given: string | null, twice: boolean) =>
      need(key, name, given, {
        label: 'Personalnummer',
        ranges: [ranges.person],
        person: true,
        twice,
      }),
    wage: (key: string, column: PayrollColumn) =>
      need(key, column.label, column.number, {
        label: 'Lohnart',
        ranges: ranges.wage,
        person: false,
      }),
    /** Hours per day of sickness of somebody with a salary, in hundredths; 0 while they are unknown. */
    hours: (person: string, name: string, days: readonly AbsentDay[], { title }: PayrollFormat) => {
      const open = days.some(({ date, hours, other }) => hours === 0 && !other && !isWeekend(date));
      if (!open) return 0;
      const key = JSON.stringify(['hours', person]);
      const typed = entries.numbers[key] ?? '';
      const hours = hundredths(typed.trim().replace(',', '.')) ?? 0;
      const fits = hours > 0 && hours <= MAX_HOURS_A_DAY;
      boxes.push({
        key,
        label: `Stunden je Krankheitstag für ${name}`,
        value: typed,
        help: `${title} verlangt sie auch bei Gehalt; leer: Die Tage bleiben weg und stehen unten.`,
        ...(typed.trim() !== '' && !fits ? { problem: 'Bitte 0,01 bis 24.' } : {}),
      });
      return fits ? hours : 0;
    },
  };
  /** The numbers by their keys; what is missing or given twice blocks the file. */
  const resolve = (): Map<string, string> => {
    const people = new Map<string, Found>();
    for (const one of found.values()) {
      const { number, name, person, typed } = one;
      if (number === undefined) {
        blocking.push(
          `${person ? 'Personalnummer' : 'Lohnart'} für ${name} fehlt (${rangeText(person ? [ranges.person] : ranges.wage)}).`,
        );
        continue;
      }
      if (!person) continue;
      const other = people.get(number);
      // Given by both tables under two spellings of a name, it is one person.
      if (other && folded(other.name) !== folded(name) && (typed || other.typed)) {
        blocking.push(`Personalnummer ${number} steht bei ${other.name} und bei ${name}.`);
      }
      people.set(number, one);
    }
    return new Map([...found].map(([key, { number }]) => [key, number ?? '']));
  };
  return { ranges, numbers, resolve };
}
