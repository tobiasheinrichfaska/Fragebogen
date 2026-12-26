// How stored values read for people — on screen and in the PDF. Values are already normalised
// (canon 1); this only formats them by German conventions and never changes data.
import { describeCalendar } from './calendar';
import { formatGermanDate, isIsoDate, isIsoMonth, MONTH_NAMES } from './dates';
import { shortened } from './issues';
import type { FieldDefinition, FieldType, FieldValue, InputType } from './model';
import { columnShown } from './normalize';
import { optionLabelsOf } from './options';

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
  return optionLabelsOf(field).get(id) ?? id;
}

/**
 * How long the text of a table may get before the rows left are only counted. A full table of a
 * real form stays far below; in a crafted one a long column label comes once per row and exceeded
 * the longest string there is, which left the page empty (audit 2026-12-25).
 */
const MAX_TABLE_TEXT = 1_000_000;

function tableText(rows: readonly FieldValue[], field: FieldDefinition): string {
  const lines: string[] = [];
  let length = 0;
  for (const [i, row] of rows.entries()) {
    if (length > MAX_TABLE_TEXT) {
      lines.push(`… weitere Zeilen: ${rows.length - i}`);
      break;
    }
    const line = `${i + 1}. ${rowText(row, field)}`;
    lines.push(line);
    length += line.length;
  }
  return lines.join('\n');
}

function rowText(row: FieldValue, field: FieldDefinition): string {
  const cells = typeof row === 'object' && row !== null && !Array.isArray(row) ? row : {};
  return (field.columns ?? [])
    .filter((column) => columnShown(column, cells))
    .map((column) => {
      const shown = `${column.label}: ${displayValue(column, cells[column.id])}`;
      // A previous month's value (carryFrom) says whether this month's answer differs.
      const current = column.carryFrom === undefined ? null : cells[column.carryFrom];
      const previous = cells[column.id] ?? null;
      const changed =
        previous !== null && current !== null && current !== undefined && current !== previous;
      return changed ? `${shown} (geändert)` : shown;
    })
    .join('; ');
}

/** Stored sorted by id (canon 1); read in the order of the options, e.g. Montag before Dienstag. */
function chosenLabels(value: readonly unknown[], field: FieldDefinition): string[] {
  const ids = value.map(String);
  const labels = optionLabelsOf(field);
  const chosen = new Set(ids);
  const known = [...labels].filter(([id]) => chosen.has(id)).map(([, label]) => label);
  return [...known, ...ids.filter((id) => !labels.has(id))];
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
  multiChoice: (value, field) =>
    Array.isArray(value) ? chosenLabels(value, field).join(', ') : String(value),
  iban: (value) => (typeof value === 'string' ? groupedText('iban', value) : String(value)),
  taxId: (value) => (typeof value === 'string' ? groupedText('taxId', value) : String(value)),
  svNumber: (value) => (typeof value === 'string' ? groupedText('svNumber', value) : String(value)),
  betriebsnummer: (value) => String(value),
  repeatGroup: (value, field) => (Array.isArray(value) ? tableText(value, field) : String(value)),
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

/** The text while nobody can have given those answers yet (the Stammdaten-Link form): „…“ for each. */
export function withoutAnswers(text: string): string {
  return text
    .replace(PLACEHOLDER, (match) => (match.startsWith(' ') ? ' …' : '…'))
    .replace(/…(?: …)+/g, '…');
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
        return `${match.startsWith(' ') ? ' ' : ''}„${quotedValue(field, value)}“`;
      })
      // Two answers side by side read as one: „Erika Musterfrau“, not „Erika“ „Musterfrau“
      // (Chrome evaluation 2026-11-13, part 3 B1).
      .replace(/“ „/g, ' ')
  );
}

/**
 * A field's `suggestedText` with every placeholder replaced by that answer as it would be typed;
 * undefined while one of them is unanswered, so nothing half is proposed — nor anything longer than
 * a question names (`MAX_QUOTED_LENGTH`): a cut one would become a wrong answer.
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
    const typed = field ? editValue(field, value) : '';
    if (typed.length > MAX_QUOTED_LENGTH) complete = false;
    return complete ? `${match.startsWith(' ') ? ' ' : ''}${typed}` : '';
  });
  return complete && text.trim() !== '' ? text : undefined;
}

/** The value as people read it; unanswered → "–". */
export function displayValue(field: FieldDefinition, value: FieldValue | undefined): string {
  if (value === undefined || value === null) return EMPTY_VALUE;
  return FORMATTERS[field.type](value, field);
}

/** Labels up to this length stand side by side in a printed answer (weekdays), longer ones as a list. */
const SHORT_LABEL = 20;

/**
 * An answer as the PDF prints it: several chosen options below each other as a list, so everyone sees
 * at a glance what e.g. a consent covers (Tobias 2026-12-26); everything else as on the screen.
 */
export function printedValue(field: FieldDefinition, value: FieldValue | undefined): string {
  if (field.type !== 'multiChoice' || !Array.isArray(value) || value.length < 2) {
    return displayValue(field, value);
  }
  const labels = chosenLabels(value, field);
  return labels.some((label) => label.length > SHORT_LABEL)
    ? labels.map((label) => `– ${label}`).join('\n')
    : labels.join(', ');
}

/** How much of an answer a message or a question repeats; the longest text a published form lets a role take over. */
const MAX_QUOTED_LENGTH = 1000;

/**
 * An answer as a message or a question quotes it: many may repeat the same one, so a crafted answer of
 * any length is cut (audit 2026-12-25).
 */
export function quotedValue(field: FieldDefinition, value: FieldValue | undefined): string {
  return shortened(displayValue(field, value), MAX_QUOTED_LENGTH);
}

/** The columns whose answers name a row of the table (`rowTitle`), in that order. */
export function titleColumns(table: FieldDefinition): FieldDefinition[] {
  const columns = new Map(table.columns?.map((column) => [column.id, column]));
  return (table.rowTitle ?? []).flatMap((id) => columns.get(id) ?? []);
}

/** What a row is called: its answers in the title columns; '' while all of them are empty. */
export function rowName(
  columns: readonly FieldDefinition[],
  row: Readonly<Record<string, FieldValue>>,
): string {
  return columns
    .filter((column) => (row[column.id] ?? null) !== null)
    .map((column) => displayValue(column, row[column.id]))
    .join(' · ');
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
