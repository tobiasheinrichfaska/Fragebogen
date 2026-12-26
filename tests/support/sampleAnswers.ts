// Invented answers for any field, as a person would type or pick them: the walk over every form
// (tests/forms/walkWithNext.test.ts) tries them in order until the app takes one. The strategies
// reach different branches: "first" picks the first option and yes, "last" the last option and no,
// "lastYes" the last option and yes (e.g. a second account holder who must sign too).
import { dateOrderRules } from '../../src/logic/dateOrder';
import { formatGermanDate, isIsoDate } from '../../src/logic/dates';
import type { PartData } from '../../src/logic/form';
import { normalizeFieldValue } from '../../src/logic/normalize';
import type { FieldDefinition, FormDefinition, TextFormat } from '../../src/logic/model';
import { optionsOf } from '../../src/logic/options';

export type Strategy = 'first' | 'last' | 'lastYes';
export const STRATEGIES: readonly Strategy[] = ['first', 'last', 'lastYes'];

const TEXT_BY_FORMAT: Readonly<Record<TextFormat, readonly string[]>> = {
  postleitzahlDe: ['12345'],
  kldb2010: ['71402', '12345'],
  halbeSchritte: ['1', '1,5', '2'],
  steuerfaktor: ['0,912'],
  telefon: ['0721 123456'],
  email: ['erika@example.org'],
  bic: ['COBADEFFXXX'],
  steuernummer: ['12345/67890', '12/345/67890', '123/456/78901', '2181508150', '21815081508'],
  jahr: ['2026', '2025'],
  ziffern: ['1', '123'],
  kfzKennzeichen: ['KA-AB 123', 'KA AB 123'],
  glaeubigerId: ['DE98ZZZ09999999999'],
  mandatsreferenz: ['BSP-2026-001'],
};

// The date that dates a version (e.g. the start of employment) must lie in its validity; every
// form so far is valid in November 2026, and these days lie before any test run.
const VALIDITY_DATES = ['01.11.2026', '12.11.2026', '01.01.2026'];
// The birth date decides who is walked, whatever the day of the run: an adult, and in "last" on
// purpose someone of 16 (on the day the walk signs), so that the legal guardian is walked too.
const BIRTH_DATES: Readonly<Record<Strategy, readonly string[]>> = {
  first: ['17.05.1990'],
  last: ['15.06.2010'],
  lastYes: ['17.05.1990'],
};
// 31.12.2026 first: an end of a fixed term well after the start of 01.11.2026 (a term of under a
// week is a special case the forms refuse; the Personalfragebogen 1.0.0 still takes an end before
// the start). A field that allows no future day (maxDate "today") never gets it, also once that day
// has passed. A date bound to another one (notBefore/notAfter) tries that one's day last (the same
// day as a start would be a fixed term of under a week).
const FUTURE = '31.12.2026';
const PAST = ['17.05.1990', '01.11.2026', '01.01.2026', '12.11.2026', '01.01.2000'];
const RECENT = ['01.11.2026', '17.05.1990', '01.01.2026', '12.11.2026', '01.01.2000'];

function dates(field: FieldDefinition, strategy: Strategy): readonly string[] {
  if (field.id === 'geburtsdatum') return BIRTH_DATES[strategy];
  if (strategy === 'last') return RECENT;
  return field.maxDate === 'today' ? PAST : [FUTURE, ...PAST];
}

// A person paid by the hour with a calendar and a rate of their own for sickness, and one with a salary whose values are typed.
const HOURLY = {
  columns: [
    { id: 'c1', kind: 'stunden', number: '1000', label: 'Stundenlohn' },
    { id: 'c2', kind: 'betrag', number: null, label: 'Prämie' },
    { id: 'krankheitslohn', kind: 'krankheitslohn', number: null, label: 'Krankheitslohn' },
  ],
  rows: [
    {
      rowId: 'r1',
      number: '33',
      name: 'Max Beispiel',
      rates: { c1: '15', krankheitslohn: '16,5' },
      cells: { c2: '50' },
      days: ['2026-11-03:c1:8', '2026-11-04:c1:4', '2026-11-04:krank:4'],
    },
  ],
};
const SALARIED = {
  columns: [{ id: 'c1', kind: 'gehalt', number: null, label: 'Gehalt' }],
  rows: [{ rowId: 'r1', name: 'Erika Musterfrau', cells: { c1: '1500', urlaub: '2,5' } }],
};

const ordered = <T>(items: readonly T[], strategy: Strategy): T[] =>
  strategy === 'first' ? [...items] : [...items].reverse();

/** The raw answers to try for `field`, best first. */
export function candidates(
  definition: FormDefinition,
  field: FieldDefinition,
  strategy: Strategy,
  data: PartData = {},
): unknown[] {
  const validityField = definition.validity?.field;
  const boundDays = dateOrderRules(field).flatMap(([, other]) => {
    const day = data[other];
    return typeof day === 'string' && isIsoDate(day) ? [formatGermanDate(day)] : [];
  });
  switch (field.type) {
    case 'choice':
      return ordered(optionsOf(field), strategy).map((option) => option.id);
    case 'multiChoice': {
      const ids = optionsOf(field).map((option) => option.id);
      const singles = ordered(ids, strategy).map((id) => [id]);
      return strategy === 'first' ? singles : [ids, ...singles];
    }
    case 'boolean':
      return strategy === 'last' ? [false, true] : [true, false];
    case 'date':
      return [
        ...(field.id === validityField ? VALIDITY_DATES : dates(field, strategy)),
        ...boundDays,
      ];
    case 'month':
      return field.id === validityField ? ['11.2026'] : ['11.2026', '01.2026', '12.2025'];
    case 'money':
      return ordered(['1000', '3200'], strategy).concat(['450', '100']);
    case 'number': {
      const bounds = [field.min, field.max].filter((n): n is number => n !== undefined);
      return [...ordered(bounds, strategy), 1, 10, 40, 0].map(String);
    }
    case 'iban':
      return ['DE89370400440532013000'];
    case 'taxId':
      return ['86095742719'];
    case 'svNumber':
      return ['65170590M520'];
    case 'betriebsnummer':
      return ['12345671'];
    case 'text': {
      const texts = field.textFormat ? TEXT_BY_FORMAT[field.textFormat] : ['Beispiel'];
      return texts.map((text) =>
        field.maxLength === undefined ? text : text.slice(0, field.maxLength),
      );
    }
    case 'repeatGroup': {
      const row: Record<string, unknown> = { rowId: 'r1' };
      for (const column of field.columns ?? []) {
        const value = candidates(definition, column, strategy).find(
          (raw) => normalizeFieldValue(column, raw).ok,
        );
        if (value !== undefined) row[column.id] = value;
      }
      return [[row]];
    }
    case 'payrollTable':
      return [strategy === 'first' ? HOURLY : SALARIED];
    case 'file':
    case 'calendar':
      return [];
  }
}
