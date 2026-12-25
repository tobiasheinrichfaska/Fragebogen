// Typing aids: dots for dates and months, groups of characters for IBAN, tax id and SV number, and
// where the cursor stays with both. The stored value still comes from normalize.ts on "Weiter".
// Why the dots: the German iPhone keypad offers digits and a comma but no dot (iPhone test reports
// 2026-11-01 and 2026-11-04), and nobody can know that the comma counts. So the mask shows the dots
// before they are typed, they appear by themselves after the digits of day and month, and a comma
// shows as a dot.
import { boundDay } from './clock';
import { formatGermanDate, isIsoDate } from './dates';
import { groupedText, groupsOf } from './display';
import type { FieldDefinition, FieldType, IsoDate } from './model';
import { normalizeDate } from './normalize';

export const TYPED_MASKS: Partial<Record<FieldType, string>> = {
  date: 'TT.MM.JJJJ',
  month: 'MM.JJJJ',
};

/** The text as it stays in the input while typing. Dots the person types stay where they are. */
export function typedText(type: FieldType, text: string): string {
  // IBAN, tax id and SV number take their groups as they are typed (Tobias 2026-11-13).
  if (groupsOf(type) !== undefined) return groupedText(type, text);
  const mask = TYPED_MASKS[type];
  if (mask === undefined) return text;
  const dotted = text.replace(/,/g, '.');
  if (!/^[\d.]*$/.test(dotted)) return dotted;
  const widths = mask
    .split('.')
    .slice(0, -1)
    .map((part) => part.length);
  const parts: string[] = [];
  let rest = dotted;
  for (const width of widths) {
    const dot = rest.indexOf('.');
    const head = dot === -1 ? rest : rest.slice(0, dot);
    if (head.length > width) {
      parts.push(head.slice(0, width));
      rest = rest.slice(width);
    } else if (dot === -1) {
      return [...parts, head].join('.');
    } else {
      parts.push(head);
      rest = rest.slice(dot + 1);
    }
  }
  return [...parts, rest].join('.');
}

/**
 * Where the cursor belongs once the text with its groups or dots (`shown`) replaces the one just
 * typed: behind the same characters, separators not counted. Before a separator set there, so that
 * the next Backspace takes a character — behind it after Delete (`forward`), for the same reason. In
 * a date the dot or comma just typed counts: the cursor stands behind its dot.
 */
export function caretAfterTyping(
  type: FieldType,
  typed: string,
  caret: number,
  shown: string,
  forward = false,
): number {
  const dotted = TYPED_MASKS[type] !== undefined;
  if (dotted && caret === typed.length) return shown.length;
  const separator = dotted ? /[.,]/g : /\s/g;
  const before = typed.slice(0, caret);
  let left = before.replace(separator, '').length;
  let at = 0;
  while (at < shown.length && left > 0) {
    if (shown[at] !== (dotted ? '.' : ' ')) left--;
    at++;
  }
  const behind = forward || (dotted && /[.,]$/.test(before));
  return behind && shown[at] === (dotted ? '.' : ' ') ? at + 1 : at;
}

/**
 * The part of the mask still to type ("021" → "M.JJJJ"), or undefined when the text does not
 * follow the mask (one-digit day, pasted ISO date) — then no mask is shown.
 */
export function maskRest(type: FieldType, text: string): string | undefined {
  const mask = TYPED_MASKS[type];
  if (mask === undefined || text.length > mask.length) return undefined;
  for (const [index, char] of [...text].entries()) {
    if (mask[index] === '.' ? char !== '.' : !/^\d$/.test(char)) return undefined;
  }
  return mask.slice(text.length);
}

/** The date for the device's date picker: the typed one when it is a real date, else none. */
export function pickerValue(text: string): IsoDate | '' {
  const checked = normalizeDate(text);
  return checked.ok ? checked.value : '';
}

/** The picked date as typed text; '' for anything that is no date. */
export function fromPicker(value: string): string {
  return isIsoDate(value) ? formatGermanDate(value) : '';
}

/** The earliest and latest day the picker offers, from the field's bounds. */
export function pickerBounds(field: FieldDefinition): { min?: IsoDate; max?: IsoDate } {
  return {
    ...(field.minDate === undefined ? {} : { min: boundDay(field.minDate) }),
    ...(field.maxDate === undefined ? {} : { max: boundDay(field.maxDate) }),
  };
}
