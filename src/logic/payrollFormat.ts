// How a payroll program takes the values of a month from a text file (config/monatswerte.local.json):
// the description it reads once and the order of the columns. The names are those of the program, so
// the file stays local like the mapping of the master data (exportMapping.ts); here are neutral slots.
import { Decoder, type DecodeIssue } from './decode';

/** What a column of a line may hold. */
export const PAYROLL_SLOTS = [
  'person',
  'day',
  'absence',
  'wage',
  'hours',
  'days',
  'value',
  'rate',
] as const;
export type PayrollSlot = (typeof PAYROLL_SLOTS)[number];

/** Smallest and largest number, inclusive. */
export type NumberRange = readonly [number, number];

export interface PayrollFormat {
  format: 'fragebogen.monatswerte';
  version: 1;
  /** Short name for file names, e.g. "LuG". */
  target: string;
  /** Name of the program as people know it. */
  title: string;
  /** Form id of the monthly report. */
  form: string;
  /** The file that explains the lines to the program, read there once. */
  description: { file: string; lines: string[] };
  /** The columns of a line in their order; "leer": always empty. */
  columns: (PayrollSlot | 'leer')[];
  /** The program's keys for a day of absence. */
  absence: { urlaub: string; krank: string };
  numbers: {
    advisor: NumberRange;
    client: NumberRange;
    person: NumberRange;
    /** A wage type lies in one of these. */
    wage: NumberRange[];
  };
  howTo: { once: string[]; monthly: string[] };
}

const FILE_NAME = /^[A-Za-z0-9_]{1,60}\.ini$/;
const ABSENCE_KEY = /^[A-Z0-9]{1,2}$/;

function decodeRange(d: Decoder, value: unknown, path: string): NumberRange | undefined {
  const both = d.array(value, path, (v, p) => d.integer(v, p, 1), 2);
  const [from, to] = both ?? [];
  if (from === undefined || to === undefined) return undefined;
  if (both?.length !== 2 || from > to) return d.report(path, 'expected [smallest, largest]');
  return [from, to];
}

/** Strict decoding of the local file; a build without it has `null`. */
export function parsePayrollFormat(
  raw: unknown,
): { ok: true; format: PayrollFormat } | { ok: false; issues: DecodeIssue[] } {
  const d = new Decoder();
  const o = d.object(raw, '$', [
    'format',
    'version',
    'target',
    'title',
    'form',
    'description',
    'columns',
    'absence',
    'numbers',
    'howTo',
  ]);
  if (!o) return { ok: false, issues: d.issues };
  const format = d.literal(o.format, '$.format', ['fragebogen.monatswerte'] as const);
  if (o.version !== 1) d.report('$.version', 'expected 1');
  const target = d.string(o.target, '$.target', /^[A-Za-z0-9]{1,20}$/);
  const title = d.string(o.title, '$.title');
  const form = d.string(o.form, '$.form');
  const texts = (value: unknown, path: string, min = 0) =>
    d.array(value, path, (v, p) => d.string(v, p), min);

  const described = d.object(o.description, '$.description', ['file', 'lines']);
  const file = described && d.string(described.file, '$.description.file', FILE_NAME);
  const lines = described && texts(described.lines, '$.description.lines', 1);

  const columns = d.array(
    o.columns,
    '$.columns',
    (v, p) => d.literal(v, p, [...PAYROLL_SLOTS, 'leer'] as const),
    1,
  );
  for (const slot of columns ? PAYROLL_SLOTS : []) {
    if (columns?.filter((column) => column === slot).length !== 1) {
      d.report('$.columns', `needs "${slot}" exactly once`);
    }
  }

  const keys = d.object(o.absence, '$.absence', ['urlaub', 'krank']);
  const urlaub = keys && d.string(keys.urlaub, '$.absence.urlaub', ABSENCE_KEY);
  const krank = keys && d.string(keys.krank, '$.absence.krank', ABSENCE_KEY);

  const n = d.object(o.numbers, '$.numbers', ['advisor', 'client', 'person', 'wage']);
  const advisor = n && decodeRange(d, n.advisor, '$.numbers.advisor');
  const client = n && decodeRange(d, n.client, '$.numbers.client');
  const person = n && decodeRange(d, n.person, '$.numbers.person');
  const wage = n && d.array(n.wage, '$.numbers.wage', (v, p) => decodeRange(d, v, p), 1);

  const how = d.object(o.howTo, '$.howTo', ['once', 'monthly']);
  const once = how && texts(how.once, '$.howTo.once');
  const monthly = how && texts(how.monthly, '$.howTo.monthly');

  if (
    d.issues.length > 0 ||
    !format ||
    !target ||
    !title ||
    !form ||
    !file ||
    !lines ||
    !columns ||
    !urlaub ||
    !krank ||
    !advisor ||
    !client ||
    !person ||
    !wage ||
    !once ||
    !monthly
  ) {
    return { ok: false, issues: d.issues };
  }
  return {
    ok: true,
    format: {
      format,
      version: 1,
      target,
      title,
      form,
      description: { file, lines },
      columns,
      absence: { urlaub, krank },
      numbers: { advisor, client, person, wage },
      howTo: { once, monthly },
    },
  };
}
