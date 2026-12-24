// Contradictions between the answers of different roles (the form's consistencyRules), e.g. the
// name the person gave differs from the name in the employer's part. Text is compared without
// regard to case; unanswered fields never contradict.
import { fieldsById } from './form';
import { canonicalize } from './jcs';
import type { FieldDefinition, FieldId, FieldValue, FormDefinition, Questionnaire } from './model';
import { latestSealed } from './questionnaire';

export interface Contradiction {
  message: string;
  fields: readonly [FieldId, FieldId];
  values: readonly [FieldValue, FieldValue];
}

/** Text compared without regard to case, everything else canonically. */
export function comparable(value: FieldValue): string {
  return typeof value === 'string' ? value.toLocaleLowerCase('de') : canonicalize(value);
}

function currentValue(
  fields: ReadonlyMap<FieldId, FieldDefinition>,
  questionnaire: Questionnaire,
  fieldId: FieldId,
): FieldValue {
  const role = fields.get(fieldId)?.role;
  const part = role === undefined ? undefined : latestSealed(questionnaire, role);
  return part?.data[fieldId] ?? null;
}

export function contradictions(
  questionnaire: Questionnaire,
  definition: FormDefinition,
): Contradiction[] {
  const fields = fieldsById(definition);
  return definition.consistencyRules.flatMap((rule) => {
    const [a, b] = rule.fields;
    const left = currentValue(fields, questionnaire, a);
    const right = currentValue(fields, questionnaire, b);
    if (left === null || right === null || comparable(left) === comparable(right)) return [];
    return [{ message: rule.message, fields: [a, b] as const, values: [left, right] as const }];
  });
}
