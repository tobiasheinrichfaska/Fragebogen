// Dienstwagen 1.3.0 (audit of December 2026, findings F3.0 and F3.1): the first hand-over also
// counts when only the drives to work were allowed (BMF 05.11.2021 Rz. 22), and the days on site are
// asked only for the 15 % pauschal (BMF 18.11.2021 Rz. 41). Each case is held against the published
// 1.2.0. The privacy notice names the controller and the right to data portability (Art. 13 Abs. 1
// Buchst. a, Abs. 2 Buchst. b DSGVO). Fictitious data.
import { dateOrderProblems } from '../../src/logic/dateOrder';
import { derive } from '../../src/logic/derivations';
import { fieldsById, missingRequired } from '../../src/logic/form';
import { checkHints } from '../../src/logic/hints';
import type { FieldDefinition, FormDefinition } from '../../src/logic/model';
import {
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { formVersion } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('dienstwagen', '1.3.0');
const before = formVersion('dienstwagen', '1.2.0');
type Values = Record<string, unknown>;

const FIRST = 'agErstUeberlassungPrivat';
const FIRST_BEFORE = 'agErstUeberlassung';

function employer(values: Values, of = form) {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, of), of, 'arbeitgeber'));
  for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, of, 'arbeitgeber', id, raw));
  return q;
}
const missing = (values: Values, of = form) =>
  missingRequired(
    of.definition,
    'arbeitgeber',
    currentPart(employer(values, of), 'arbeitgeber')?.data ?? {},
  );
const hints = (values: Values, of = form) =>
  checkHints(employer(values, of), of.definition).map((hint) => hint.id);
const rate = (values: Values, of = form) =>
  derive(ok(startPart(employer(values, of), of, 'person')), of.definition).find(
    (proposal) => proposal.id === 'ansatz',
  );
const field = (id: string): FieldDefinition => {
  const found = fieldsById(form.definition).get(id);
  if (!found) throw new Error(id);
  return found;
};

const WORKPLACE = { agErsteTaetigkeitsstaette: 'ja' };
const COMMUTING = { agPrivatnutzung: false, ...WORKPLACE, agFahrtenWohnung: true };
const PRIVATE = { agPrivatnutzung: true, ...WORKPLACE, agFahrtenWohnung: false };
const BANNED = { agPrivatnutzung: false, ...WORKPLACE, agFahrtenWohnung: false };
const FIELD_WORK = { agPrivatnutzung: false, agErsteTaetigkeitsstaette: 'keine' };
const FEWER = { agSonderfaelle: ['wenigerTage'] };
const drives = (agPauschal15: boolean) => ({ ...COMMUTING, agPauschal15, ...FEWER });

