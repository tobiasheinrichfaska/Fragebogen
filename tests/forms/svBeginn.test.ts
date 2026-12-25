// Personalfragebogen 1.3.0: a contract that starts before the first working day. The proposals and
// hints stand as cases in tests/faelle/personalfragebogen/beginn-der-beschaeftigung.json; here how the
// Kanzlei reads the date and what is new against 1.2.0. Fictitious data.
import { join } from 'node:path';
import { derive, proposalLine } from '../../src/logic/derivations';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const formOf = (version: string) =>
  registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', `${version}.json`)));

/** Monday 04.01.2027 in the contract, first working day Tuesday. */
function proposed(version: string, entgelt: string) {
  const form = formOf(version);
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
  for (const [id, raw] of Object.entries({
    agAnlass: 'neueinstellung',
    agBeschaeftigungsbeginn: '05.01.2027',
    agVertragsbeginnAbweichend: true,
    agVertragsbeginn: '04.01.2027',
    agEntgeltArt: entgelt,
  })) {
    q = ok(setValue(q, form, 'arbeitgeber', id, raw));
  }
  // The proposal waits for every role its rules read.
  return derive(ok(startPart(q, form, 'person')), form.definition).find((r) => r.id === 'svBeginn');
}

// Audit 2026-12-22 (finding 10): the value stays a stored date, the Kanzlei reads it in German.
it.each([
  ['monatsentgelt', '2027-01-04', '04.01.2027'],
  ['stundenlohn', '2027-01-05', '05.01.2027'],
  ['keines', 'prüfen', 'prüfen'],
])('reads the proposed start in German: %s', (entgelt, stored, shown) => {
  const found = proposed('1.3.0', entgelt);
  expect(found?.value).toBe(stored);
  expect(found && proposalLine(found)).toMatch(new RegExp(`^[^:]+: ${shown} – `));
});

it('adds what 1.2.0 did not say', () => {
  expect(proposed('1.2.0', 'monatsentgelt')).toBeUndefined();
});
