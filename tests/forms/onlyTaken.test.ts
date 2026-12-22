// `fromRole.onlyTaken` (Tobias 2026-12-20): another role's decision a role's conditions read,
// without ever asking that role. Shown on Dienstwagen 1.1.0. Fictitious data.
import { join } from 'node:path';
import { describeFieldRules, fieldsById, visibleFields } from '../../src/logic/form';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { interviewSteps } from '../../src/logic/interview';
import type { FieldDefinition, FormDefinition, Questionnaire } from '../../src/logic/model';
import {
  adoptFromOtherRoles,
  createQuestionnaire,
  currentPart,
  sealPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { note, ok, QUESTIONNAIRE_ID, STROKES } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'dienstwagen', '1.1.0.json')));

const changed = (change: (field: FieldDefinition) => void): FormDefinition => {
  const copy = structuredClone(form.definition) as FormDefinition;
  const field = copy.sections.flatMap((s) => s.fields).find((f) => f.id === 'fahrtenErlaubt');
  if (!field) throw new Error('fahrtenErlaubt');
  change(field);
  return copy;
};
const messages = (definition: FormDefinition) =>
  checkFormDefinition(definition).map((issue) => issue.message);

describe('a field that is only taken over', () => {
  it('may be neither changeable nor required', () => {
    expect(messages(form.definition)).toEqual([]);
    const wanted = 'a never asked field is neither changeable nor required';
    expect(messages(changed((f) => (f.required = true)))).toContain(wanted);
    expect(
      messages(
        changed((f) => {
          if (f.fromRole) f.fromRole.changeable = true;
        }),
      ),
    ).toContain(wanted);
  });

  // Audit 2026-12-22 (finding 4): what only a question uses was accepted on a never asked field.
  it.each([
    [
      'requiredIf',
      (f: FieldDefinition) => (f.requiredIf = { field: 'familienname', answered: true }),
    ],
    ['question', (f: FieldDefinition) => (f.question = 'Dürfen Sie die Fahrten machen?')],
    ['help', (f: FieldDefinition) => (f.help = 'Steht im Vertrag.')],
    ['voluntary', (f: FieldDefinition) => (f.voluntary = true)],
    ['masterData', (f: FieldDefinition) => (f.masterData = 'fahrtenErlaubt')],
    [
      'masterDataCases',
      (f: FieldDefinition) =>
        (f.masterDataCases = [
          { key: 'fahrten', label: 'Fahrten', when: { field: 'familienname', answered: true } },
        ]),
    ],
  ])('may have no %s', (key, change) => {
    expect(messages(changed(change))).toContain(`a never asked field has no ${key}`);
  });

  it('exists for the person only once the employer’s sealed part decides it', () => {
    expect(own({})).not.toContain('fahrtenErlaubt');
    const q = personAdopted(employerSealed());

    const data = currentPart(q, 'person')?.data ?? {};
    expect(data).toMatchObject({ fahrtenErlaubt: false, arbeitgeberTaetigkeitsstaette: 'ja' });
    // The employer forbids the drives: nothing about them is asked.
    expect(own(data)).not.toContain('wohnungAnschrift');
    expect(own(data)).not.toContain('entfernungKm');
  });

  // Audit 2026-12-22 (finding 1): a new version starts from the signed data without the marks of
  // what was taken over, so a value the employer's newer part no longer gives stayed behind and
  // the person was asked a question the form never asks.
  it('is taken out of a new version once the employer no longer gives it', () => {
    let q = personAdopted(employerSealed());
    q = ok(
      sealPart(q, form, 'person', {
        nonce: '0b'.repeat(16),
        systemNote: note('2026-03-21T10:00:00+01:00', '2026-03-21T09:00:00Z'),
        acknowledged: ['datenschutz', 'pflichten'],
        signature: { method: 'drawn', strokes: STROKES },
      }),
    );
    // The employer's next version names no erste Tätigkeitsstätte: the drives are not asked of it.
    q = ok(startPart(q, form, 'arbeitgeber'));
    q = ok(setValue(q, form, 'arbeitgeber', 'agErsteTaetigkeitsstaette', 'keine'));
    q = ok(setValue(q, form, 'arbeitgeber', 'agNutzungsverbot', null));
    q = sealedEmployer(q, '0c');

    const adoption = adoptFromOtherRoles(ok(startPart(q, form, 'person')), form, 'person');
    const data = currentPart(adoption.questionnaire, 'person')?.data ?? {};
    expect(adoption.withdrawn).toContain('fahrtenErlaubt');
    expect(data).not.toHaveProperty('fahrtenErlaubt');
    expect(data).toMatchObject({ arbeitgeberTaetigkeitsstaette: 'keine' });
    expect(own(data)).not.toContain('fahrtenErlaubt');
  });

  // Audit 2026-12-22 (finding 3): the catalogue said „immer“ next to „wird nie gefragt“.
  it('is described as never asked', () => {
    const field = fieldsById(form.definition).get('fahrtenErlaubt');
    if (!field) throw new Error('fahrtenErlaubt');
    expect(describeFieldRules(form.definition, field)).toEqual({
      input: 'nie gefragt, nur übernommen',
      requirement: 'keine Eingabe',
    });
  });

  it('is never a question, even with a value whose source is gone', () => {
    const steps = interviewSteps(form.definition, 'person', {
      data: { fahrtenErlaubt: false, arbeitgeberTaetigkeitsstaette: 'ja' },
    });
    const asked = steps.flatMap((step) => (step.kind === 'question' ? [step.fieldId] : []));
    expect(asked).not.toContain('fahrtenErlaubt');
    expect(asked).not.toContain('arbeitgeberTaetigkeitsstaette');
    expect(asked).toContain('familienname');
  });
});

function own(data: Record<string, unknown>): string[] {
  return visibleFields(form.definition, 'person', data as never).map((f) => f.id);
}

function sealedEmployer(questionnaire: Questionnaire, nonceByte: string): Questionnaire {
  return ok(
    sealPart(questionnaire, form, 'arbeitgeber', {
      nonce: nonceByte.repeat(16),
      systemNote: note('2026-03-20T10:00:00+01:00', '2026-03-20T09:00:00Z'),
      acknowledged: [],
      signature: { method: 'drawn', strokes: STROKES },
    }),
  );
}

function employerSealed(): Questionnaire {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
  for (const [id, raw] of Object.entries({
    agFirma: 'Beispiel Bau GmbH',
    agFamilienname: 'Musterfrau',
    agVorname: 'Erika',
    agKennzeichen: 'KA-B 1234',
    agFahrzeug: 'Beispielmarke Kombi',
    agErstzulassung: '01.03.2026',
    agListenpreis: '48.900',
    agSonderausstattung: '0',
    agAntrieb: 'verbrenner',
    agUeberlassenAb: '01.04.2026',
    agAngabenAb: '01.04.2026',
    agPrivatnutzung: true,
    agErsteTaetigkeitsstaette: 'ja',
    agErsteTaetigkeitsstaetteAnschrift: 'Musterstraße 1, 12345 Musterstadt',
    agFahrtenWohnung: false,
    agNutzungsverbot: 'arbeitsvertrag',
    agSonderfaelle: ['keine'],
  }))
    q = ok(setValue(q, form, 'arbeitgeber', id, raw));
  return sealedEmployer(q, '0a');
}

function personAdopted(questionnaire: Questionnaire): Questionnaire {
  return adoptFromOtherRoles(ok(startPart(questionnaire, form, 'person')), form, 'person')
    .questionnaire;
}
