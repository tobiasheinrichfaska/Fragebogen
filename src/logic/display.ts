// How stored values read for people — on screen and in the PDF. Values are already normalised
// (canon 1); this only formats them by German conventions and never changes data.
import { describeCalendar } from './calendar';
import { formatGermanDate, isIsoDate, isIsoMonth, MONTH_NAMES } from './dates';
import type { FieldDefinition, FieldType, FieldValue, InputType } from './model';
import { columnShown } from './normalize';
import { optionsOf } from './options';

export const EMPTY_VALUE = '–';

/** How the system note names the ways of input, in German (Chrome evaluation 2026-11-13, B29). */
export const INPUT_TYPE_LABELS: Readonly<Record<InputType, string>> = {
  pen: 'Stift',
  touch: 'Finger',
  mouse: 'Maus',
  keyboard: 'Tastatur',
};

export function describeInputTypes(types: readonly InputType[]): string {
  return types.map((type) => INPUT_TYPE_LABELS[type]).join(', ');
}

const GROUPS: Partial<Record<FieldType, readonly number[]>> = {
  taxId: [2, 3, 3, 3],
  svNumber: [2, 6, 1, 3],
};

/** IBAN in blocks of four, the rest last ("DE89 3704 0044 0532 0130 00"); 34 characters at most. */
const IBAN_GROUPS: readonly number[] = Array<number>(9).fill(4);

/** Fields shown in groups wherever they appear — read, edited or typed (Tobias 2026-11-13). */
export function groupsOf(type: FieldType): readonly number[] | undefined {
  return type === 'iban' ? IBAN_GROUPS : GROUPS[type];
}

/**
 * The value in its groups: spaces removed, upper case, then spaced again. Text with other
 * characters (a pasted value with dashes) stays as it is, so nothing typed is lost.
 */
export function groupedText(type: FieldType, text: string): string {
  const sizes = groupsOf(type);
  const compact = text.replace(/\s/g, '').toUpperCase();
  if (sizes === undefined || !/^[A-Z0-9]*$/.test(compact)) return text;
  return grouped(compact, sizes);
}

function grouped(value: string, sizes: readonly number[]): string {
  const parts: string[] = [];
  let at = 0;
  for (const size of sizes) {
    if (at >= value.length) break;
    parts.push(value.slice(at, at + size));
    at += size;
  }
  if (at < value.length) parts.push(value.slice(at));
  return parts.join(' ');
}

/** `1234567` → `1.234.567`; text that is no whole number stays as it is. */
function thousands(integer: string): string {
  if (!/^\d+$/.test(integer)) return integer;
  const first = integer.length % 3 || 3;
  const groups = [integer.slice(0, first)];
  for (let at = first; at < integer.length; at += 3) groups.push(integer.slice(at, at + 3));
  return groups.join('.');
}

function money(value: string): string {
  const [integer = '0', decimals = '00'] = value.split('.');
  return `${thousands(integer)},${decimals} €`;
}

/** `-1234.5` → `-1.234,5`; the stored decimals are kept as they are. */
function germanNumber(value: string): string {
  const negative = value.startsWith('-');
  const [integer = '0', decimals] = (negative ? value.slice(1) : value).split('.');
  return `${negative ? '\u2212' : ''}${thousands(integer)}${decimals === undefined ? '' : `,${decimals}`}`;
}

function germanMonth(value: string): string {
  if (!isIsoMonth(value)) return value;
  const [year = '', month = '1'] = value.split('-');
  return `${MONTH_NAMES[Number(month) - 1] ?? month} ${year}`;
}

function optionLabel(field: FieldDefinition, id: string): string {
  return optionsOf(field).find((option) => option.id === id)?.label ?? id;
}

const FORMATTERS: Readonly<
  Record<FieldType, (value: FieldValue, field: FieldDefinition) => string>
