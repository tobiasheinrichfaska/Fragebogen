// Invented answers as a person types, picks or taps them, for any field: good ones the form must take
// and wrong ones it must refuse with the true reason. What is good follows from the form alone
// (limits, options, order of the dates).
import { entryText, monthWeeks, calendarEntries } from '../../src/logic/calendar';
import { formatGermanDate } from '../../src/logic/dates';
import { editValue } from '../../src/logic/display';
import { initialInput, pageColumns } from '../../src/logic/interview';
import type {
  ChoiceOption,
  FieldDefinition,
  FieldValue,
  FormDefinition,
} from '../../src/logic/model';
import { optionsOf, suggestionsOf } from '../../src/logic/options';
import { isTextLike } from '../../src/ui/fieldKinds';
import { candidates } from '../support/sampleAnswers';
import { holds, reader, type Data } from './orakel';
import type { Dice } from './zufall';

export interface Entry {
  raw: unknown;
  /** Must the app take it? `maybe`: it may refuse, but only with a true reason. */
  good: 'yes' | 'no' | 'maybe';
  /** The reason a refusal has to name. */
  reason?: RegExp;
}

export interface Asked {
  definition: FormDefinition;
  field: FieldDefinition;
  data: Data;
  today: string;
  /** The options offered for a choice now. */
  options?: readonly ChoiceOption[];
  /** Only days for which this version of the form is made. */
  inPeriod?: boolean;
  /** A further page of a table. */
  page?: string | undefined;
  /** The person means to finish: no required cell is left open. */
  whole?: boolean;
}

const yes = (raw: unknown): Entry => ({ raw, good: 'yes' });
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Days a person may enter here: within the field's limits and on the right side of the other date. */
function goodDays({ definition, field, data, today, inPeriod }: Asked, d: Dice): string[] {
  const bound = (b: string | undefined) => (b === 'today' ? today : b);
  const read = reader(definition, field.role, data);
  const day = (id: string | undefined) => {
    const value = id === undefined ? null : read(id);
    return typeof value === 'string' ? value : undefined;
  };
  const from = [bound(field.minDate), day(field.notBefore)].filter((x) => x !== undefined);
  const to = [bound(field.maxDate), day(field.notAfter)].filter((x) => x !== undefined);
  const born = /geb|birth/i.test(field.id);
  const usual = born
    ? ['1990-05-17', '1959-11-02', '2010-06-15', '1961-01-01', '2004-02-29', '1958-03-31']
    : ['2026-11-01', '2026-12-31', '2026-11-16', '2027-01-01', '2026-02-28', '2027-06-30'];
  const others = [
    ...from.flatMap((x) => [x, addDays(x, 1), addDays(x, 200)]),
    ...to.flatMap((x) => [x, addDays(x, -1)]),
  ];
  const { from: first = '', until = '9999' } = (inPeriod && definition.validity) || {};
  return [...d.mixed(usual), ...d.mixed(others)].filter(
    (x) => from.every((f) => x >= f) && to.every((t) => x <= t) && x >= first && x <= until,
  );
}

function goodNumbers(field: FieldDefinition, d: Dice): string[] {
  const { min = 0, max = 99, step } = field;
  const plain = [1, 2, 8, 20, 21, 40].filter((n) => n >= min && n <= max);
  const inStep = (n: number) => step === undefined || Number.isInteger((n - min) / step);
  const list = [...d.mixed(plain), min, max].filter(inStep).map(String);
  return (field.decimals ?? 0) > 0 && step === undefined && max > min + 1
    ? [...list, `${Math.ceil(min)},5`]
    : list;
}

