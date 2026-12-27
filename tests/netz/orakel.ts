// What a questionnaire should ask, need and seal, worked out here once more from the form alone —
// not with the app's functions, so a mistake there shows. Rules: CLAUDE.md, „Data Model“ (Field
// logic, Answers another role decides, Legal guardian) and the comments of src/logic/model.ts.
import { canonicalize } from '../../src/logic/jcs';
import { storedValue } from '../../src/logic/masterData';
import type {
  ChoiceOption,
  Condition,
  FieldDefinition,
  FieldValue,
  FormDefinition,
  InfoBlock,
  Part,
  Questionnaire,
} from '../../src/logic/model';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { optionsOf, REFERENCE_SETS } from '../../src/logic/options';

export type Data = Readonly<Record<string, FieldValue>>;
type Read = (id: string) => FieldValue;

export function holds(condition: Condition, read: Read): boolean {
  if ('all' in condition) return condition.all.every((c) => holds(c, read));
  if ('any' in condition) return condition.any.some((c) => holds(c, read));
  if ('not' in condition) return !holds(condition.not, read);
  const value = read(condition.field);
  if ('equals' in condition) return value === condition.equals;
  if ('in' in condition) return typeof value === 'string' && condition.in.includes(value);
  if ('contains' in condition) return Array.isArray(value) && value.includes(condition.contains);
  if ('answered' in condition) return (value !== null) === condition.answered;
  if ('startsWith' in condition)
    return typeof value === 'string' && value.startsWith(condition.startsWith);
  if ('onOrBefore' in condition) return typeof value === 'string' && value <= condition.onOrBefore;
  if ('greaterThan' in condition)
    return typeof value === 'string' && Number(value) > Number(condition.greaterThan);
  return (
    typeof value === 'string' && (REFERENCE_SETS[condition.inSet]?.keys.includes(value) ?? false)
  );
}

const byRole = new WeakMap<FormDefinition, Map<string, FieldDefinition[]>>();
export function fieldsOf(definition: FormDefinition, role: string): FieldDefinition[] {
  const known = byRole.get(definition) ?? new Map<string, FieldDefinition[]>();
  byRole.set(definition, known);
  const fields =
    known.get(role) ?? definition.sections.flatMap((s) => s.fields.filter((f) => f.role === role));
  known.set(role, fields);
  return fields;
}

/** What a role's conditions read: the visible answers only. */
export function reader(definition: FormDefinition, role: string, data: Data): Read {
  const shown = visibleIds(definition, role, data);
  return (id) => (shown.has(id) ? (data[id] ?? null) : null);
}

/** `showIf` only looks back in form order, so one pass settles every field. */
export function visibleIds(definition: FormDefinition, role: string, data: Data): Set<string> {
  const shown = new Set<string>();
  const read: Read = (id) => (shown.has(id) ? (data[id] ?? null) : null);
  for (const field of fieldsOf(definition, role)) {
    if (field.fromRole?.onlyTaken === true && (data[field.id] ?? null) === null) continue;
    if (field.showIf === undefined || holds(field.showIf, read)) shown.add(field.id);
  }
  return shown;
}

/** `read`: what the role's conditions see (`reader`). */
export function isRequired(field: FieldDefinition, read: Read): boolean {
  return field.required || (field.requiredIf !== undefined && holds(field.requiredIf, read));
}

type Row = Record<string, FieldValue>;
const rowsOf = (value: FieldValue | undefined): Row[] =>
  Array.isArray(value) ? (value.filter((r) => typeof r === 'object' && r !== null) as Row[]) : [];

/** A required column a row shows but leaves empty. */
const rowIncomplete = (field: FieldDefinition, row: Row) =>
  (field.columns ?? []).some(
    (c) =>
      c.required &&
      (row[c.id] ?? null) === null &&
      (c.showIf === undefined || holds(c.showIf, (id) => row[id] ?? null)),
  );

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);

/** A payroll table with wage types and nobody in it: the link gave the columns, no one has answered. */
export const nobodyYet = (field: FieldDefinition, value: FieldValue | undefined) =>
  field.type === 'payrollTable' && list((value as Json | null | undefined)?.rows).length === 0;