> = {
  text: (value) => String(value),
  date: (value) =>
    typeof value === 'string' && isIsoDate(value) ? formatGermanDate(value) : String(value),
  money: (value) => (typeof value === 'string' ? money(value) : String(value)),
  boolean: (value) => (value === true ? 'Ja' : 'Nein'),
  choice: (value, field) => optionLabel(field, String(value)),
  // Stored sorted by id (canon 1); read in the order of the options, e.g. Montag before Dienstag.
  multiChoice: (value, field) => {
    if (!Array.isArray(value)) return String(value);
    const ids = value.map(String);
    const order = optionsOf(field).map((option) => option.id);
    const known = order.filter((id) => ids.includes(id));
    const unknown = ids.filter((id) => !order.includes(id));
    return [...known, ...unknown].map((id) => optionLabel(field, id)).join(', ');
  },
  iban: (value) => (typeof value === 'string' ? groupedText('iban', value) : String(value)),
  taxId: (value) => (typeof value === 'string' ? groupedText('taxId', value) : String(value)),
  svNumber: (value) => (typeof value === 'string' ? groupedText('svNumber', value) : String(value)),
  betriebsnummer: (value) => String(value),
  repeatGroup: (value, field) =>
    Array.isArray(value)
      ? value
          .map((row, i) => {
            const cells = typeof row === 'object' && row !== null && !Array.isArray(row) ? row : {};
            const parts = (field.columns ?? [])
              .filter((column) => columnShown(column, cells))
              .map((column) => {
                const shown = `${column.label}: ${displayValue(column, cells[column.id])}`;
                // A previous month's value (carryFrom) says whether this month's answer differs.
                const current = column.carryFrom === undefined ? null : cells[column.carryFrom];
                const previous = cells[column.id] ?? null;
                const changed =
                  previous !== null &&
                  current !== null &&
                  current !== undefined &&
                  current !== previous;
                return changed ? `${shown} (geändert)` : shown;
              });
            return `${i + 1}. ${parts.join('; ')}`;
          })
          .join('\n')
      : String(value),
  file: () => '(Datei – Anzeige folgt)',
  number: (value, field) =>
    typeof value === 'string'
      ? `${germanNumber(value)}${field.unit === undefined ? '' : ` ${field.unit}`}`
      : String(value),
  month: (value) => (typeof value === 'string' ? germanMonth(value) : String(value)),
  calendar: (value, field) => describeCalendar(value, field.options ?? []),
};

// `{fieldId}` in a question or help text: an earlier answer of the same role, e.g. "Ist Ihr
// Geburtsname gleich dem Familiennamen {familienname}?". Unanswered, the placeholder and the space
// before it disappear, so the sentence still reads.
const PLACEHOLDER = / ?\{([a-z][a-zA-Z0-9]{0,63})\}/g;

/** Field ids named by placeholders in a text. */
export function placeholderIds(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '');
}

export function fillPlaceholders(
  text: string,
  fieldOf: (id: string) => FieldDefinition | undefined,
  valueOf: (id: string) => FieldValue | undefined,
): string {
  return (
    text
      .replace(PLACEHOLDER, (match, id: string) => {
        const field = fieldOf(id);
        const value = valueOf(id);
        if (!field || value === undefined || value === null) return '';
        return `${match.startsWith(' ') ? ' ' : ''}„${displayValue(field, value)}“`;
      })
      // Two answers side by side read as one: „Erika Musterfrau“, not „Erika“ „Musterfrau“
      // (Chrome evaluation 2026-11-13, part 3 B1).
      .replace(/“ „/g, ' ')
  );
}

/**
 * A field's `suggestedText` with every placeholder replaced by that answer as it would be typed;
 * undefined while one of them is unanswered, so nothing half is proposed.
 */
export function suggestedText(
  template: string,
  fieldOf: (id: string) => FieldDefinition | undefined,
  valueOf: (id: string) => FieldValue | undefined,
): string | undefined {
  let complete = true;
  const text = template.replace(PLACEHOLDER, (match, id: string) => {
    const field = fieldOf(id);
    const value = valueOf(id);
    if (!field || value === undefined || value === null) complete = false;
    return `${match.startsWith(' ') ? ' ' : ''}${field ? editValue(field, value) : ''}`;
  });
  return complete && text.trim() !== '' ? text : undefined;
}

/** The value as people read it; unanswered → "–". */
export function displayValue(field: FieldDefinition, value: FieldValue | undefined): string {
  if (value === undefined || value === null) return EMPTY_VALUE;
  return FORMATTERS[field.type](value, field);
}

/** Text for an input box: what the person would type to get this stored value back. */
export function editValue(field: FieldDefinition, value: FieldValue | undefined): string {
  if (value === undefined || value === null || typeof value !== 'string') return '';
  if (field.type === 'date' && isIsoDate(value)) return formatGermanDate(value);
  if (field.type === 'money') return money(value).replace(' €', '');
  if (groupsOf(field.type) !== undefined) return groupedText(field.type, value);
  if (field.optionsFrom !== undefined) return optionLabel(field, value);
  if (field.type === 'number') return germanNumber(value).replace('\u2212', '-');
  if (field.type === 'month' && isIsoMonth(value)) {
    const [year = '', month = ''] = value.split('-');
    return `${month}.${year}`;
  }
  return value;
}
