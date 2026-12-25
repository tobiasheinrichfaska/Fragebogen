// Personalfragebogen 1.1.0: a change of an existing employment (Tobias 2026-11-24). A change of the
// Personengruppe or the Beitragsgruppen is a de-registration plus a registration, so the assessed
// employment "begins" at the change date; the whole questionnaire is filled with the state from
// then on. Fictitious people.
import { join } from 'node:path';
import { missingRequired, visibleFields } from '../../src/logic/form';
import {
  currentPart,
  createQuestionnaire,
  sealPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { outsideValidity } from '../../src/logic/validity';
import { note, ok, QUESTIONNAIRE_ID } from '../support/sample';
import { assess, shownValue, type Answers } from '../support/svCase';

const form110 = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.1.0.json')));
const fields = form110.definition.sections.flatMap((section) => section.fields);
const field = (id: string) => fields.find((f) => f.id === id);

const PERSON: Answers = {
  geburtsdatum: '1985-06-01',
  status: 'arbeitnehmer',
  grundsicherung: false,
  elternzeitAnderswo: false,
  bezugRente: false,
  weitereBeschaeftigung: false,
  krankenversicherung: 'gesetzlich',
  artLautVereinbarung: 'festeStelle',
};
const EMPLOYER: Answers = {
  agBeschaeftigungsbeginn: '2027-01-01',
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: '2000.00',
  agUeberJaeg: false,
  agBeschaeftigungsart: 'svpflichtig',
  agBefristet: false,
};
/** The other required answers of the employer part, so that it can be sealed. */
const EMPLOYER_REST: Answers = {
  agFirma: 'Beispiel Bau GmbH',
  agBetriebsnummer: '12345671',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agArbeitsortBundesland: 'BW',
  agTaetigkeit: 'Verkauf',
  agBeziehung: 'keine',
  agArbeitszeitform: 'teilzeit',
  agArbeitszeitmodell: 'wechselnd',
  agWochenstunden: '20',
  agArbeitstageProWoche: '5',
  agUrlaubstage: '24',
  agUrlaubBezug: 'tage5',
  agBav: 'keine',
  agSchwerbehinderung: 'nein',
};

const shown = (employer: Answers) =>
  visibleFields(
    form110.definition,
    'arbeitgeber',
    employer as Parameters<typeof visibleFields>[2],
  ).map((f) => f.id);

describe('Personalfragebogen 1.1.0: a change of an existing employment', () => {
  it('has the cause question with Neueinstellung preselected', () => {
    const f = field('agAnlass');
    expect(f?.type).toBe('choice');
    expect(f?.initial).toBe('neueinstellung');
    expect(f?.required).toBe(true);
    expect(f?.options?.map((o) => o.id)).toEqual(['neueinstellung', 'aenderung']);
  });

  it('asks nothing new for a Neueinstellung', () => {
    const ids = shown({ agAnlass: 'neueinstellung', ...EMPLOYER });
    expect(ids).toContain('agAnlass');
    expect(ids).toContain('agFrueherBeschaeftigt');
    expect(ids).not.toContain('agAenderungWas');
    expect(ids).not.toContain('agErsteintritt');
    expect(shown({ agAnlass: 'neueinstellung', agFrueherBeschaeftigt: true })).toContain(
      'agErsteintritt',
    );
  });

  it('asks for the change and the original start, not for an earlier employment', () => {
    const ids = shown({ agAnlass: 'aenderung', ...EMPLOYER });
    expect(ids).toContain('agAenderungWas');
    expect(ids).toContain('agErsteintritt');
    expect(ids).not.toContain('agFrueherBeschaeftigt');
  });

  it('seals the employer part of a change from 2027 and proposes 101 with the values of 2027', () => {
    const employer: Answers = {
      ...EMPLOYER,
      ...EMPLOYER_REST,
      agAnlass: 'aenderung',
      agAenderungWas: 'Wechsel vom Minijob in eine Stelle mit 2.000 € im Monat',
      agErsteintritt: '2019-04-01',
    };
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form110), form110, 'person'));
    for (const [id, v] of Object.entries(PERSON)) q = ok(setValue(q, form110, 'person', id, v));
    q = ok(startPart(q, form110, 'arbeitgeber'));
    for (const [id, v] of Object.entries(employer)) {
      q = ok(setValue(q, form110, 'arbeitgeber', id, v));
    }
    const data = currentPart(q, 'arbeitgeber')?.data ?? {};
    expect(outsideValidity(form110.definition, 'arbeitgeber', data)).toBeUndefined();
    expect(missingRequired(form110.definition, 'arbeitgeber', data)).toEqual([]);
    const sealed = ok(
      sealPart(q, form110, 'arbeitgeber', {
        nonce: 'd4'.repeat(16),
        systemNote: note('2026-12-15T09:00:00.000+01:00', '2026-12-15T08:00:00.000Z'),
        acknowledged: [],
      }),
    );
    expect(currentPart(sealed, 'arbeitgeber')?.status).toBe('sealed');
    expect(currentPart(sealed, 'arbeitgeber')?.data.agAnlass).toBe('aenderung');

    const r = assess(PERSON, employer, form110);
    expect(r.skipped).toEqual([]);
    expect(shownValue(r.pgr)).toMatch(/^101/);
  });

  it('assesses a change like a new employment starting at the change date', () => {
    const base = { ...EMPLOYER, agBeschaeftigungsart: 'minijob', agMonatsentgelt: '600.00' };
    const person = { ...PERSON, artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' };
    const neu = assess(person, { agAnlass: 'neueinstellung', ...base }, form110);
    const aenderung = assess(
      person,
      { agAnlass: 'aenderung', agAenderungWas: 'x', agErsteintritt: '2019-04-01', ...base },
      form110,
    );
    expect(shownValue(aenderung.pgr)).toBe(shownValue(neu.pgr));
    expect(shownValue(aenderung.bgr)).toBe(shownValue(neu.bgr));
  });

  it('reads the values of the year of the change (620 € is a Minijob from 2027, not in 2026)', () => {
    const person = { ...PERSON, artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' };
    const change = (start: string) =>
      assess(
        person,
        {
          ...EMPLOYER,
          agAnlass: 'aenderung',
          agAenderungWas: 'Entgelt',
          agErsteintritt: '2019-04-01',
          agBeschaeftigungsart: 'minijob',
          agMonatsentgelt: '620.00',
          agBeschaeftigungsbeginn: start,
        },
        form110,
      );
    expect(shownValue(change('2027-01-01').pgr)).toMatch(/^109/);
    expect(shownValue(change('2026-12-01').pgr)).not.toMatch(/^109/);
  });
});
