// What a questionnaire should ask, need and seal, worked out here once more from the form alone —
// not with the app's functions, so a mistake there shows. Rules: CLAUDE.md, „Data Model“ (Field
// logic, Answers another role decides, Legal guardian) and the comments of src/logic/model.ts.
import type {
  Condition,
  FieldDefinition,
  FieldValue,
  FormDefinition,
  InfoBlock,
  Part,
  Questionnaire,
} from '../../src/logic/model';
import { REFERENCE_SETS } from '../../src/logic/options';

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

/** Required and empty, or a table with an incomplete row: what stands between the role and signing. */
export function missingIds(definition: FormDefinition, role: string, data: Data): string[] {
  const shown = visibleIds(definition, role, data);
  const read: Read = (id) => (shown.has(id) ? (data[id] ?? null) : null);
  return fieldsOf(definition, role)
    .filter((f) => shown.has(f.id))
    .filter((f) => {
      const value = data[f.id] ?? null;
      return value === null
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
  const collect = (condition: Condition | undefined): void => {
    if (!condition) return;
    if ('all' in condition) condition.all.forEach(collect);
    else if ('any' in condition) condition.any.forEach(collect);
    else if ('not' in condition) collect(condition.not);
    else ids.add(condition.field);
  };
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
