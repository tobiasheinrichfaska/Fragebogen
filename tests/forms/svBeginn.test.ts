// Personalfragebogen 1.3.0: a contract that starts before the first working day. The proposal for
// the start of the employment follows the kind of pay. Fictitious data.
import { join } from 'node:path';
import { derive, proposalLine } from '../../src/logic/derivations';
import { visibleFields } from '../../src/logic/form';
import { checkHints } from '../../src/logic/hints';
import type { FieldValue, Questionnaire } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.3.0.json')));
const field = (id: string) =>
  form.definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);

function employer(values: Record<string, FieldValue>, of = form): Questionnaire {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, of), of, 'arbeitgeber'));
  for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, of, 'arbeitgeber', id, raw));
  // The proposal waits for every role its rules read.
  return ok(startPart(q, of, 'person'));
}

// Monday 04.01.2027 in the contract, first working day Tuesday.
const answers = (entgelt: string, abweichend = true): Record<string, FieldValue> => ({
  agAnlass: 'neueinstellung',
  agBeschaeftigungsbeginn: '05.01.2027',
  agVertragsbeginnAbweichend: abweichend,
  ...(abweichend ? { agVertragsbeginn: '04.01.2027' } : {}),
  agEntgeltArt: entgelt,
});

const change: Record<string, FieldValue> = {
  agAnlass: 'aenderung',
  agBeschaeftigungsbeginn: '05.01.2027',
  agEntgeltArt: 'monatsentgelt',
};

const proposal = (values: Record<string, FieldValue>) =>
  derive(employer(values), form.definition).find((r) => r.id === 'svBeginn');
const hints = (values: Record<string, FieldValue>) =>
  checkHints(employer(values), form.definition).map((h) => h.id);

describe('Personalfragebogen 1.3.0 — start of the employment', () => {
  it.each([
    ['monatsentgelt', true, '2027-01-04', '04.01.2027'],
    ['ausbildungsverguetung', true, '2027-01-04', '04.01.2027'],
    ['stundenlohn', true, '2027-01-05', '05.01.2027'],
    ['pauschale', true, '2027-01-05', '05.01.2027'],
    ['keines', true, 'prüfen', 'prüfen'],
    ['monatsentgelt', false, '2027-01-05', '05.01.2027'],
  ])('%s, differing contract start: %s', (entgelt, abweichend, stored, shown) => {
    const found = proposal(answers(entgelt, abweichend));
    expect(found).toMatchObject({ status: 'proposed', value: stored, check: abweichend });
    // Audit 2026-12-22 (finding 10): the value stays a stored date, the Kanzlei reads it in German.
    expect(found && proposalLine(found)).toMatch(new RegExp(`^[^:]+: ${shown} – `));
  });

  it('takes the day of the change for a change', () => {
    expect(proposal(change)?.value).toBe('2027-01-05');
  });

  // Audit 2026-12-23: a contract of 2020 got hints on a partial month and on pay from its start.
  it('asks a change neither for the start of the contract nor notes that it differs', () => {
    expect(
      visibleFields(form.definition, 'arbeitgeber', { agAnlass: 'aenderung' }).map((f) => f.id),
    ).not.toContain('agVertragsbeginnAbweichend');
    // Also with the answers given before the reason was set to a change.
    const q = ok(
      setValue(employer(answers('monatsentgelt')), form, 'arbeitgeber', 'agAnlass', 'aenderung'),
    );
    const noted = checkHints(q, form.definition).map((h) => h.id);
    for (const id of [
      'vertragsbeginnWeichtAb',
      'monatsentgeltErstAbArbeit',
      'vertragsbeginnAnderesJahr',
    ]) {
      expect(noted).not.toContain(id);
    }
  });

  it('refuses a contract that starts after the first working day', () => {
    const q = employer(answers('monatsentgelt'));
    const later = setValue(q, form, 'arbeitgeber', 'agVertragsbeginn', '06.01.2027');
    expect(later.ok).toBe(false);
  });

  it('asks whether the contract start differs instead of preselecting „Nein“', () => {
    expect(field('agVertragsbeginnAbweichend')).not.toHaveProperty('initial');
    expect(field('agVertragsbeginnAbweichend')).toMatchObject({ required: true });
  });

  it('notes a differing start, the fixed pay and two calendar years', () => {
    expect(hints(answers('monatsentgelt'))).toEqual(
      expect.arrayContaining(['vertragsbeginnWeichtAb', 'monatsentgeltErstAbArbeit']),
    );
    expect(hints(answers('monatsentgelt'))).not.toContain('vertragsbeginnAnderesJahr');
    expect(hints(answers('stundenlohn'))).not.toContain('monatsentgeltErstAbArbeit');
    expect(hints(answers('stundenlohn', false))).not.toContain('vertragsbeginnWeichtAb');
    expect(
      hints({
        ...answers('stundenlohn'),
        agVertragsbeginn: '31.12.2026',
      }),
    ).toContain('vertragsbeginnAnderesJahr');
  });

  it('adds what 1.2.0 did not say', () => {
    const before = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.2.0.json')));
    const q = employer(answers('monatsentgelt'), before);
    expect(derive(q, before.definition).map((r) => r.id)).not.toContain('svBeginn');
  });
});