/** Last month's people and pay, and nothing of this month yet: the interview still comes to it. */
export const onlyLastMonth = (
  field: FieldDefinition | undefined,
  value: FieldValue | undefined,
) => {
  const rows = list((value as Json | null | undefined)?.rows);
  if (field?.type !== 'payrollTable' || rows.length === 0) return false;
  return rows.every((row) => {
    const before = row.before as Json;
    const cells = Object.entries(row.cells as Json);
    return list(row.days).length === 0 && cells.every(([id, cell]) => before[id] === cell);
  });
};

/** Required and empty, or a table with an incomplete row: what stands between the role and signing. */
export function missingIds(definition: FormDefinition, role: string, data: Data): string[] {
  const shown = visibleIds(definition, role, data);
  const read: Read = (id) => (shown.has(id) ? (data[id] ?? null) : null);
  return fieldsOf(definition, role)
    .filter((f) => shown.has(f.id))
    .filter((f) => {
      const value = data[f.id] ?? null;
      return value === null || nobodyYet(f, value)
        ? isRequired(f, read)
        : f.type === 'repeatGroup' && rowsOf(value).some((row) => rowIncomplete(f, row));
    })
    .map((f) => f.id);
}

/** What the seal covers: every visible field of the role, null where nothing was answered. */
export function sealed(definition: FormDefinition, role: string, data: Data): Data {
  const shown = visibleIds(definition, role, data);
  return Object.fromEntries([...shown].map((id) => [id, data[id] ?? null]));
}

export function activeNotices(definition: FormDefinition, role: string, data: Data): InfoBlock[] {
  const read = reader(definition, role, data);
  return definition.infoBlocks.filter(
    (b) => b.role === role && (b.showIf === undefined || holds(b.showIf, read)),
  );
}

/** Two visible dates of the role on the wrong side of each other. */
export function wrongOrder(
  definition: FormDefinition,
  role: string,
  data: Data,
): { later: string; other: string }[] {
  const read = reader(definition, role, data);
  return fieldsOf(definition, role).flatMap((f) => {
    const own = read(f.id);
    if (typeof own !== 'string') return [];
    const pairs: [string | undefined, (a: string, b: string) => boolean][] = [
      [f.notBefore, (a, b) => a < b],
      [f.notAfter, (a, b) => a > b],
    ];
    return pairs.flatMap(([other, wrong]) => {
      const value = other === undefined ? null : read(other);
      return other !== undefined && typeof value === 'string' && wrong(own, value)
        ? [{ later: f.id, other }]
        : [];
    });
  });
}

/** The reference date lies outside the period this form version is made for. */
export function outsidePeriod(definition: FormDefinition, role: string, data: Data): boolean {
  const validity = definition.validity;
  if (!validity || !fieldsOf(definition, role).some((f) => f.id === validity.field)) return false;
  const value = data[validity.field];
  if (typeof value !== 'string') return false;
  const cut = (day: string) => day.slice(0, value.length);
  return (
    (validity.from !== undefined && value < cut(validity.from)) ||
    (validity.until !== undefined && value > cut(validity.until))
  );
}

export const versions = (q: Questionnaire, role: string): readonly Part[] => q.parts[role] ?? [];
export const draftOf = (q: Questionnaire, role: string): Part | undefined => {
  const last = versions(q, role).at(-1);
  return last?.status === 'draft' ? last : undefined;
};
export const sealedOf = (q: Questionnaire, role: string): Part | undefined =>
  versions(q, role)
    .filter((p) => p.seal !== undefined)
    .at(-1);

/** The value another role's sealed part gives for a field that is taken over (`fromRole`). */
export function given(q: Questionnaire, field: FieldDefinition): FieldValue {
  const from = field.fromRole;
  if (!from) return null;
  const value = sealedOf(q, from.role)?.data[from.field] ?? null;
  if (value === null || from.map === undefined) return value;
  return typeof value === 'string' ? (from.map[value] ?? null) : null;
}

