// Files with content nobody would type: every field of a real form holds something odd (a word where
// a date belongs, a list where a text belongs, names of JavaScript's own properties, the last day of
// the year 9999 …), and single places of a file or a form definition are replaced, dropped, doubled
// or swapped. Sealed again like the files in praeparierteDateien.ts; seeded, all data invented.
import { fieldsById } from '../../src/logic/form';
import { SHA256_HEX } from '../../src/logic/hash';
import { mergeHashOf } from '../../src/logic/mergeRecord';
import type {
  FieldDefinition,
  FieldValue,
  FormDefinition,
  Questionnaire,
} from '../../src/logic/model';
import { maxRowsOf } from '../../src/logic/normalize';
import { optionsOf } from '../../src/logic/options';
import { MAX_PAYROLL_COLUMNS, MAX_PAYROLL_ENTRIES } from '../../src/logic/payrollTable';
import { contentHashOf, fieldHashesOf, strokesHashOf } from '../../src/logic/seal';
import { emptyCrafted, type Crafted } from './praeparierteDateien';

type Random = () => number;
const pick = <T>(random: Random, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)] as T;

/** Single values that are no answer to anything. */
const ODD_TEXTS: readonly string[] = [
  '',
  ' ',
  'x',
  '0',
  '-0',
  '-1',
  '1e309',
  'NaN',
  'Infinity',
  '0.5',
  '.',
  '-',
  ',',
  '9'.repeat(400),
  `0.${'0'.repeat(400)}1`,
  '0000-01-01',
  '0001-01-01',
  '1899-12-31',
  '2026-02-30',
  '2028-02-29',
  '9999-12-31',
  '99999-12-31',
  '9999-12',
  '0000-00',
  '2026-13',
  'constructor',
  'toString',
  '__proto__',
  'hasOwnProperty',
  'rowId',
  'DE',
  'DE00000000000000000000',
  'XX99ABCDEFGHIJKLMNOPQRSTUVWXYZ0123',
  '$& $1 $` $$',
  '{familienname}',
  '</script><b>',
  '\u0000\u0007\u2028\u2029',
  '\u202E\u200F\uFEFF',
  'e\u0301\u0302\u0303',
  '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}',
  '\u{10FFFF}',
  '\n\n\n',
];
const ODD_VALUES: readonly FieldValue[] = [
  ...ODD_TEXTS,
  true,
  false,
  [],
  {},
  [null],
  [[]],
  [{}],
  [true, 'x', null],
  ['constructor', 'x', 'x'],
  [[[['x']]]],
  { x: { x: { x: 'x' } } },
  [{ rowId: 'constructor' }, { rowId: 'constructor' }],
  { length: 'x' },
  ['2026-11-03:x', '9999-12-31:', ':', '2026-02-30:a'],
];

/**
 * An answer that may open the next questions (yes, no, an option, a plausible day), so the odd ones
 * reach fields behind a condition, too.
 */
function openingAnswer(random: Random, field: FieldDefinition): FieldValue {
  const options = optionsOf(field);
  switch (field.type) {
    case 'boolean':
      return random() < 0.7;
    case 'choice':
      return options.length > 0 ? pick(random, options).id : 'x';
    case 'multiChoice':
      return options.filter(() => random() < 0.5).map((option) => option.id);
    case 'date':
      return pick(random, ['1960-03-01', '1990-05-17', '2010-02-28', '2026-11-02', '2027-01-31']);
    case 'money':
    case 'number':
      return pick(random, ['0', '1', '20', '603.00', '2450.00', '99999999']);
    default:
      return pick(random, ODD_TEXTS);
  }
}

