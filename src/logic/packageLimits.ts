// What a file may hold too much of (audit 2026-12-25). Everybody can be sent a file, and one of a few
// kilobytes can stand for more than a page shows: thousands of empty rows shrink to nothing in a link,
// and one long answer comes once per question that takes it over. Such a page stands still, so the
// file is refused with a message. No file of the app comes near these limits; those of the form itself
// are rules of its definition (formDefinition.ts, `sizes`).
import { displayValue } from './display';
import { fieldsById, takenOverValue } from './form';
import { shortLabel } from './issues';
import { isPlainObject } from './jcs';
import type { FieldDefinition, FieldValue, FormDefinition, Questionnaire } from './model';
import { maxRowsOf } from './normalize';
import { payrollExcess } from './payrollTable';

/** The text of all answers as the overview, the summary and the signing page show it. */
export const MAX_SHOWN_TEXT = 2_000_000;
/** The same over all versions, of which a page shows one or two: only so that counting ends soon. */
export const MAX_TEXT_OF_VERSIONS = 10 * MAX_SHOWN_TEXT;

const german = (count: number) => count.toLocaleString('de-DE');

/** The first thing the file holds too much of, in German; undefined for every ordinary file. */
export function packageExcess(
  questionnaire: Questionnaire,
  definition: FormDefinition,
): string | undefined {
  const fields = [...fieldsById(definition).values()];
  return tooManyRows(questionnaire, fields) ?? tooMuchText(questionnaire, definition, fields);
}

const TABLES: ReadonlySet<FieldDefinition['type']> = new Set(['repeatGroup', 'payrollTable']);

/** The limit of the input (`normalizeRows`), in every version a role has. */
function tooManyRows(
  questionnaire: Questionnaire,
  fields: readonly FieldDefinition[],
): string | undefined {
  for (const table of fields.filter(({ type }) => TABLES.has(type))) {
    for (const { data } of questionnaire.parts[table.role] ?? []) {
      const value = data[table.id];
      const payroll = isPlainObject(value);
      const rows = payroll ? value.rows : value;
      const excess = payroll ? payrollExcess(value) : undefined;
      if (excess !== undefined) return `Die Tabelle „${shortLabel(table.label)}“ hat ${excess}.`;
      if (!Array.isArray(rows) || rows.length <= maxRowsOf(table)) continue;
      return `Die Tabelle „${shortLabel(table.label)}“ hat ${german(rows.length)} Zeilen, möglich sind höchstens ${maxRowsOf(table)}.`;
    }
  }
  return undefined;
}

/**
 * Every version counts, not only the current one: where that is altered, the merge shows an older
 * one, and a conflict shows two (audit 2026-12-25). An answer another role gives counts in every
 * question that takes it over, answered or not yet, and one a proposal gives as its value there, too.
 */
function tooMuchText(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  fields: readonly FieldDefinition[],
): string | undefined {
  const answersOf = (role: string, id: string): (FieldValue | undefined)[] =>
    (questionnaire.parts[role] ?? []).map((part) => part.data[id]);
  const proposed = proposalsWith(definition);
  let shown = 0;
  let read = 0;
  for (const field of fields) {
    const { fromRole } = field;
    const answers = [
      ...answersOf(field.role, field.id),
      ...(fromRole
        ? answersOf(fromRole.role, fromRole.field).map((value) => takenOverValue(fromRole, value))
        : []),
    ];
    let longest = 0;
    for (const value of new Set(answers)) {
      if (value === undefined || value === null) continue;
      const { length } = displayValue(field, value);
      longest = Math.max(longest, length);
      read += length;
      if (read > MAX_TEXT_OF_VERSIONS) {
        return `Die Antworten aller Fassungen ergeben mehr als ${german(MAX_TEXT_OF_VERSIONS)} Zeichen Text.`;
      }
    }
    shown += longest * (1 + (proposed.get(field.id) ?? 0));
    if (shown > MAX_SHOWN_TEXT) {
      return `Die Antworten ergeben mehr als ${german(MAX_SHOWN_TEXT)} Zeichen Text.`;
    }
  }
  return undefined;
}

/** How often the proposals can give an answer as their value; a joined one names it twice. */
function proposalsWith({ derivations = [] }: FormDefinition): ReadonlyMap<string, number> {
  const given = new Map(
    derivations.map(({ id, rules = [] }) => [
      id,
      new Set(rules.flatMap(({ valueFrom }) => valueFrom ?? [])),
    ]),
  );
  const joined = new Set(derivations.flatMap(({ parts = [] }) => parts));
  const count = new Map<string, number>();
  for (const { id, parts = [] } of derivations.filter((one) => !joined.has(one.id))) {
    for (const table of [id, ...parts, ...parts]) {
      for (const field of given.get(table) ?? []) count.set(field, (count.get(field) ?? 0) + 1);
    }
  }
  return count;
}
