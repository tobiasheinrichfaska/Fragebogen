// What looks wrong in a payroll table: shown to the employer while filling in and to the Kanzlei.
// Hints only – nothing here is refused, the month may really have been like that.
import { addMonths, formatGermanDate, isIsoMonth } from './dates';
import { germanNumber } from './germanNumbers';
import { firstNamed, shortLabel } from './issues';
import type { FieldDefinition, FieldId, FieldValue } from './model';
import {
  calendarSum,
  cellOf,
  cellText,
  columnTitle,
  hasValue,
  isHourly,
  isLostKind,
  isSalaried,
  personName,
  readPayroll,
  usualRate,
  type PayrollRow,
  type PayrollTable,
} from './payrollTable';

export interface PayrollHint {
  id: string;
  message: string;
  detail: string[];
  /** The questions it rests on, the table first. */
  fields: FieldId[];
}

/** The month a table is about: that of its month field, the one before for late values. */
export function payrollMonth(
  { monthFrom, supplements }: Pick<FieldDefinition, 'monthFrom' | 'supplements'>,
  valueOf: (id: FieldId) => FieldValue | undefined,
): string | undefined {
  const month = monthFrom === undefined ? undefined : valueOf(monthFrom);
  if (typeof month !== 'string' || !isIsoMonth(month)) return undefined;
  return supplements === undefined ? month : addMonths(month, -1);
}

const HOURS_OF_A_DAY = 24;

/** Days on which the hours worked and lost are more than a day has. */
function longDays({ columns }: PayrollTable, row: PayrollRow): string[] {
  // A surcharge lies within the hours worked and does not count again.
  const surcharges = new Set(columns.filter(({ kind }) => kind === 'zuschlag').map(({ id }) => id));
  const byDate = new Map<string, number>();
  for (const { date, what, hours } of row.days) {
    if (hours === null || surcharges.has(what)) continue;
    byDate.set(date, (byDate.get(date) ?? 0) + Math.round(Number(hours) * 100));
  }
  return [...byDate].flatMap(([date, sum]) =>
    sum > HOURS_OF_A_DAY * 100
      ? [`${formatGermanDate(date)}: ${germanNumber((sum / 100).toFixed(2))} Std.`]
      : [],
  );
}

/** Days with a whole day of holiday and sickness at once. */
function holidayAndSick(row: PayrollRow): string[] {
  const days = (whats: readonly string[]) =>
    new Set(row.days.filter(({ what }) => whats.includes(what)).map(({ date }) => date));
  const sick = days(['krank']);
  return [...days(['urlaub'])].filter((date) => sick.has(date)).map(formatGermanDate);
}

function hoursWithoutRate({ columns }: PayrollTable, row: PayrollRow): string[] {
  return columns.flatMap((column) => {
    const { value } = cellOf(row, column);
    if (value === null || row.rates[column.id] !== undefined) return [];
    const lost = isLostKind(column.kind);
    if (column.kind !== 'stunden' && !lost) return [];
    // Beside a salary the hours lost have their own hint.
    if (lost && (isSalaried(columns, row) || usualRate(columns, row))) return [];
    return [`${columnTitle(column)} ${cellText(column, value)} Std.`];
  });
}

/** Holidays or sickness of somebody paid by the hour without the hours lost. */
function absenceWithoutHours({ columns }: PayrollTable, row: PayrollRow): string[] {
  if (!isHourly(columns, row)) return [];
  return columns.flatMap((column) => {
    if (!isLostKind(column.kind)) return [];
    const absence = column.kind === 'urlaubslohn' ? 'urlaub' : 'krank';
    const days = cellOf(row, absence).value;
    if (days === null || Number(days) === 0) return [];
    // In the calendar each day has its own hours: a sum of some of them leaves out the others.
    const open = row.days.some(
      ({ what, hours }) =>
        hours === null && (absence === 'krank' ? what === 'krank' : what.endsWith('rlaub')),
    );
    const known = cellOf(row, column).value !== null;
    if (known && !(open && calendarSum(row, column) !== null)) return [];
    const count = `${cellText(absence, days)} ${days === '1.0' ? 'Tag' : 'Tage'}`;
    return [`${absence === 'krank' ? 'Krankheit' : 'Urlaub'} ${count}`];
  });
}