/** A payroll table with `people` rows, as many columns and calendar entries as it may hold. */
function payroll(people: number, entries: number): FieldValue {
  const columns = Array.from({ length: MAX_PAYROLL_COLUMNS }, (_, i) => ({
    id: `c${i + 1}`,
    kind: i % 2 === 0 ? 'stunden' : 'betrag',
    number: String(1000 + i),
    label: `Lohnart ${i + 1}`,
  }));
  const days = Array.from(
    { length: entries },
    (_, i) => `2026-11-${String(1 + (i % 30)).padStart(2, '0')}:c${1 + 2 * (i % 9)}:1.00`,
  );
  const cells = Object.fromEntries(columns.map(({ id }) => [id, '99999999.99']));
  return {
    columns,
    rows: Array.from({ length: people }, (_, i) => ({
      rowId: `r${i + 1}`,
      number: String(i + 1),
      name: `Muster ${i + 1}`,
      leaves: false,
      cells,
      rates: cells,
      before: cells,
      days: i % 2 === 0 ? days : [],
    })),
  } as unknown as FieldValue;
}

function oddPayroll(random: Random): FieldValue {
  const odd = () => pick(random, [...ODD_VALUES, ...ODD_TEXTS, '1.00']);
  const one = (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, odd()]));
  const row = () => ({
    ...one(['rowId', 'number', 'name', 'leaves', 'cells', 'rates', 'before', 'days']),
    ...(random() < 0.6 ? { name: 'Muster', cells: one(['c1', 'urlaub', 'c99']) } : {}),
    ...(random() < 0.6 ? { days: [odd(), '2026-11-03:c1:8.00', '2026-13-99:krank'] } : {}),
  });
  return {
    columns: [{ id: 'c1', kind: 'stunden', number: null, label: 'Lohn' }, one(['id', 'kind'])],
    rows: [row(), row(), odd()],
  } as unknown as FieldValue;
}

function oddAnswer(random: Random, field: FieldDefinition): FieldValue {
  if (field.type === 'payrollTable' && random() < 0.8) return oddPayroll(random);
  if (field.type === 'repeatGroup' && random() < 0.8) {
    return Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i) => ({
      rowId: `r${i + 1}`,
      ...Object.fromEntries(
        (field.columns ?? []).map((column) => [column.id, oddAnswer(random, column)]),
      ),
    }));
  }
  const conditions = field.type === 'boolean' || field.type === 'choice';
  return random() < (conditions ? 0.85 : 0.4)
    ? openingAnswer(random, field)
    : pick(random, ODD_VALUES);
}

/** Every field of the form answered oddly, roles without fields included. */
export function oddFile(form: FormDefinition, random: Random): Crafted {
  const data: Crafted['data'] = Object.fromEntries(form.roles.map((role) => [role.id, {}]));
  for (const field of fieldsById(form).values()) {
    const own = data[field.role];
    if (own) own[field.id] = oddAnswer(random, field);
  }
  return { ...emptyCrafted(), form, data, typedName: pick(random, ODD_TEXTS) };
}

/**
 * Every answer opens the next questions where it can, and every table holds as many rows as the form
 * takes or as given, every other one empty.
 */
export function fullTables(
  form: FormDefinition,
  random: Random,
  rowsOf: (table: FieldDefinition) => number = maxRowsOf,
): Crafted {
  const file = oddFile(form, random);
  for (const field of fieldsById(form).values()) {
    const own = file.data[field.role];
    if (!own) continue;
    if (field.type === 'boolean') own[field.id] = true;
    if (field.type === 'payrollTable') own[field.id] = payroll(rowsOf(field), MAX_PAYROLL_ENTRIES);
    if (field.type !== 'repeatGroup') continue;
    const filled = Object.fromEntries(
      (field.columns ?? []).map((column) => [column.id, openingAnswer(random, column)]),
    );
    own[field.id] = Array.from({ length: rowsOf(field) }, (_, i) =>
      i % 2 === 0 ? { rowId: `r${i + 1}`, ...filled } : {},
    );
  }
  return file;
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const ODD_JSON: readonly Json[] = [
  ...ODD_TEXTS,
  0,
  -1,
  1.5,
  1e21,
  true,
  false,
  null,
  [],
  {},
  [null],
  [[], {}],
  { x: null },
];

/** Every place of a JSON value that can be changed: its parent and its key there. */
function places(value: Json): { parent: Json[] | { [key: string]: Json }; key: string | number }[] {
  const found: ReturnType<typeof places> = [];
  const visit = (node: Json) => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        found.push({ parent: node, key: i });
        visit(child);
      });
    } else if (typeof node === 'object' && node !== null) {
      for (const [key, child] of Object.entries(node)) {
        found.push({ parent: node, key });
        visit(child);
      }
    }
  };
  visit(value);
  return found;
}

