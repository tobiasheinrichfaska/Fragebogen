// docs/ki-anleitung-formulare.md is the prompt that lets any AI build or adapt a form: it must name
// every key and value the decoder knows, and its example must be a valid definition.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONDITION_OPERATORS } from '../../src/logic/conditions';
import {
  CHECK_HINT_KEYS,
  COMMON_CASE_KEYS,
  COMMON_CASES_KEYS,
  DERIVATION_KEYS,
  DERIVATION_RULE_KEYS,
  FIELD_KEYS,
  FORM_KEYS,
  FROM_ROLE_KEYS,
  INFO_BLOCK_KEYS,
  MASTER_DATA_CASE_KEYS,
  OPTION_KEYS,
  PAGE_KEYS,
  QUICK_ANSWER_KEYS,
  ROLE_KEYS,
  VALIDITY_KEYS,
  parseFormDefinition,
} from '../../src/logic/formDefinition';
import { HINT_TESTS } from '../../src/logic/hints';
import {
  ACKNOWLEDGEMENT_KINDS,
  FIELD_TYPES,
  SIGNATURE_POLICIES,
  SIGNATURE_REQUIREMENTS,
  TEXT_FORMATS,
} from '../../src/logic/model';

const doc = readFileSync(
  fileURLToPath(new URL('../../docs/ki-anleitung-formulare.md', import.meta.url)),
  'utf8',
);

describe('docs/ki-anleitung-formulare.md', () => {
  it.each([
    ['form keys', FORM_KEYS],
    ['role keys', ROLE_KEYS],
    ['field keys', FIELD_KEYS],
    ['field types', FIELD_TYPES],
    ['condition operators', CONDITION_OPERATORS],
    ['text formats', TEXT_FORMATS],
    ['signature policies', SIGNATURE_POLICIES],
    ['signature requirements', SIGNATURE_REQUIREMENTS],
    ['notice kinds', ACKNOWLEDGEMENT_KINDS],
    ['hint tests', Object.keys(HINT_TESTS)],
    ['role conditions', ['minorOnSigning', 'answer']],
  ])('names all %s', (_name, values) => {
    expect(values.filter((value) => !doc.includes(`\`${value}\``))).toEqual([]);
  });

  // Audit 2026-12-22 (finding 6): only the top-level keys were guarded, so `fromRole.onlyTaken`
  // went missing. A nested key may also appear as a JSON key (`"changeable": true`).
  it.each([
    ['check hint keys', CHECK_HINT_KEYS],
    ['derivation keys', DERIVATION_KEYS],
    ['derivation rule keys', DERIVATION_RULE_KEYS],
    ['common cases keys', COMMON_CASES_KEYS],
    ['common case keys', COMMON_CASE_KEYS],
    ['validity keys', VALIDITY_KEYS],
    ['notice keys', INFO_BLOCK_KEYS],
    ['table page keys', PAGE_KEYS],
    ['master-data case keys', MASTER_DATA_CASE_KEYS],
    ['quick answer keys', QUICK_ANSWER_KEYS],
    ['fromRole keys', FROM_ROLE_KEYS],
    ['option keys', OPTION_KEYS],
  ])('names all %s', (_name, values) => {
    const named = (key: string) =>
      doc.includes(`\`${key}\``) || doc.includes(`"${key}"`) || doc.includes(`\`${key}: `);
    expect(values.filter((key) => !named(key))).toEqual([]);
  });

  // Audit 2026-12-23 (cycle 7): the guide named `test` without its shape, which the decoder takes
  // only as { fn, args }.
  it('shows how a check hint names its test', () => {
    const shown = /"test": \{ "fn": "(\w+)", "args": \["\w+"(?:, "\w+")*\] \}/.exec(doc);
    expect(shown?.[1]).toBeDefined();
    expect(Object.keys(HINT_TESTS)).toContain(shown?.[1]);
  });

  it('shows a valid definition as its example', () => {
    const example = /```json\n([\s\S]*?)\n```/.exec(doc)?.[1];
    expect(example).toBeDefined();
    const parsed = parseFormDefinition(JSON.parse(example ?? '{}'));
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
  });
});
