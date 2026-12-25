// What a file may hold too much of (audit 2026-12-25). Everybody can be sent a file, and one of a few
// kilobytes can stand for more than a page shows: thousands of empty rows shrink to nothing in a link,
// and one long answer comes once per question that takes it over. Such a page stands still, so the
// file is refused with a message. No file of the app comes near these limits; those of the form itself
// are rules of its definition (formDefinition.ts, `sizes`).
import { displayValue } from './display';
import { fieldsById, takenOverValue } from './form';
import { shortLabel } from './issues';
import type { FieldDefinition, FieldValue, FormDefinition, Questionnaire } from './model';
import { maxRowsOf } from './normalize';
import { currentPart, latestSealed } from './questionnaire';

/** The text of all answers as the overview, the summary and the signing page show it. */
export const MAX_SHOWN_TEXT = 2_000_000;

const german = (count: number) => count.toLocaleString('de-DE');

/** The first thing the file holds too much of, in German; undefined for every ordinary file. */
export function packageExcess(
  questionnaire: Questionnaire,
  definition: FormDefinition,
): string | undefined {
  const fields = [...fieldsById(definition).values()];
  return tooManyRows(questionnaire, fields) ?? tooMuchText(questionnaire, fields);
}

/** The limit of the input (`normalizeRows`), in every version a role has. */
function tooManyRows(
  questionnaire: Questionnaire,
  fields: readonly FieldDefinition[],
): string | undefined {
  for (const table of fields.filter((field) => field.type === 'repeatGroup')) {
    for (const { data } of questionnaire.parts[table.role] ?? []) {
      const rows = data[table.id];
      if (!Array.isArray(rows) || rows.length <= maxRowsOf(table)) continue;
      return `Die Tabelle „${shortLabel(table.label)}“ hat ${german(rows.length)} Zeilen, möglich sind höchstens ${maxRowsOf(table)}.`;
    }
  }
  return undefined;
}

/** An answer another role gives counts in every question that takes it over, answered or not yet. */
function tooMuchText(
  questionnaire: Questionnaire,
  fields: readonly FieldDefinition[],
): string | undefined {
  const answersOf = (role: string, id: string): (FieldValue | undefined)[] =>
    [latestSealed(questionnaire, role), currentPart(questionnaire, role)].map(
      (part) => part?.data[id],
    );
  let length = 0;
  for (const field of fields) {
    const { fromRole } = field;
    const answers = [
      ...answersOf(field.role, field.id),
      ...(fromRole
        ? answersOf(fromRole.role, fromRole.field).map((value) => takenOverValue(fromRole, value))
        : []),
    ];
    const given = [...new Set(answers)].filter((value) => value !== undefined && value !== null);
    length += Math.max(0, ...given.map((value) => displayValue(field, value).length));
    if (length > MAX_SHOWN_TEXT) {
      return `Die Antworten ergeben mehr als ${german(MAX_SHOWN_TEXT)} Zeichen Text.`;
    }
  }
  return undefined;
}