/** Whether a part or a station already relies on this sealed version ("passed on or confirmed"). */
export function reliedOn(q: Questionnaire, role: string, hash: string): boolean {
  return (
    Object.entries(q.parts).some(
      ([other, parts]) =>
        other !== role &&
        parts.some((p) => p.seal?.payload.receivedParts.some((r) => r.contentHash === hash)),
    ) || q.receipts.some((r) => r.parts.some((p) => p.contentHash === hash))
  );
}

/** Internal ids in a text people read: a person knows labels, never "agBeginn" or "person". */
export function idsIn(definition: FormDefinition, text: string): string[] {
  const ids = new Set([
    ...definition.roles.map((r) => r.id),
    ...definition.sections.flatMap((s) =>
      s.fields.flatMap((f) => [f.id, ...(f.columns ?? []).map((c) => c.id)]),
    ),
  ]);
  return (text.match(/[A-Za-zÄÖÜäöüß][A-Za-z0-9ÄÖÜäöüß_]*/g) ?? []).filter((word) => ids.has(word));
}

/** The role's draft with what the other roles decide or propose now, as it stands once opened. */
export function opened(q: Questionnaire, definition: FormDefinition, role: string): Data {
  const draft = draftOf(q, role);
  const data = { ...draft?.data };
  for (const field of fieldsOf(definition, role)) {
    if (!field.fromRole) continue;
    const value = given(q, field);
    const copy = draft?.preset?.[field.id] === 'otherRole';
    const follows = copy || data[field.id] === undefined || field.fromRole.changeable !== true;
    if (value !== null && follows) data[field.id] = value;
    else if (value === null && (copy || field.fromRole.onlyTaken === true))
      Reflect.deleteProperty(data, field.id);
  }
  return data;
}

/** Fields others hang on: conditions, cases of the link, a calendar's month, dates kept in order. */
export function steering(definition: FormDefinition, role: string): Set<string> {
  const ids = new Set<string>();
  const collect = (condition: Condition | undefined) => condition && fieldsIn(condition, ids);
  for (const field of fieldsOf(definition, role)) {
    collect(field.showIf);
    collect(field.requiredIf);
    for (const { when } of field.masterDataCases ?? []) collect(when);
    for (const id of [field.notBefore, field.notAfter]) if (id !== undefined) ids.add(id);
    for (const column of field.columns ?? [])
      if (column.monthFrom !== undefined) ids.add(column.monthFrom);
  }
  return ids;
}

/** The options a choice offers now: those whose condition holds, may hold, or that are chosen. */
export function offered(
  q: Questionnaire,
  definition: FormDefinition,
  field: FieldDefinition,
  data: Data,
): ChoiceOption[] {
  const held = data[field.id] ?? null;
  const own = reader(definition, field.role, data);
  const owner = new Map(definition.sections.flatMap((s) => s.fields.map((f) => [f.id, f.role])));
  return optionsOf(field).filter((option) => {
    if (option.showIf === undefined) return true;
    if (Array.isArray(held) ? held.includes(option.id) : held === option.id) return true;
    const roles = [...fieldsIn(option.showIf)].map((id) => owner.get(id) ?? field.role);
    // What a part not sealed yet decides may still come out either way.
    if (roles.some((role) => role !== field.role && !sealedOf(q, role))) return true;
    return holds(option.showIf, (id) => {
      const role = owner.get(id) ?? field.role;
      if (role === field.role) return own(id);
      return reader(definition, role, sealedOf(q, role)?.data ?? {})(id);
    });
  });
}

/** The fields a condition names. */
function fieldsIn(condition: Condition, into = new Set<string>()): Set<string> {
  if ('all' in condition) condition.all.forEach((c) => fieldsIn(c, into));
  else if ('any' in condition) condition.any.forEach((c) => fieldsIn(c, into));
  else if ('not' in condition) fieldsIn(condition.not, into);
  else into.add(condition.field);
  return into;
}

/**
 * The special cases the form is not made for, on the current part of every role: those their answers
 * alone decide, and those a named test decides beside them (that test is the SV nets' business).
 */
