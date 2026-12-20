// `fromRole.onlyTaken` (Tobias 2026-12-20): another role's decision a role's conditions read,
// without ever asking that role. Shown on Dienstwagen 1.1.0. Fictitious data.
import { join } from 'node:path';
import { visibleFields } from '../../src/logic/form';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import type { FieldDefinition, FormDefinition } from '../../src/logic/model';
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

  it('exists for the person only once the employer’s sealed part decides it', () => {
    const own = (data: Record<string, unknown>) =>
      visibleFields(form.definition, 'person', data as never).map((f) => f.id);
    expect(own({})).not.toContain('fahrtenErlaubt');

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
    q = ok(
      sealPart(q, form, 'arbeitgeber', {
        nonce: '0a'.repeat(16),
        systemNote: note('2026-03-20T10:00:00+01:00', '2026-03-20T09:00:00Z'),
        acknowledged: [],
        signature: { method: 'drawn', strokes: STROKES },
      }),
    );
    q = adoptFromOtherRoles(ok(startPart(q, form, 'person')), form, 'person').questionnaire;

    const data = currentPart(q, 'person')?.data ?? {};
    expect(data).toMatchObject({ fahrtenErlaubt: false, arbeitgeberTaetigkeitsstaette: 'ja' });
    // The employer forbids the drives: nothing about them is asked.
    expect(own(data)).not.toContain('wohnungAnschrift');
    expect(own(data)).not.toContain('entfernungKm');
  });
});