function goodText(asked: Asked, d: Dice): string[] {
  const { field, definition, data } = asked;
  if (field.textFormat !== undefined) {
    return candidates(definition, field, 'first', data).filter((x) => typeof x === 'string');
  }
  const listed = d.mixed(suggestionsOf(field)).slice(0, 3);
  const words = ['Muster', 'Erika  Maria', 'Łukasz Østergaard', "d'Angelo", 'Am Weg 5', 'nein'];
  const long = 'Langer Text '
    .repeat(40)
    .slice(0, field.maxLength ?? 200)
    .trim();
  return [
    ...listed.map((option) => option.label),
    ...d.mixed([...words, long, ...(field.multiline ? ['Zeile 1\n\nZeile 2'] : [])]),
  ].filter((text) => field.maxLength === undefined || [...text].length <= field.maxLength);
}

/** Good answers, in the order they are tried. */
export function goodEntries(asked: Asked, d: Dice): Entry[] {
  const { field, definition, data } = asked;
  const options = asked.options ?? optionsOf(field);
  switch (field.type) {
    case 'choice': {
      const some =
        field.optionsFrom === undefined ? d.mixed(options) : d.mixed(options).slice(0, 3);
      return some.map((o) => yes(field.optionsFrom === undefined ? o.id : o.label));
    }
    case 'multiChoice': {
      const alone = options.filter((o) => o.exclusive).map((o) => [o.id]);
      const free = d.mixed(options.filter((o) => !o.exclusive)).map((o) => o.id);
      const some = free.slice(0, 1 + d.int(free.length));
      const list = [
        ...(some.length > 0 ? [some] : []),
        ...free.slice(0, 1).map((x) => [x]),
        ...alone,
      ];
      return (d.chance(20) ? [...list].reverse() : list).map(yes);
    }
    case 'boolean':
      return d.mixed([false, true]).map(yes);
    case 'date':
      return goodDays(asked, d).map((day) => yes(formatGermanDate(day)));
    case 'month':
      return d.mixed(['11.2026', '10.2026', '12.2026', '1.2027']).map(yes);
    case 'money':
      return d.mixed(['1000', '3.200,50', '603', '633', '450', '325', '6500', '12,30']).map(yes);
    case 'number':
      return goodNumbers(field, d).map(yes);
    case 'text':
      return goodText(asked, d).map(yes);
    case 'calendar':
      return [];
    case 'payrollTable':
      return [payroll(asked, d)];
    case 'repeatGroup':
      return [0, 1].map(() => table(asked, d));
    default:
      return candidates(definition, field, 'first', data).map(yes);
  }
}

/** Something wrong or unusual, with the reason the refusal must name. */
export function oddEntries({ field, today }: Asked): Entry[] {
  const no = (raw: unknown, reason: RegExp): Entry => ({ raw, good: 'no', reason });
  const list: Entry[] = [];
  if (field.type === 'date') {
    list.push(no('31.02.2026', /gibt es nicht/));
    if (field.maxDate === 'today')
      list.push(no(formatGermanDate(addDays(today, 1)), /spätestens|zu spät/));
    // A year of two digits means the same day as four, or is asked for again (CLAUDE.md, TTMMJJ).
    list.push({ raw: '17,05,1990', good: 'maybe' }, { raw: '01.01.2026', good: 'maybe' });
  }
  if (field.type === 'month') list.push(no('13.2026', /Monat|MM/));
  if (field.type === 'money') list.push(no('0.500', /Betrag|Zahl/), no('abc', /Betrag|Zahl/));
  if (field.type === 'number') {
    list.push(no('viel', /Zahl/));
    if (field.max !== undefined)
      list.push(no(String(field.max + 1), /Höchstens|Schritten|zu groß/));
    if (field.signed !== true) list.push(no('-1', /negative|Mindestens/));
  }
  if (field.type === 'text' && field.maxLength !== undefined && field.textFormat === undefined) {
    list.push(no('x'.repeat(field.maxLength + 1), new RegExp(`${field.maxLength} Zeichen`)));
  }
  if (field.type === 'iban') list.push(no('DE88370400440532013000', /Prüf|IBAN/));
  if (field.type === 'svNumber') list.push(no('65170590M521', /Prüf|Versicherungsnummer/));
  if (field.type === 'taxId') list.push(no('86095742710', /Prüf|Identifikationsnummer|Steuer-ID/));
  if (field.optionsFrom !== undefined) list.push(no('Phantasieland', /Liste|Auswahl/));
  return list;
}