export function specialCases(
  q: Questionnaire,
  definition: FormDefinition,
): { certain: string[]; possible: string[] } {
  const readers = new Map(
    definition.roles.map(({ id }) => [
      id,
      reader(definition, id, versions(q, id).at(-1)?.data ?? {}),
    ]),
  );
  const owner = new Map(definition.sections.flatMap((s) => s.fields.map((f) => [f.id, f.role])));
  const read: Read = (id) => readers.get(owner.get(id) ?? '')?.(id) ?? null;
  const there = (definition.exclusions ?? []).filter((x) => !x.when || holds(x.when, read));
  return {
    certain: there.filter((x) => x.test === undefined).map((x) => x.id),
    possible: there.filter((x) => x.test !== undefined).map((x) => x.id),
  };
}

/** The role whose sealed answers decide whether a conditional role is needed. */
export function triggerOf(definition: FormDefinition, role: string): string | undefined {
  const condition = definition.roles.find((r) => r.id === role)?.requiredIf;
  if (!condition) return undefined;
  const [id] = condition.kind === 'answer' ? fieldsIn(condition.when) : [condition.birthDateField];
  return definition.sections.flatMap((s) => s.fields).find((f) => f.id === id)?.role;
}

/** Whether the questionnaire needs this role's part; `undecided` until the part that decides it. */
export function needed(
  q: Questionnaire,
  definition: FormDefinition,
  role: string,
): 'yes' | 'no' | 'undecided' {
  const found = definition.roles.find((r) => r.id === role);
  const condition = found?.requiredIf;
  if (!condition) return found?.prefills === true ? 'no' : 'yes';
  const trigger = triggerOf(definition, role) ?? '';
  const above = definition.roles.find((r) => r.id === trigger)?.requiredIf;
  if (above && needed(q, definition, trigger) === 'no') return 'no';
  const part = sealedOf(q, trigger);
  if (!part?.seal) return 'undecided';
  if (condition.kind === 'answer')
    return holds(condition.when, reader(definition, trigger, part.data)) ? 'yes' : 'no';
  // Under 18 on the day of the signature by the signer's clock (§§ 187, 188 BGB): the day 18 years
  // after the birth is the first one of full age, for a 29 February in a common year the 1 March.
  const born = part.data[condition.birthDateField];
  const signed = part.seal.payload.systemNote.signedAtLocal.slice(0, 10);
  if (typeof born !== 'string') return 'yes';
  const adult = `${Number(born.slice(0, 4)) + 18}${born.slice(4)}`;
  return adult <= signed ? 'no' : 'yes';
}

export interface Open {
  role: string;
  why: 'unnecessary' | 'draft' | 'missing' | 'unbound' | 'unlinked';
}

/** What still stands between the questionnaire and its end, in the order people work on it. */
export function unfinished(q: Questionnaire, definition: FormDefinition): Open[] {
  const hashOf = (role: string) => sealedOf(q, role)?.seal?.contentHash;
  const confirms = (role: string, other: string) =>
    sealedOf(q, role)?.seal?.payload.receivedParts.some(
      (r) => r.role === other && r.contentHash === hashOf(other),
    ) === true;
  const roles = definition.roles.map((r) => ({ ...r, need: needed(q, definition, r.id) }));
  const open: Open[] = [];
  for (const { id, requiredIf, need } of roles)
    if (requiredIf && need === 'no' && draftOf(q, id)) open.push({ role: id, why: 'unnecessary' });
  for (const { id, need } of roles) {
    if (open.some((x) => x.role === id)) continue;
    if (draftOf(q, id)) open.push({ role: id, why: 'draft' });
    else if (need === 'yes' && !sealedOf(q, id)) open.push({ role: id, why: 'missing' });
  }
  for (const { id, requiredIf, need } of roles) {
    if (requiredIf && need === 'yes' && sealedOf(q, id) && !draftOf(q, id))
      if (!confirms(id, triggerOf(definition, id) ?? '')) open.push({ role: id, why: 'unbound' });
  }
  for (const [a, b] of definition.partLinks ?? [])
    if (sealedOf(q, a) && sealedOf(q, b) && !confirms(a, b) && !confirms(b, a))
      open.push({ role: b, why: 'unlinked' });
  return open;
}

type LinkData = Readonly<Record<string, FieldValue>>;