/** A salary of last month that is gone: easily deleted by mistake, and nobody would miss it. */
function salaryGone({ columns }: PayrollTable, row: PayrollRow): string[] {
  return columns.flatMap((column) => {
    const before = row.before[column.id];
    if (column.kind !== 'gehalt' || before === undefined || row.cells[column.id] !== undefined)
      return [];
    return [`${columnTitle(column)} ${cellText(column, before)}`];
  });
}

function lostHoursBesideSalary({ columns }: PayrollTable, row: PayrollRow): string[] {
  if (!isSalaried(columns, row)) return [];
  return columns.flatMap((column) =>
    isLostKind(column.kind) && cellOf(row, column).value !== null ? [column.label] : [],
  );
}

/** The hints of one table; `month` is the one its calendars show, `field` names it. */
export function payrollHints(
  field: Pick<FieldDefinition, 'id' | 'label' | 'monthFrom' | 'supplements'>,
  value: FieldValue | undefined,
  month: string | undefined,
): PayrollHint[] {
  const table = readPayroll(value);
  const hints: PayrollHint[] = [];
  const add = (id: string, message: string, detail: string[], fields: FieldId[] = [field.id]) => {
    if (detail.length === 0) return;
    hints.push({
      id: `${id}:${field.id}`,
      message: `„${shortLabel(field.label)}“: ${message}`,
      detail: firstNamed(detail),
      fields,
    });
  };
  /** One line per person something is to be said about. */
  const perPerson = (find: (row: PayrollRow) => string[]): string[] =>
    table.rows.flatMap((row, i) => {
      const found = find(row);
      return found.length === 0
        ? []
        : [`${shortLabel(personName(row, i))}: ${firstNamed(found).join(', ')}.`];
    });

  add(
    'payrollRate',
    'Es sind Stunden ohne Stundensatz eingetragen. Bitte den Satz ergänzen.',
    perPerson((row) => hoursWithoutRate(table, row)),
  );
  add(
    'payrollSalary',
    'Im Vormonat stand hier ein festes Gehalt, jetzt keines. Stimmt das?',
    perPerson((row) => salaryGone(table, row)),
  );
  add(
    'payrollLostHours',
    'Bei Stundenlohn braucht die Lohnabrechnung zu Urlaub und Krankheit auch die ausgefallenen Stunden.',
    perPerson((row) => absenceWithoutHours(table, row)),
  );
  add(
    'payrollLostSalary',
    'Bei festem Gehalt läuft das Gehalt bei Urlaub und Krankheit weiter. Bitte prüfen, ob die Stunden daneben gemeint sind.',
    perPerson((row) => lostHoursBesideSalary(table, row)),
  );
  add(
    'payrollEmpty',
    'Für diese Personen ist noch kein Wert eingetragen. Stimmt das für diesen Monat?',
    table.rows.flatMap((row, i) =>
      hasValue(row)
        ? []
        : [`${shortLabel(personName(row, i))}${row.leaves ? ' (scheidet aus)' : ''}.`],
    ),
  );
  add(
    'payrollDay',
    'An einem Tag stehen mehr als 24 Stunden.',
    perPerson((row) => longDays(table, row)),
  );
  add(
    'payrollBoth',
    'Am selben Tag stehen ein ganzer Urlaubstag und Krankheit. Durch Attest nachgewiesene Krankheitstage zählen nicht als Urlaub (§ 9 BUrlG).',
    perPerson(holidayAndSick),
  );
  if (month !== undefined) {
    add(
      'payrollOutside',
      'Im Kalender stehen Tage außerhalb des Monats.',
      perPerson((row) =>
        [...new Set(row.days.map(({ date }) => date))]
          .filter((date) => !date.startsWith(`${month}-`))
          .map(formatGermanDate),
      ),
      [field.id, ...(field.monthFrom === undefined ? [] : [field.monthFrom])],
    );
  }
  add('payrollTwice', 'Diese Person steht mehrmals in der Tabelle.', samePersons(table));
  return hints;
}

function samePersons({ rows }: PayrollTable): string[] {
  const count = new Map<string, { name: string; times: number }>();
  rows.forEach((row, i) => {
    const key = row.number ?? row.name?.toLocaleLowerCase('de-DE');
    if (key === undefined) return;
    const known = count.get(key);
    if (known) known.times++;
    else count.set(key, { name: shortLabel(personName(row, i)), times: 1 });
  });
  return [...count.values()].flatMap(({ name, times }) => (times > 1 ? [`${name}.`] : []));
}