type Cells = Record<string, unknown>;

/** The rows as the table's step shows them: typed text for the text columns, the value otherwise. */
export function typedRows(field: FieldDefinition, value: FieldValue | undefined): Cells[] {
  return (Array.isArray(value) ? value : []).map((row) => {
    const cells = row as unknown as Record<string, FieldValue>;
    return {
      rowId: cells.rowId,
      ...Object.fromEntries(
        (field.columns ?? []).map((c) => {
          const cell = isTextLike(c) ? editValue(c, cells[c.id]) : (cells[c.id] ?? null);
          return [c.id, cell === '' ? null : cell];
        }),
      ),
    };
  });
}

/** Taps in the month shown: a few days, or — after the month was changed — on top of the old ones. */
function taps(field: FieldDefinition, held: unknown, data: Data, d: Dice): Entry {
  const month = field.monthFrom === undefined ? undefined : data[field.monthFrom];
  const days =
    typeof month === 'string' && month.length === 7
      ? monthWeeks(month).flatMap((week) => week.filter((day) => day !== null))
      : [];
  const marks = optionsOf(field).map((o) => o.id);
  const before = calendarEntries(held);
  const moved = before.some((entry) => !days.includes(entry.date));
  const some = d.chance(moved ? 50 : 15) ? days : d.mixed(days).slice(0, 1 + d.int(9));
  const entries = [
    ...before.filter((entry) => !some.includes(entry.date)),
    ...some.map((date) => ({ date, mark: d.one(marks) ?? '' })),
  ];
  // A month has at most 31 days; more marks can only stem from another month.
  return {
    raw: entries.length === 0 ? null : entries.map(entryText),
    good: entries.length > 31 ? 'maybe' : 'yes',
    reason: /mehr Tage|zu viele|höchstens/i,
  };
}

/** The table after some work on it: rows added, changed or taken out, on the page's columns. */
export function table({ definition, field, data, today, page, whole }: Asked, d: Dice): Entry {
  let rows = typedRows(field, data[field.id]);
  let odd: RegExp | undefined;
  const columns = pageColumns(field, page);
  const fill = (row: Cells, sparse: boolean) => {
    for (const column of columns) {
      // Stored cells decide what a row asks for; typed text of a choice is its id here.
      if (column.showIf && !holds(column.showIf, (id) => (row[id] as FieldValue) ?? null)) {
        row[column.id] = null;
        continue;
      }
      if (column.carryFrom !== undefined) continue;
      if (column.type === 'calendar') {
        const tapped = taps(column, row[column.id], data, d);
        if (tapped.good === 'maybe') odd = tapped.reason;
        row[column.id] = tapped.raw;
        continue;
      }
      if (sparse && d.chance(!column.required ? 40 : whole ? 0 : 8)) continue;
      const asked: Asked = { definition, field: column, data: row as Data, today };
      const entry = goodEntries(asked, d)[0];
      if (entry) row[column.id] = entry.raw;
    }
    return row;
  };
  if (page === undefined) {
    if (rows.length > 1 && d.chance(25)) rows = rows.filter((_, i) => i !== 0);
    if (rows.length > 0 && (whole || d.chance(60))) {
      const at = d.int(rows.length);
      rows = rows.map((row, i) => (i === at || whole ? fill({ ...row }, true) : row));
    }
    const add = rows.length === 0 ? 1 + d.int(2) : d.int(2);
    for (let i = 0; i < add; i++) {
      const last = Math.max(0, ...rows.map((row) => Number(String(row.rowId).slice(1))));
      rows = [...rows, fill({ rowId: `r${last + 1}` }, true)];
    }
  } else {
    rows = rows.map((row) => fill({ ...row }, true));
  }
  return odd ? { raw: rows, good: 'maybe', reason: odd } : yes(rows);
}