/** The key of the firm's link that stands behind a question, with the answers its case allows. */
export function linkKey(
  field: FieldDefinition,
  read: Read,
): { key: string; options?: readonly string[] | undefined } | undefined {
  if (field.masterData !== undefined) return { key: field.masterData };
  return field.masterDataCases?.find((c) => holds(c.when, read));
}

const holdsKey = (field: FieldDefinition) =>
  field.masterData !== undefined || field.masterDataCases !== undefined;

/**
 * The key under which a link for this form preselects any other single answer (Tobias 2026-12-26): of a
 * station that prepares the questionnaire, nothing that comes from another station. Not the month, which is
 * another one each time, nor the days one helper works (audit 2026-12-27).
 */
export function singleKey(definition: FormDefinition, field: FieldDefinition): string | undefined {
  if (holdsKey(field) || field.fromRole || field.computed) return undefined;
  if (['repeatGroup', 'payrollTable', 'calendar', 'file'].includes(field.type)) return undefined;
  if (field.carryOver === 'nextMonth' || field.id === 'agKurzfristigArbeitstage') return undefined;
  const role = definition.roles.find((r) => r.id === field.role);
  const prepares =
    definition.roles.length === 1 ||
    role?.prefills === true ||
    fieldsOf(definition, field.role).some(holdsKey);
  return prepares ? `feld.${field.id}` : undefined;
}

/** The link's value as the field would hold it; undefined where the form cannot take it. */
export function linkAnswer(
  field: FieldDefinition,
  { key, options }: { key: string; options?: readonly string[] | undefined },
  record: LinkData,
): FieldValue | undefined {
  const value = normalizeFieldValue(field, storedValue(field, record[key]));
  if (!value.ok) return undefined;
  const chosen = [value.value].flat();
  return options && !chosen.every((x) => typeof x === 'string' && options.includes(x))
    ? undefined
    : value.value;
}

const same = (a: unknown, b: unknown) => canonicalize(a ?? null) === canonicalize(b ?? null);

/**
 * Whether the questionnaire holds other master data than the link, so perhaps another firm's
 * (CLAUDE.md, Known Limitations „Master-data link“); the form's own preselections say nothing.
 */
export function otherFirm(q: Questionnaire, definition: FormDefinition, record: LinkData): boolean {
  return definition.roles.some(({ id }) => {
    const part = versions(q, id).at(-1);
    if (!part) return false;
    const read = reader(definition, id, part.data);
    return fieldsOf(definition, id).some((field) => {
      const here = read(field.id);
      const key = linkKey(field, read)?.key;
      // One more wage type says nothing about the firm.
      if (field.type === 'payrollTable') return false;
      if (here === null || key === undefined || !Object.hasOwn(record, key)) return false;
      if (part.preset?.[field.id] === 'initial') return false;
      const theirs = linkAnswer(field, { key }, record);
      return theirs !== undefined && !same(theirs, here);
    });
  });
}

/**
 * „Fortsetzen“ with a link of this visit: its data beside the kept ones, nothing if they differ. If one of
 * its single answers differs from the kept or given ones, it is another template: none of them comes in,
 * because nobody would be asked about them (audit 2026-12-27).
 */
export function joined(
  q: Questionnaire,
  definition: FormDefinition,
  kept: LinkData,
  opened: LinkData,
): Record<string, FieldValue> | undefined {
  const single = (key: string) => key.startsWith('feld.');
  const otherTemplate = Object.entries(opened).some(([key, value]) => {
    if (!single(key)) return false;
    if (Object.hasOwn(kept, key) && !same(kept[key], value)) return true;
    const field = definition.sections
      .flatMap((section) => section.fields)
      .find((f) => singleKey(definition, f) === key);
    const part = field && versions(q, field.role).at(-1);
    const here = (field && part?.data[field.id]) ?? null;
    if (!field || here === null || part?.preset?.[field.id] === 'initial') return false;
    const theirs = linkAnswer(field, { key }, opened);
    return theirs !== undefined && !same(theirs, here);
  });
  const visit = Object.fromEntries(
    Object.entries(opened).filter(([key]) => !otherTemplate || !single(key)),
  );
  const news = ([key]: [string, FieldValue]) => !Object.hasOwn(kept, key);
  const added = Object.entries(visit).filter(news);
  const differs = Object.entries(visit).some(
    ([key, value]) => !news([key, value]) && !same(kept[key], value),
  );
  return differs || otherFirm(q, definition, Object.fromEntries(added))
    ? undefined
    : { ...kept, ...Object.fromEntries(added) };
}

