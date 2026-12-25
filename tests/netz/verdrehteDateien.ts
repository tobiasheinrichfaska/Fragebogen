// Files with content nobody would type: every field of a real form holds something odd (a word where
// a date belongs, a list where a text belongs, names of JavaScript's own properties, the last day of
// the year 9999 …), and single places of a file or a form definition are replaced, dropped, doubled
// or swapped. Sealed again like the files in praeparierteDateien.ts; seeded, all data invented.
import { fieldsById } from '../../src/logic/form';
import type { FieldDefinition, FieldValue, FormDefinition } from '../../src/logic/model';
import { optionsOf } from '../../src/logic/options';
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

function oddAnswer(random: Random, field: FieldDefinition): FieldValue {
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
 * Every answer opens the next questions where it can, and every table holds far more rows than the
 * form takes: `bytes` in all, every other one empty.
 */
export function overfullTables(form: FormDefinition, random: Random, bytes: number): Crafted {
  const file = oddFile(form, random);
  const fields = [...fieldsById(form).values()];
  const tables = fields.filter((field) => field.type === 'repeatGroup');
  for (const field of fields) {
    const own = file.data[field.role];
    if (!own) continue;
    if (field.type === 'boolean') own[field.id] = true;
    if (field.type !== 'repeatGroup') continue;
    const filled = Object.fromEntries(
      (field.columns ?? []).map((column) => [column.id, openingAnswer(random, column)]),
    );
    const size = JSON.stringify(filled).length + 20;
    own[field.id] = Array.from({ length: Math.ceil(bytes / tables.length / size) }, (_, i) =>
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

/** A copy with one place replaced, dropped, doubled or swapped with another. */
export function damaged(original: unknown, random: Random): { value: unknown; what: string } {
  const value = structuredClone(original) as Json;
  const all = places(value);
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