describe('F3.0: the first hand-over for private drives or the drives to work', () => {
  it.each(['elektro', 'plugin', 'brennstoff'])('names the drives to work for %s', (agAntrieb) => {
    expect(missing({ agAntrieb, ...COMMUTING })).toContain(FIRST);
    const { label, question, help, because } = field(FIRST);
    expect(label).toContain('Arbeitsweg');
    expect(question).toContain('Arbeitsweg');
    expect(help).toContain('Fahrten zwischen Wohnung und erster Tätigkeitsstätte');
    expect(help).toContain('Familienheimfahrten');
    expect(because).toContain('Rz. 22');
    // 1.2.0 asked this employer for the day of a hand-over „zur Privatnutzung“ that never was.
    expect(fieldsById(before.definition).get(FIRST_BEFORE)?.label).toContain('zur Privatnutzung');
  });

  it.each<[string, Values, boolean]>([
    ['private use allowed', PRIVATE, true],
    [
      'private use allowed, no erste Tätigkeitsstätte',
      { ...FIELD_WORK, agPrivatnutzung: true },
      true,
    ],
    ['only the drives to work', COMMUTING, true],
    ['neither allowed', BANNED, false],
    ['only business drives of a field worker', FIELD_WORK, false],
  ])('is asked where there is such a day: %s', (_case, use, asked) => {
    const car = { agAntrieb: 'elektro', ...use };
    expect(missing(car).includes(FIRST)).toBe(asked);
    expect(missing(car, before)).toContain(FIRST_BEFORE);
    expect(missing({ ...car, agAntrieb: 'verbrenner' })).not.toContain(FIRST);
  });

  it('is asked after the permissions it depends on', () => {
    const order = form.definition.sections.flatMap((s) => s.fields).map((f) => f.id);
    expect(order.indexOf(FIRST)).toBeGreaterThan(order.indexOf('agFahrtenWohnung'));
  });

  // The car was driven to work from 2018 on; private drives came in 2024 with another person.
  it('leaves the rate to be checked when the drives to work began before 2019', () => {
    const car = {
      agErstzulassung: '01.03.2018',
      agListenpreis: '50.000',
      agSonderausstattung: '0',
      agAntrieb: 'elektro',
      agAnschaffung: '01.03.2018',
      ...PRIVATE,
    };
    const old = rate({ ...car, [FIRST]: '01.04.2018' });
    expect(old).toMatchObject({ value: 'prüfen', check: true });
    expect(old?.reason).toContain('Arbeitsweg');
    expect(rate({ ...car, [FIRST]: '01.07.2024' })).toMatchObject({ value: '0,25 %', check: true });
  });

  it('proposes no rate without private use, whether the day is asked or not', () => {
    const car = { agAntrieb: 'elektro', agListenpreis: '50.000', agSonderausstattung: '0' };
    expect(rate({ ...car, ...BANNED })?.value).toBe('entfällt');
    const commuting = rate({ ...car, ...COMMUTING, [FIRST]: '01.04.2018' });
    expect(commuting?.value).toBe('entfällt');
    expect(commuting?.reason).toContain('Tag der ersten Überlassung');
  });

  // The meaning became wider, so an answer to the narrow question of an older file is asked anew.
  it('has a new field id', () => {
    const ids = [...fieldsById(form.definition).keys()];
    expect(ids).not.toContain(FIRST_BEFORE);
    expect([...fieldsById(before.definition).keys()]).not.toContain(FIRST);
  });

  it('keeps the order of the dates', () => {
    const problems = (values: Values) => {
      const q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
      const started = Object.entries({ agAntrieb: 'elektro', ...PRIVATE, ...values }).reduce(
        (next, [id, raw]) => {
          const result = setValue(next, form, 'arbeitgeber', id, raw);
          return result.ok ? result.questionnaire : next;
        },
        q,
      );
      const data = currentPart(started, 'arbeitgeber')?.data ?? {};
      return Object.keys(values).filter((id) => (data[id] ?? null) === null);
    };
    const dates = { agErstzulassung: '01.03.2026', agAngabenAb: '01.06.2026' };
    expect(problems({ ...dates, [FIRST]: '28.02.2026' })).toEqual([FIRST]);
    expect(problems({ ...dates, [FIRST]: '02.06.2026' })).toEqual([FIRST]);
    expect(problems({ ...dates, [FIRST]: '01.06.2026' })).toEqual([]);
    expect(problems({ ...dates, agUeberlassenAb: '28.02.2026' })).toEqual(['agUeberlassenAb']);
    // Handed over for business drives in March, private drives allowed from June on.
    expect(problems({ ...dates, agUeberlassenAb: '01.03.2026', [FIRST]: '01.06.2026' })).toEqual(
      [],
    );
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
  it.each<[string, Values, boolean]>([
    ['with the pauschal', drives(true), true],
    ['pauschal declined', drives(false), false],
    ['drives to work not allowed', { ...PRIVATE, ...FEWER }, false],
    ['no erste Tätigkeitsstätte', { ...FIELD_WORK, ...FEWER }, false],
  ])('asks the days: %s', (_case, values, asked) => {
    expect(missing(values).includes('agTageVorOrt')).toBe(asked);
    expect(missing(values, before)).toContain('agTageVorOrt');
  });

  it('keeps the note on the 15 drives with the pauschal', () => {
    expect(hints({ ...drives(true), agTageVorOrt: 'tage2' })).toEqual([
      'pauschaleTage2',
      'einzelbewertungMoeglich',
    ]);
  });

  it('drops the note when the pauschal is declined afterwards, and says why nothing was asked', () => {
    const q = employer({ ...drives(true), agTageVorOrt: 'tage2' });
    const declined = ok(setValue(q, form, 'arbeitgeber', 'agPauschal15', false));
    const [hint, ...more] = checkHints(declined, form.definition);
    expect(more.map(({ id }) => id)).toEqual(['einzelbewertungMoeglich']);
    expect(hint?.id).toBe('wenigerTageOhnePauschale');
    expect(hint?.message).toContain('0,03 % je Entfernungskilometer bleiben unverändert');
  });

  it('says nothing about drives that do not exist', () => {
    expect(hints({ ...FIELD_WORK, ...FEWER })).toEqual([]);
    expect(hints({ ...PRIVATE, ...FEWER })).toEqual([]);
  });

  it('names the erste Tätigkeitsstätte in the special case', () => {
    const option = field('agSonderfaelle').options?.find((o) => o.id === 'wenigerTage');
    expect(option?.label).toContain('an der ersten Tätigkeitsstätte');
  });
});

// Tobias 2026-12-25: the form explains both methods for the drives to work, it does not ask for one.
describe('0,03 % a month or 0,002 % per day driven', () => {
  const single = (pauschal: boolean) => ({
    ...COMMUTING,
    agPauschal15: pauschal,
    agSonderfaelle: ['wenigerTage', 'einzelbewertung'],
  });

  it('tells the employer about the second method with fewer than five days on site', () => {
    const hint = checkHints(employer(drives(false)), form.definition).find(
      ({ id }) => id === 'einzelbewertungMoeglich',
    );
    expect(hint?.message).toContain('auf Verlangen der Person');
    expect(hint?.message).toContain('Fahrtage mit Datum');
    expect(hints(drives(false), before)).not.toContain('einzelbewertungMoeglich');
  });

  it.each([true, false])('says no word on 0,03 %% once it is chosen (15 %% pauschal: %s)', (p) => {
    expect(hints(single(p))).toEqual(['sonderfallEinzelbewertung']);
    expect(missing(single(p))).not.toContain('agTageVorOrt');
    expect(missing(single(true), before)).toContain('agTageVorOrt');
  });

  // Audit of December 2026: with a logbook neither method applies (§ 8 Abs. 2 Satz 4 EStG).
  it('says no word on either method with a logbook', () => {
    const logbook = { agSonderfaelle: ['fahrtenbuch', 'wenigerTage'] };
    expect(hints({ ...drives(false), ...logbook })).toEqual(['sonderfallFahrtenbuch']);
    expect(hints({ ...drives(false), ...PRIVATE, agFahrtenWohnung: true, ...logbook })).toEqual([
      'sonderfallFahrtenbuch',
    ]);
  });

  it.each(['tage1', 'tage2', 'tage3', 'tage4'])(
    'counts the pauschal drives with a logbook and says the monthly rate does not apply (%s)',
    (agTageVorOrt) => {
      const values = {
        ...drives(true),
        agSonderfaelle: ['fahrtenbuch', 'wenigerTage'],
        agTageVorOrt,
      };
      const found = checkHints(employer(values), form.definition);
      const id = agTageVorOrt.replace('tage', 'pauschaleTage');
      expect(found.map((hint) => hint.id)).toEqual(['sonderfallFahrtenbuch', id]);
      // The text of 1.2.0 with this one addition.
      const old = before.definition.checkHints?.find((hint) => hint.id === id)?.message;
      expect(found[1]?.message).toBe(
        old?.replace(/\.$/, ' (mit einem Fahrtenbuch gelten sie nicht).'),
      );
    },
  );

  // Audit 2026-12-25: the check sheet of the PDF shows the proposal, but not the hint beside it.
  it.each(['verbrenner', 'hybrid', 'elektro', 'plugin', 'brennstoff'])(
    'proposes no share of the list price with a logbook: %s',
    (agAntrieb) => {
      const car = { agAntrieb, agListenpreis: '50.000', agSonderausstattung: '0', ...PRIVATE };
      const logbook = rate({ ...car, agSonderfaelle: ['fahrtenbuch'] });
      expect(logbook).toMatchObject({ value: 'entfällt', check: true });
      expect(logbook?.reason).toContain('§ 8 Abs. 2 Satz 4 EStG');
      expect(rate({ ...car, agSonderfaelle: ['keine'] })?.value).not.toBe('entfällt');
    },
  );

  it('keeps the rule for forbidden private use with a logbook, without its 0,03 %', () => {
    const car = { agAntrieb: 'verbrenner', agSonderfaelle: ['fahrtenbuch'] };
    expect(rate({ ...car, ...BANNED })?.reason).toContain('Privatnutzung nicht erlaubt');
    const commuting = rate({ ...car, ...COMMUTING });
    expect(commuting?.reason).toContain('Privatnutzung nicht erlaubt');
    expect(commuting?.reason).toContain('(mit einem Fahrtenbuch gelten sie nicht)');
  });

  it('names what the method needs', () => {
    const [hint] = checkHints(employer(single(false)), form.definition);
    expect(hint?.message).toContain('höchstens 180 Fahrten im Jahr');
    expect(hint?.message).toContain('nur die erklärten Tage');
    expect(field('agSonderfaelle').help).toContain('weniger als 15 Fahrtagen im Monat');
  });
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
