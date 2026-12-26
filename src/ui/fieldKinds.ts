// Field types typed as text (kept locally until "Weiter") versus chosen with buttons. A choice from
// a reference list (hundreds of entries) is typed too, with suggestions.
import { answerSuggestions } from '../logic/answerSuggestions';
import type { PartData } from '../logic/form';
import type { FieldDefinition, FieldType, FormDefinition } from '../logic/model';

const TEXT_LIKE: ReadonlySet<FieldType> = new Set([
  'text',
  'date',
  'iban',
  'taxId',
  'svNumber',
  'betriebsnummer',
  'money',
  'number',
  'month',
]);

/**
 * The on-screen keyboard per type. Dates use "decimal": the plain numeric keypad of iOS has no dot
 * or comma (iPhone test report, 2026-11-01); the date also accepts digits only.
 */
export const INPUT_MODE: Partial<Record<FieldType, 'numeric' | 'decimal' | 'text'>> = {
  date: 'decimal',
  taxId: 'numeric',
  betriebsnummer: 'numeric',
  money: 'decimal',
  number: 'decimal',
  month: 'decimal',
};

export function isTextLike(field: FieldDefinition): boolean {
  return TEXT_LIKE.has(field.type) || field.optionsFrom !== undefined;
}

/**
 * WAI-ARIA radio group (audit 2026-12-23, finding 6): the option a key moves to — arrows wrap
 * around, Home and End go to the ends; undefined for any other key.
 */
export function radioKeyTarget(key: string, index: number, count: number): number | undefined {
  if (count <= 0) return undefined;
  if (key === 'ArrowDown' || key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

/** The one option of a radio group Tab reaches: the focused one, else the chosen, else the first. */
export function tabbableRadio(focused: number | undefined, chosen: number): number {
  return focused ?? (chosen >= 0 ? chosen : 0);
}

/**
 * Whether a step just shown takes the focus to its heading: when the focus was lost (the pressed
 * button went with the old screen), or on a later step when it was inside the interview — never
 * away from elsewhere (audit 2026-12-23, cycle 2 finding 5, cycle 3 finding 3).
 */
export function takesStepFocus(first: boolean, lost: boolean, inside: boolean): boolean {
  return lost || (!first && inside);
}

/** How an input names its error message: invalid and described by it, while there is one. */
export function errorLink(errorId: string | undefined): {
  'aria-invalid'?: true;
  'aria-describedby'?: string;
} {
  return errorId === undefined ? {} : { 'aria-invalid': true, 'aria-describedby': errorId };
}

/** A copy attempt and the text it was for. */
export interface CopyState {
  text: string;
  /** `shared`, `notShared`: of the share button beside it. */
  outcome: 'ok' | 'manual' | 'shared' | 'notShared';
}

/** Whether the person changed the text a step began with ("Zurück" takes over only that). */
export function typedSince(began: string, text: string): boolean {
  return text !== began;
}

/**
 * The feedback a copy button shows for the text it shows now: none once the text changed, so a new
 * password never reads as "kopiert" (audit 2026-12-23 cycle 5, finding 4).
 */
export function copyFeedback(
  copied: CopyState | undefined,
  text: string,
): CopyState['outcome'] | undefined {
  return copied?.text === text ? copied.outcome : undefined;
}

/**
 * The row that takes the focus once a row is removed: the one moving up into its place, else the
 * new last one; undefined when no row is left (audit 2026-12-23 cycle 5, finding 6).
 */
export function rowAfterRemoval(remaining: readonly string[], index: number): string | undefined {
  return remaining[Math.min(index, remaining.length - 1)];
}

/** Lines that may repeat, each with a React key of its position and text (cycle 5, finding 13). */
export function keyedLines(lines: readonly string[]): { key: string; line: string }[] {
  return lines.map((line, index) => ({ key: `${index}:${line}`, line }));
}

/** Whether an entry of the link screen holds something, so „Aus dem Link nehmen“ has an effect. */
export function holdsEntry(raw: unknown): boolean {
  if (typeof raw === 'string') return raw.trim() !== '';
  // A payroll table: its wage types are what the link holds.
  if (typeof raw === 'object' && raw !== null && 'columns' in raw) {
    return Array.isArray(raw.columns) && raw.columns.length > 0;
  }
  return raw !== null && !(Array.isArray(raw) && raw.length === 0);
}

/** What a field with `suggestionsFrom` offers from the role's earlier answers, as list entries. */
export function suggestionOptions(
  field: FieldDefinition,
  context: { definition: FormDefinition; data: PartData },
): { value: string; label: string }[] {
  return answerSuggestions(context.definition, field, context.data).map((label) => ({
    value: label,
    label,
  }));
}
