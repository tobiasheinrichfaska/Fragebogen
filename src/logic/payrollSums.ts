// What a payroll table comes to: the sum of each wage type and the gross of everybody, to compare with
// the payroll program (Tobias 2026-12-26). Only amounts the report itself gives; what has none is
// named, never guessed. Exact: hundredths of hours and cents as whole numbers.
import { germanNumber, money } from './germanNumbers';
import {
  ABSENCE_IDS,
  ABSENCE_LABELS,
  cellOf,
  cellText,
  columnTitle,
  daysWithoutHours,
  holdsHours,
  isLostKind,
  isSalaried,
  unitOf,
  usualRate,
  withUnit,
  type AbsenceId,
  type PayrollColumn,
  type PayrollRow,
  type PayrollTable,
} from './payrollTable';

export interface PayrollSum {
  key: string;
  /** "Stundenlohn (1000)", "Urlaub". */
  title: string;
  /** "12,00 Std."; '' where the amount says it all. */
  quantity: string;
  /** "174,00 €"; '' where nobody has one. */
  amount: string;
}

export interface PayrollSums {
  lines: PayrollSum[];
  /** Of all people; '' while there is no amount at all. */
  gross: string;
  /** By row id, for people with an amount. */
  grossOf: ReadonlyMap<string, string>;
  /** What stands in the table without an amount: "Nachtzuschlag (1100) 2,00 Std.". */
  open: string[];
}

/** Hundredths of a stored number; undefined for text of a file that is none. */
function hundredths(value: string | null | undefined): bigint | undefined {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value ?? '');
  return match ? BigInt((match[1] ?? '') + (match[2] ?? '').padEnd(2, '0')) : undefined;
}
const fixed = (sum: bigint): string => {
  const digits = sum.toString().padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
};
/** Half a cent up, like every payroll. */
const rounded = (value: bigint, by: bigint): bigint => (value + by / 2n) / by;

/** The one hourly rate a surcharge rests on; undefined with several, none or a salary beside it. */
function hourlyRate(columns: readonly PayrollColumn[], row: PayrollRow): bigint | undefined {
  if (isSalaried(columns, row)) return undefined;
  const rates = new Set(
    columns.flatMap(({ id, kind }) =>
      kind === 'stunden' ? (hundredths(row.rates[id]) ?? []) : [],
    ),
  );
  return rates.size === 1 ? [...rates][0] : undefined;
}

/**
 * The share a surcharge names itself, in hundredths of a percent: "Nachtzuschlag 12,5 %" → 1250. The
 * whole number or none: a part of it would give a wrong amount without a word.
 */
function surcharge(label: string): bigint | undefined {
  const found = [...label.matchAll(/([\d.,]+)\s*%/g)];
  const share = found.length === 1 ? hundredths(found[0]?.[1]?.replace(',', '.')) : undefined;
  // More than the wage itself is no surcharge on top of it ("Überstunden 125 %").
  return share !== undefined && share > 0n && share <= 10_000n ? share : undefined;
}

/** What a cell comes to in cents; undefined where the report gives no amount. */
function centsOf(
  columns: readonly PayrollColumn[],
  row: PayrollRow,
  column: PayrollColumn,
  value: bigint,
): bigint | undefined {
  if (column.kind === 'gehalt' || column.kind === 'betrag') return value;
  if (column.kind === 'tage' || column.kind === 'anzahl') return undefined;
  if (column.kind === 'stunden') {
    const rate = hundredths(row.rates[column.id]);
    return rate === undefined ? undefined : rounded(value * rate, 100n);
  }
  if (isLostKind(column.kind)) {
    // A salary goes on: hours beside it are no amount on top.
    if (isSalaried(columns, row)) return undefined;
    const lost = hundredths(row.rates[column.id] ?? usualRate(columns, row)?.rate);
    return lost === undefined ? undefined : rounded(value * lost, 100n);
  }
  const rate = hourlyRate(columns, row);
  const share = surcharge(column.label);
  return rate === undefined || share === undefined
    ? undefined
    : rounded(value * rate * share, 1_000_000n);
}

export function payrollSums({ columns, rows }: PayrollTable): PayrollSums {
  const people = new Map<string, bigint>();
  const lines: PayrollSum[] = [];
  const open: string[] = [];
  let gross: bigint | undefined;
  const add = (target: PayrollColumn | AbsenceId) => {
    let quantity: bigint | undefined;
    let amount: bigint | undefined;
    let without = 0n;
    let unpaid = 0n;
    for (const row of rows) {
      if (typeof target === 'string') {
        unpaid += hundredths(daysWithoutHours(columns, row, target)) ?? 0n;
      }
      const value = hundredths(cellOf(row, target).value);
      if (value === undefined) continue;
      quantity = (quantity ?? 0n) + value;
      if (typeof target === 'string') continue;
      const cents = centsOf(columns, row, target, value);
      if (cents === undefined) without += value;
      else {
        amount = (amount ?? 0n) + cents;
        people.set(row.rowId, (people.get(row.rowId) ?? 0n) + cents);
      }
    }
    if (quantity === undefined) return;
    if (amount !== undefined) gross = (gross ?? 0n) + amount;
    const counted = (sum: bigint) => {
      const text = fixed(sum);
      const hours = typeof target !== 'string' && holdsHours(target);
      return withUnit(hours ? germanNumber(text) : cellText(target, text), unitOf(target));
    };
    const title = typeof target === 'string' ? ABSENCE_LABELS[target] : columnTitle(target);
    const paid = typeof target !== 'string' && ['gehalt', 'betrag'].includes(target.kind);
    lines.push({
      key: typeof target === 'string' ? target : target.id,
      title,
      quantity: paid ? '' : counted(quantity),
      amount: amount === undefined ? '' : money(fixed(amount)),
    });
    if (typeof target !== 'string' && without > 0n) open.push(`${title} ${counted(without)}`);
    if (unpaid > 0n) open.push(`${title} ${counted(unpaid)} ohne Stunden`);
  };
  columns.filter(({ kind }) => !isLostKind(kind)).forEach(add);
  for (const id of ABSENCE_IDS) {
    add(id);
    columns
      .filter(({ kind }) => kind === (id === 'krank' ? 'krankheitslohn' : 'urlaubslohn'))
      .forEach(add);
  }
  return {
    lines,
    gross: gross === undefined ? '' : money(fixed(gross)),
    grossOf: new Map([...people].map(([id, sum]) => [id, money(fixed(sum))])),
    open,
  };
}

/** What the sums rest on, below them on screen and in the PDF. */
export function sumNotes({ open, gross }: PayrollSums): string[] {
  return [
    ...(gross === ''
      ? []
      : [
          'Gerechnet nur aus den Werten dieser Meldung: Stunden mal Stundensatz; Urlaub und Krankheit mit ihrem eigenen Satz, sonst mit dem Stundenlohn; Zuschläge mit dem Prozentsatz aus ihrer Bezeichnung. Durchschnitte und Werte, die nur im Lohnprogramm stehen, fehlen.',
        ]),
    ...(open.length === 0 ? [] : [`Ohne Betrag und deshalb nicht enthalten: ${open.join('; ')}.`]),
  ];
}
