// Validity of a form version (Tobias 2026-10-30): a version applies to a period of one reference
// date of the questionnaire, e.g. the first working day — an entry in October 2026 needs a version
// valid on that day. The reference date is a required, always available date or month field; a
// value outside the period blocks signing the part that holds it and passing the questionnaire on.
import { formatGermanDate, isIsoDate, isIsoMonth } from './dates';
import { fieldLabel, fieldsById } from './form';
import { compareVersions } from './formRegistry';
import type { FieldDefinition, FormDefinition, FormValidity, RoleId } from './model';
import type { PartData } from './form';

/**
 * Whether a date (`YYYY-MM-DD`) or month (`YYYY-MM`) lies within from … until, both inclusive. Compares
 * text: whether the value is a date at all is checked by `validFor`.
 */
export function withinValidity(value: string, validity: FormValidity): boolean {
  const length = value.length;
  const from = validity.from.slice(0, length);
  const until = validity.until?.slice(0, length);
  return value >= from && (until === undefined || value <= until);
}

function referenceField(definition: FormDefinition): FieldDefinition | undefined {
  return definition.validity && fieldsById(definition).get(definition.validity.field);
}

/** The role that states the reference date. */
export function validityRole(definition: FormDefinition): RoleId | undefined {
  return referenceField(definition)?.role;
}

/** Whether the value is what the field holds: a real date, or a real month in a month field. */
function isReferenceDate(field: FieldDefinition | undefined, value: string): boolean {
  return field?.type === 'month' ? isIsoMonth(value) : isIsoDate(value);
}

/** Whether a form version is valid for a reference date; never for a value that is no date. */
function validFor(definition: FormDefinition, value: string): boolean {
  return (
    definition.validity !== undefined &&
    isReferenceDate(referenceField(definition), value) &&
    withinValidity(value, definition.validity)
  );
}

/** As people read it; a value that is no date or month (a crafted file) as it stands. */
function shown(field: FieldDefinition | undefined, value: string): string {
  if (!isReferenceDate(field, value)) return value;
  if (field?.type === 'month') {
    const [year = '', month = ''] = value.split('-');
    return `${month}.${year}`;
  }
  return formatGermanDate(value);
}

/** "zuletzt überarbeitet am 04.11.2026 um 17:20" — or undefined for versions frozen without one. */
export function describeRevised(definition: Pick<FormDefinition, 'revised'>): string | undefined {
  const revised = definition.revised;
  if (revised === undefined) return undefined;
  return `zuletzt überarbeitet am ${formatGermanDate(revised.slice(0, 10))} um ${revised.slice(11, 16)}`;
}

/** "gilt für „Tag der Beschäftigungsaufnahme“ vom 01.01.2026 bis 31.12.2026" — or undefined. */
export function describeValidity(definition: FormDefinition): string | undefined {
  const validity = definition.validity;
  if (!validity) return undefined;
  const range =
    validity.until === undefined
      ? `ab ${formatGermanDate(validity.from)}`
      : `vom ${formatGermanDate(validity.from)} bis ${formatGermanDate(validity.until)}`;
  return `gilt für „${fieldLabel(definition, validity.field)}“ ${range}`;
}

/**
 * The reference date of this role's data as people read it, when it lies outside the validity or is
 * no date at all (a crafted file); undefined when the role does not state it, it is still empty, or
 * it fits.
 */
export function outsideValidity(
  definition: FormDefinition,
  role: RoleId,
  data: PartData,
): string | undefined {
  const validity = definition.validity;
  const field = referenceField(definition);
  if (!validity || field?.role !== role) return undefined;
  const value = data[validity.field];
  if (typeof value !== 'string' || validFor(definition, value)) return undefined;
  return shown(field, value);
}

/**
 * Another version of the same form among `forms` that is valid for the reference date (`YYYY-MM-DD`
 * or `YYYY-MM`), the highest one first — or undefined when the app has none for it (Tobias
 * 2026-11-14: a start in 2027 while only the 2026 version is published must not send the person
 * looking for a version that does not exist).
 */
export function versionValidFor(
  forms: readonly FormDefinition[],
  definition: FormDefinition,
  value: string,
): FormDefinition | undefined {
  return forms
    .filter(
      (other) =>
        other.id === definition.id &&
        other.version !== definition.version &&
        validFor(other, value),
    )
    .sort((a, b) => compareVersions(b.version, a.version))[0];
}

/**
 * This role's reference date lies outside the validity: what to do about it, with the versions the
 * app carries (`forms`); undefined when it fits or is not stated.
 */
export function outsideValidityAdviceFor(
  forms: readonly FormDefinition[],
  definition: FormDefinition,
  role: RoleId,
  data: PartData,
): string | undefined {
  const field = definition.validity?.field;
  const value = field === undefined ? undefined : data[field];
  if (typeof value !== 'string' || outsideValidity(definition, role, data) === undefined) {
    return undefined;
  }
  return outsideValidityAdvice(versionValidFor(forms, definition, value));
}

/** What to do about a reference date outside the validity: the version that fits, or none here. */
export function outsideValidityAdvice(other: FormDefinition | undefined): string {
  return other === undefined
    ? 'Für dieses Datum gibt es in dieser App noch keine Fassung dieses Fragebogens. Bitte wenden Sie sich an Ihre Kanzlei.'
    : `Für dieses Datum gilt die Fassung ${other.version} dieses Fragebogens: bitte damit einen neuen Fragebogen beginnen.`;
}