/** A value on its way into the next questionnaire: a month marked so moves on by one. */
function onward(field: FieldDefinition, value: FieldValue): FieldValue {
  if (field.carryOver !== 'nextMonth' || typeof value !== 'string') return value;
  const [year = 0, month = 0] = value.split('-').map(Number);
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

/** Last month's people without those who left, with their salaries and rates; the rest starts empty. */
function nextPayroll(value: FieldValue): FieldValue {
  const { columns, rows } = value as unknown as { columns: Json[]; rows: Json[] };
  const kept = (row: Json, part: string, ...kinds: string[]) =>
    Object.fromEntries(
      Object.entries(row[part] as Json).filter(([id]) =>
        kinds.includes(String(columns.find((column) => column.id === id)?.kind)),
      ),
    );
  const next = rows
    .filter((row) => row.leaves !== true)
    .map((row) => {
      const cells = kept(row, 'cells', 'gehalt');
      const rates = kept(row, 'rates', 'stunden', 'urlaubslohn', 'krankheitslohn');
      return { ...row, cells, rates, before: { ...cells, ...rates }, days: [] };
    });
  return { columns, rows: next } as unknown as FieldValue;
}

/** The same table, but for wage types a link added since. */
export function sameButColumns(here: FieldValue, wanted: FieldValue): boolean {
  const [a, b] = [here, wanted] as unknown as (Json | null)[];
  if (!a || !b) return false;
  const present = list(a.columns).map((column) => canonicalize(column));
  return (
    canonicalize(a.rows) === canonicalize(b.rows) &&
    list(b.columns).every((column) => present.includes(canonicalize(column)))
  );
}

/**
 * What another file's answer becomes here (model.ts: `carryOver`, `carryRowsIf`, `carryFrom`); null
 * where nothing is left of it.
 */
export function carried(
  field: FieldDefinition,
  origin: FieldDefinition,
  value: FieldValue,
): FieldValue {
  if (field.type === 'payrollTable') return value === null ? null : nextPayroll(value);
  if (field.type !== 'repeatGroup') return onward(field, value);
  const theirs = new Map((origin.columns ?? []).map((c) => [c.id, c.type]));
  const rows = rowsOf(value)
    .filter((row) => !field.carryRowsIf || holds(field.carryRowsIf, (id) => row[id] ?? null))
    .map((row): Row => {
      const cells = (field.columns ?? []).map((c): [string, FieldValue] => {
        const from = c.carryFrom ?? c.id;
        const fits = c.carryOver !== false && theirs.get(from) === c.type;
        return [c.id, fits ? onward(c, row[from] ?? null) : null];
      });
      const known = new Map(cells);
      // A cell the row does not ask for (any more) holds nothing.
      const shown = cells.map(([id, cell]): [string, FieldValue] => {
        const when = field.columns?.find((c) => c.id === id)?.showIf;
        return [id, when && !holds(when, (x) => known.get(x) ?? null) ? null : cell];
      });
      return { rowId: row.rowId ?? null, ...Object.fromEntries(shown) };
    })
    .filter((row) => Object.entries(row).some(([id, cell]) => id !== 'rowId' && cell !== null));
  return rows.length === 0 ? null : rows;
}

/** The label stands in the text as a whole: in quotes, in a list or before a colon. */
export function mentions(text: string, label: string): boolean {
  for (let at = text.indexOf(label); at >= 0; at = text.indexOf(label, at + 1)) {
    const [before, after] = [text.slice(0, at), text.slice(at + label.length)];
    if (/(^|[„(]|[,:–] )$/.test(before) && /^($|[“),:]|\.$)/.test(after)) return true;
  }
  return false;
}