/**
 * A copy with one place replaced, dropped, doubled or swapped with another; `within` picks what of it
 * may be hit (all of it otherwise).
 */
export function damaged<T>(
  original: T,
  random: Random,
  within: (copy: T) => unknown = (copy) => copy,
): { value: T; what: string } {
  const value = structuredClone(original);
  const all = places(within(value) as Json);
  const { parent, key } = pick(random, all);
  const at = parent as Record<string | number, Json>;
  const where = `${String(key)} (${JSON.stringify(at[key])?.slice(0, 40) ?? ''})`;
  const how = pick(random, ['replaced', 'dropped', 'doubled', 'swapped'] as const);
  if (how === 'dropped') {
    if (Array.isArray(parent)) parent.splice(key as number, 1);
    else Reflect.deleteProperty(at, key);
  } else if (how === 'doubled' && Array.isArray(parent)) {
    parent.push(structuredClone(at[key] as Json));
  } else if (how === 'swapped') {
    // With a place of the same name, so the kind of value often fits and the meaning does not.
    const others = all.filter((place) => place.key === key || Array.isArray(place.parent));
    const other = pick(random, others);
    const from = (other.parent as Record<string | number, Json>)[other.key] ?? null;
    at[key] = structuredClone(from);
  } else {
    at[key] = structuredClone(pick(random, ODD_JSON));
  }
  return { value, what: `${where} ${how}` };
}

/**
 * The answers, signatures and receipts of a file: damaged there it is still a file, while nearly every
 * other place is one the decoder refuses.
 */
export function contents({ parts, receipts, mergeRecord }: Questionnaire): unknown {
  return [
    Object.values(parts)
      .flat()
      .map(({ data, preset, deferred, acknowledged, seal }) => [
        data,
        preset ?? {},
        deferred ?? [],
        acknowledged ?? [],
        seal ? [seal.payload.systemNote, seal.payload.receivedParts, seal.payload.signature] : [],
      ]),
    receipts,
    mergeRecord ?? {},
  ];
}

/**
 * Seals a damaged file anew, as somebody who prepares one would: every hash is computed again and what
 * names an old one names the new one. What is too damaged to be sealed stays as it is.
 */
export function resealed(questionnaire: Questionnaire): Questionnaire {
  let text = JSON.stringify(questionnaire);
  const parts = () => Object.values((JSON.parse(text) as Questionnaire).parts).flat();
  const count = parts().length;
  try {
    // A part's hash changes with those it names, also of a role that comes later: a few rounds.
    for (let i = 0; i < 4 * count; i += 1) {
      const part = parts()[i % count];
      if (!part?.seal) continue;
      const { payload, contentHash } = part.seal;
      const fieldHashes = fieldHashesOf(payload.nonce, part.data);
      const signature =
        payload.signature?.method === 'drawn' && part.signatureStrokes !== undefined
          ? { ...payload.signature, strokesHash: strokesHashOf(part.signatureStrokes) }
          : payload.signature;
      const sealed = { ...payload, fieldHashes, ...(signature ? { signature } : {}) };
      const fresh = contentHashOf(sealed);
      const at = JSON.stringify(part);
      const now = JSON.stringify({ ...part, seal: { payload: sealed, contentHash: fresh } });
      text = text.replace(at, () => now);
      if (SHA256_HEX.test(contentHash)) text = text.replaceAll(contentHash, fresh);
    }
    const result = JSON.parse(text) as Questionnaire;
    return result.mergeRecord ? { ...result, mergeHash: mergeHashOf(result) } : result;
  } catch {
    return questionnaire;
  }
}
