// Dienstwagen 1.3.0 (audit of December 2026, findings F3.0 and F3.1): the first hand-over also
// counts when only the drives to work were allowed (BMF 05.11.2021 Rz. 22), and the days on site are
// asked only for the 15 % pauschal (BMF 18.11.2021 Rz. 41). The cases themselves stand in
// tests/faelle/dienstwagen/; here are the texts, the definition and what a later change does. The
// privacy notice names the controller and the right to data portability (Art. 13 Abs. 1 Buchst. a,
// Abs. 2 Buchst. b DSGVO). Fictitious data.
import { dateOrderProblems } from '../../src/logic/dateOrder';
import { fieldsById } from '../../src/logic/form';
import { checkHints } from '../../src/logic/hints';
import type { FieldDefinition, FormDefinition } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { formVersion } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('dienstwagen', '1.3.0');
const before = formVersion('dienstwagen', '1.2.0');

const FIRST = 'agErstUeberlassungPrivat';
const FIRST_BEFORE = 'agErstUeberlassung';

const field = (id: string): FieldDefinition => {
  const found = fieldsById(form.definition).get(id);
  if (!found) throw new Error(id);
  return found;
};

describe('F3.0: the first hand-over for private drives or the drives to work', () => {
  it('names the drives to work', () => {
    const { label, question, help, because } = field(FIRST);
    expect(label).toContain('Arbeitsweg');
    expect(question).toContain('Arbeitsweg');
    expect(help).toContain('Fahrten zwischen Wohnung und erster Tätigkeitsstätte');
    expect(help).toContain('Familienheimfahrten');
    expect(because).toContain('Rz. 22');
    // 1.2.0 asked every employer for the day of a hand-over „zur Privatnutzung“, even one that never was.
    expect(fieldsById(before.definition).get(FIRST_BEFORE)?.label).toContain('zur Privatnutzung');
  });

  it('is asked after the permissions it depends on', () => {
    const order = form.definition.sections.flatMap((s) => s.fields).map((f) => f.id);
    expect(order.indexOf(FIRST)).toBeGreaterThan(order.indexOf('agFahrtenWohnung'));
  });

  // The meaning became wider, so an answer to the narrow question of an older file is asked anew.
  it('has a new field id', () => {
    const ids = [...fieldsById(form.definition).keys()];
    expect(ids).not.toContain(FIRST_BEFORE);
    expect([...fieldsById(before.definition).keys()]).not.toContain(FIRST);
  });

  it('names the later day once the earlier one is moved behind it', () => {
    const data = {
      agAntrieb: 'elektro',
      agPrivatnutzung: true,
      agAngabenAb: '2026-05-01',
      [FIRST]: '2026-06-01',
    };
    expect(
      dateOrderProblems(form.definition, 'arbeitgeber', data).map((problem) => problem.fieldId),
    ).toEqual([FIRST]);
  });
});

describe('F3.1: the days on site only for the 15 % pauschal', () => {
  it('drops the note when the pauschal is declined afterwards, and says why nothing was asked', () => {
    const chosen = Object.entries({
      agPrivatnutzung: false,
      agErsteTaetigkeitsstaette: 'ja',
      agFahrtenWohnung: true,
      agPauschal15: true,
      agSonderfaelle: ['wenigerTage'],
      agTageVorOrt: 'tage2',
    }).reduce(
      (q, [id, value]) => ok(setValue(q, form, 'arbeitgeber', id, value)),
      ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber')),
    );
    const declined = ok(setValue(chosen, form, 'arbeitgeber', 'agPauschal15', false));
    const [hint, ...more] = checkHints(declined, form.definition);
    expect(more.map(({ id }) => id)).toEqual(['einzelbewertungMoeglich']);
    expect(hint?.id).toBe('wenigerTageOhnePauschale');
    expect(hint?.message).toContain('0,03 % je Entfernungskilometer bleiben unverändert');
  });

  it('names the erste Tätigkeitsstätte in the special case', () => {
    const option = field('agSonderfaelle').options?.find((o) => o.id === 'wenigerTage');
    expect(option?.label).toContain('an der ersten Tätigkeitsstätte');
  });
});

// Tobias 2026-12-25: the form explains both methods for the drives to work, it does not ask for one.
it('names the limit from which the method per day driven is cheaper', () => {
  expect(field('agSonderfaelle').help).toContain('weniger als 15 Fahrtagen im Monat');
});

describe('the privacy notice', () => {
  const notice = (of = form) =>
    of.definition.infoBlocks.find((block) => block.id === 'datenschutz')?.text ?? '';
  const portability =
    /soweit die Verarbeitung auf dem Arbeitsvertrag beruht, das Recht, [^.]* zu erhalten \(Art\. 20 DSGVO\)/;
  const controller =
    'Verantwortlich ist Ihr Arbeitgeber. Seine Kontaktdaten und gegebenenfalls die seines Datenschutzbeauftragten stehen in der Datenschutzinformation für Beschäftigte';

  it('names the right to data portability, as in the Personalfragebogen', () => {
    expect(notice(before)).not.toMatch(portability);
    expect(notice()).toMatch(portability);
    expect(notice(formVersion('personalfragebogen', '1.3.0'))).toMatch(portability);
  });

  it('says who is responsible and where the contact details are', () => {
    expect(notice(before)).not.toContain(controller);
    expect(notice()).toContain(controller);
    expect(notice(formVersion('personalfragebogen', '1.3.0'))).toContain(controller);
  });
});

describe('Dienstwagen 1.3.0', () => {
  it('differs from 1.2.0 only where the findings are', () => {
    const plain = (definition: FormDefinition) =>
      new Map(definition.sections.flatMap((s) => s.fields).map((f) => [f.id, JSON.stringify(f)]));
    const old = plain(before.definition);
    const now = plain(form.definition);
    const changed = [...now.keys()].filter((id) => now.get(id) !== old.get(id));
    expect(changed).toEqual([
      'agAnschaffung',
      'agUeberlassenAb',
      FIRST,
      'agSonderfaelle',
      'agTageVorOrt',
    ]);
    expect([...old.keys()].filter((id) => !now.has(id))).toEqual([FIRST_BEFORE]);
    const rest = (definition: FormDefinition) => ({
      ...definition,
      version: '',
      revised: '',
      sections: [],
      checkHints: [],
      derivations: [],
      infoBlocks: definition.infoBlocks.filter((block) => block.id !== 'datenschutz'),
    });
    expect(rest(form.definition)).toEqual(rest(before.definition));
    const touched = [
      'wenigerTageOhnePauschale',
      'einzelbewertungMoeglich',
      'sonderfallEinzelbewertung',
      'pauschaleTage1',
      'pauschaleTage2',
      'pauschaleTage3',
      'pauschaleTage4',
    ];
    const others = (definition: FormDefinition) =>
      definition.checkHints?.filter((hint) => !touched.includes(hint.id));
    expect(others(form.definition)).toEqual(others(before.definition));
  });
});