const AMOUNTS = ['1.500,00', '2400', '12,5', '0', '99999,99'];
const HOURS = ['8', '7,5', '0,25', '24'];

/** The payroll table after some work on it: people come and go, a column more, hours or a calendar. */
function payroll({ definition, field, data }: Asked, d: Dice): Entry {
  const held = data[field.id] ?? (field.supplements ? data[field.supplements] : null) ?? null;
  const from = held as unknown as { columns: Cells[]; rows: Cells[] } | null;
  const columns: Cells[] =
    from && from.columns.length > 0
      ? [...from.columns]
      : [
          { id: 'c1', kind: 'gehalt', number: '2000', label: 'Gehalt' },
          { id: 'c2', kind: 'stunden', number: null, label: 'Stundenlohn' },
        ];
  if (d.chance(30) && columns.length < 15) {
    const last = Math.max(
      0,
      ...columns.map(({ id }) => Number(/^c(\d+)$/.exec(String(id))?.[1] ?? 0)),
    );
    const kind = d.one(['betrag', 'zuschlag', 'anzahl', 'tage']) ?? 'betrag';
    columns.push({ id: `c${last + 1}`, kind, number: null, label: `Zusatz ${last + 1}` });
  }
  const of = (...kinds: string[]) => columns.filter((c) => kinds.includes(String(c.kind)));
  const month = field.monthFrom === undefined ? undefined : data[field.monthFrom];
  const day = (n: number) =>
    `${typeof month === 'string' ? month : '2026-11'}-${String(n).padStart(2, '0')}`;
  const worked = (row: Cells): Cells => {
    const hourly = of('stunden', 'zuschlag');
    const cells: Cells = {};
    for (const column of of('gehalt', 'betrag', 'tage', 'anzahl')) {
      if (d.chance(60)) cells[String(column.id)] = d.one(AMOUNTS.slice(2, 4)) ?? '1';
    }
    const base = { ...row, before: row.before ?? {}, leaves: d.chance(15) };
    const rates = Object.fromEntries(of('stunden').map((c) => [String(c.id), '14,50']));
    if (d.chance(50)) {
      for (const column of hourly) cells[String(column.id)] = d.one(HOURS) ?? '1';
      return { ...base, rates, days: [], cells: { ...cells, urlaub: '1,5' } };
    }
    const kinds = [...hourly.map(({ id }) => String(id)), 'urlaub', 'halberUrlaub', 'krank'];
    const days = Array.from({ length: 1 + d.int(6) }, (_, i) => {
      const what = d.one(kinds) ?? 'urlaub';
      const mark = ['urlaub', 'halberUrlaub', 'krank'].includes(what);
      return `${day(1 + i * 3)}:${what}${mark && d.chance(50) ? '' : `:${d.one(HOURS) ?? '1'}`}`;
    });
    return { ...base, rates, cells, days };
  };
  let rows = (from?.rows ?? []).map((row) => (d.chance(60) ? worked(row) : row));
  if (rows.length > 1 && d.chance(25)) rows = rows.slice(1);
  if (rows.length === 0 || d.chance(40)) {
    const last = Math.max(0, ...rows.map(({ rowId }) => Number(String(rowId).slice(1))));
    const name = d.one(['Erika Musterfrau', 'Łukasz Østergaard', "d'Angelo"]) ?? 'x';
    rows = [...rows, worked({ rowId: `r${last + 1}`, number: d.chance(50) ? '33' : null, name })];
  }
  return { raw: { columns, rows }, good: definition.id === '' ? 'maybe' : 'yes' };
}

/** What the question's box or table holds before anyone touches it, as "Weiter" stores it. */
export function untouched({ definition, field, data, today }: Asked): unknown {
  if (field.type === 'repeatGroup') {
    const rows = typedRows(field, data[field.id]);
    return rows.length === 0 ? null : rows;
  }
  if (!isTextLike(field)) return data[field.id] ?? null;
  const { text } = initialInput(definition, field, data, today);
  return text.trim() === '' ? null : text;
}
