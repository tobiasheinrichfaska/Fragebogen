// Personalfragebogen draft 1.4.0, decision of Tobias of 2026-12-25: everyone is asked about a Pension.
// Here only how the answer comes over from an older file; the proposals and hints stand as cases in
// tests/faelle/personalfragebogen/. Fictitious persons.
import { prefillFrom } from '../../src/logic/prefill';
import { createQuestionnaire, currentPart, presetOf } from '../../src/logic/questionnaire';
import type { Answers } from '../support/svCase';
import { before, form, person, withBoth } from '../support/svRegeln';

it('a Pension comes over from a file of 1.3.0, where only „im Ruhestand“ was asked', () => {
  const from = (p: Answers) => {
    const { questionnaire } = prefillFrom(
      createQuestionnaire('7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', form),
      form,
      withBoth(p, {}, before),
      before,
    );
    const part = currentPart(questionnaire, 'person');
    if (part === undefined) throw new Error('person');
    return [part.data.bezugPension, presetOf(part, 'bezugPension') !== undefined];
  };
  expect(from(person({ status: 'ruhestand', bezugPension: true }))).toEqual([true, false]);
  // Never asked there: still the preselection, not an answer.
  expect(from(person())).toEqual([false, true]);
});
