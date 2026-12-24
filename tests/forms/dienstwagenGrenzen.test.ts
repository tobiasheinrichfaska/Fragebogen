// Dienstwagen 1.1.0 and 1.2.0, audit follow-up: order of the dates, plausible limits, the contradiction in
// the special cases, and the person without an erste Tätigkeitsstätte. Fictitious data.
import { join } from 'node:path';
import { formCatalogue } from '../../src/logic/catalogue';
import { derive } from '../../src/logic/derivations';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { checkHints } from '../../src/logic/hints';
import { issueMessage } from '../../src/logic/issues';
import type { FieldDefinition, FieldValue, FormDefinition } from '../../src/logic/model';
import { transitionMessage } from '../../src/logic/session';
import {
  createQuestionnaire,
  setValue,
  startPart,
  type Transition,
} from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'dienstwagen', '1.1.0.json')));
const v120 = registeredFrom(readJson(join(FORMS_DIR, 'dienstwagen', '1.2.0.json')));
const fields = new Map(
  form.definition.sections.flatMap((section) => section.fields).map((f) => [f.id, f]),
);
const field = (id: string): FieldDefinition => {
  const found = fields.get(id);
  if (!found) throw new Error(id);
  return found;
};

function tryValues(role: string, values: Record<string, unknown>): Transition {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, role));
  let last: Transition = { ok: true, questionnaire: q } as Transition;
  for (const [id, raw] of Object.entries(values)) {
    last = setValue(q, form, role, id, raw);
    if (!last.ok) return last;
    q = last.questionnaire;
  }
  return last;
}

describe('Dienstwagen — date order', () => {
  const base = { agAntrieb: 'elektro', agErstzulassung: '01.03.2026' };

  it('refuses a registration in the future', () => {
    expect(tryValues('arbeitgeber', { agErstzulassung: '01.01.2999' }).ok).toBe(false);
    expect(tryValues('arbeitgeber', { agErstzulassung: '01.03.2026' }).ok).toBe(true);
  });

  it('refuses a first hand-over before the registration', () => {
    expect(tryValues('arbeitgeber', { ...base, agErstUeberlassung: '01.02.2026' }).ok).toBe(false);
    expect(tryValues('arbeitgeber', { ...base, agErstUeberlassung: '01.03.2026' }).ok).toBe(true);
  });

  it('refuses „Überlassen ab“ before the first hand-over', () => {
    const values = { ...base, agErstUeberlassung: '01.04.2026' };
    expect(tryValues('arbeitgeber', { ...values, agUeberlassenAb: '01.03.2026' }).ok).toBe(false);
    expect(tryValues('arbeitgeber', { ...values, agUeberlassenAb: '01.04.2026' }).ok).toBe(true);
  });
});

describe('Dienstwagen — limits', () => {
  it('bounds the numbers', () => {
    expect(field('agCo2')).toMatchObject({ min: 0, max: 500 });
    expect(field('agReichweite')).toMatchObject({ min: 0, max: 1500 });
    expect(field('entfernungKm')).toMatchObject({ min: 0, max: 999 });
    expect(field('entfernungKm').warnAbove).toBeGreaterThan(0);
    expect(tryValues('arbeitgeber', { agAntrieb: 'plugin', agCo2: '501' }).ok).toBe(false);
    expect(tryValues('arbeitgeber', { agAntrieb: 'plugin', agReichweite: '1501' }).ok).toBe(false);
    expect(tryValues('person', { entfernungKm: '1000' }).ok).toBe(false);
    expect(tryValues('person', { entfernungKm: '999' }).ok).toBe(true);
  });

  const hintIds = (values: Record<string, FieldValue>, of = form) => {
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, of), of, 'arbeitgeber'));
    for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, of, 'arbeitgeber', id, raw));
    return checkHints(q, of.definition).map((hint) => hint.id);
  };

  it('notes a list price of nothing or above 150.000 €', () => {
    expect(hintIds({ agListenpreis: '0' })).toContain('listenpreisUnplausibel');
    expect(hintIds({ agListenpreis: '150.001' })).toContain('listenpreisUnplausibel');
    expect(hintIds({ agListenpreis: '48.900' })).not.toContain('listenpreisUnplausibel');
    expect(hintIds({})).not.toContain('listenpreisUnplausibel');
  });

  // Tobias 2026-12-20: the days on site are asked, BMF 18.11.2021 Rz. 41 shortens the 15 drives.
  it.each([
    [1, 3],
    [2, 6],
    [3, 9],
    [4, 12],
  ])('names the drives of the 15 % pauschal at %i days a week on site', (days, drives) => {
    const values = { agSonderfaelle: ['wenigerTage'], agTageVorOrt: `tage${days}` };
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
    for (const [id, raw] of Object.entries(values))
      q = ok(setValue(q, form, 'arbeitgeber', id, raw));
    const hint = checkHints(q, form.definition).find((h) => h.id === `pauschaleTage${days}`);
    expect(hint?.message).toContain(`${drives} Fahrten im Monat`);
  });

  it('asks the days on site only after the special case is ticked', () => {
    expect(tryValues('arbeitgeber', { agTageVorOrt: 'tage3' }).ok).toBe(false);
  });

  it('lets „keiner davon“ stand alone', () => {
    expect(tryValues('arbeitgeber', { agSonderfaelle: ['keine', 'fahrtenbuch'] }).ok).toBe(false);
    expect(tryValues('arbeitgeber', { agSonderfaelle: ['keine'] }).ok).toBe(true);
  });

  // „wenigerTage“ has the hints pauschaleTage… (above) instead of one of its own.
  it('notes every special case with its own hint', () => {
    const expected: Record<string, string[]> = {
      fahrtenbuch: ['sonderfallFahrtenbuch'],
      einzelbewertung: ['sonderfallEinzelbewertung'],
      wenigerTage: [],
      zuzahlung: ['sonderfallZuzahlung'],
      heimfahrten: ['sonderfallHeimfahrten'],
      fahrer: ['sonderfallFahrer'],
      mehrereNutzer: ['sonderfallMehrereNutzer'],
      ladestrom: ['sonderfallLadestrom'],
      gehaltsumwandlung: ['sonderfallGehaltsumwandlung'],
      keine: [],
    };
    for (const of of [form, v120]) {
      const options = of.definition.sections
        .flatMap((section) => section.fields)
        .find((f) => f.id === 'agSonderfaelle')?.options;
      const noted = (options ?? []).map(({ id }) => [
        id,
        hintIds({ agSonderfaelle: [id] }, of).filter((hint) => hint.startsWith('sonderfall')),
      ]);
      expect(Object.fromEntries(noted)).toEqual(expected);
    }
  });

  // Audit 2026-12-22 (finding 11): the message named „keiner davon“ whatever the option is called.
  it('names the option that stands alone in the refusal', () => {
    const refused = tryValues('arbeitgeber', { agSonderfaelle: ['keine', 'fahrtenbuch'] });
    if (refused.ok) throw new Error('accepted');
    expect(transitionMessage(form, refused).message).toBe(
      'Bitte „keiner davon“ nur allein wählen.',
    );
    const renamed = structuredClone(field('agSonderfaelle'));
    const keine = renamed.options?.find((option) => option.id === 'keine');
    if (keine) keine.label = 'Nichts davon';
    expect(issueMessage('choice.exclusive', renamed)).toBe(
      'Bitte „Nichts davon“ nur allein wählen.',
    );
    expect(formCatalogue(form, 'draft')).toContain('keiner davon (nur allein wählbar)');
  });

  it('allows an exclusive option only once and only in a multiple choice', () => {
    const changed = (change: (definition: FormDefinition) => void) => {
      const copy = structuredClone(form.definition) as FormDefinition;
      change(copy);
      return checkFormDefinition(copy).map((issue) => issue.message);
    };
    const find = (definition: FormDefinition, id: string) =>
      definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);
    expect(changed(() => undefined)).toEqual([]);
    expect(
      changed((d) => {
        const option = find(d, 'agSonderfaelle')?.options?.find((o) => o.id === 'fahrtenbuch');
        if (option) option.exclusive = true;
      }),
    ).toContain('at most one exclusive option');
    expect(
      changed((d) => {
        const option = find(d, 'agAntrieb')?.options?.[0];
        if (option) option.exclusive = true;
      }),
    ).toContain('only a multiple choice has an exclusive option');
  });
});

describe('Dienstwagen — the proposed rate', () => {
  const rate = (values: Record<string, FieldValue>, of = form) => {
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, of), of, 'arbeitgeber'));
    for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, of, 'arbeitgeber', id, raw));
    q = ok(startPart(q, of, 'person'));
    return derive(q, of.definition).find((r) => r.id === 'ansatz');
  };
  const electric = (anschaffung: string, preis: string) => ({
    agAntrieb: 'elektro',
    agListenpreis: preis,
    agSonderausstattung: '1.000',
    agAnschaffung: anschaffung,
    agErstUeberlassung: anschaffung,
  });

  it.each([
    ['31.12.2023', '59.000', '0,25 %'],
    ['31.12.2023', '59.001', '0,5 %'],
    ['01.01.2024', '69.000', '0,25 %'],
    ['30.06.2025', '69.001', '0,5 %'],
    ['01.07.2025', '99.000', '0,25 %'],
    ['01.07.2025', '99.001', '0,5 %'],
  ])('electric, acquired %s for %s', (day, preis, expected) => {
    expect(rate(electric(day, preis))).toMatchObject({ value: expected, check: true });
  });

  it.each([
    ['31.12.2021', '51', '40', '0,5 %'],
    ['01.01.2022', '51', '59', '1 %'],
    ['01.01.2025', '51', '79', '1 %'],
    ['01.01.2025', '50', '10', '0,5 %'],
  ])('plug-in handed over %s with %s g and %s km', (day, co2, km, expected) => {
    const values = { agAntrieb: 'plugin', agCo2: co2, agReichweite: km, agErstUeberlassung: day };
    expect(rate(values)?.value).toBe(expected);
  });

  it('proposes 1 % for a combustion engine and nothing certain before 2019', () => {
    expect(rate({ agAntrieb: 'verbrenner' })).toMatchObject({ value: '1 %', check: false });
    expect(rate({ agAntrieb: 'elektro', agErstUeberlassung: '31.12.2018' })?.value).toBe('prüfen');
  });

  // Audit 2026-12-23 (finding 14): „über der Grenze“ stood there for any price. For employees the
  // purchase does not matter, only the first hand-over (BMF 05.11.2021 Rz. 22).
  it.each([
    ['59.000', '0,25 %', 'innerhalb der Grenze'],
    ['59.001', '0,5 %', 'über der Grenze'],
  ])('electric, bought in 2018, first handed over in 2019, for %s', (preis, value, reason) => {
    const values = { ...electric('31.12.2018', preis), agErstUeberlassung: '01.01.2019' };
    for (const of of [form, v120]) {
      const proposal = rate(values, of);
      expect(proposal).toMatchObject({ value, check: true });
      expect(proposal?.reason).toContain(reason);
    }
  });

  // Audit 2026-12-23 (finding 13): 1 % stood there without „prüfen“ although private use is
  // forbidden (BMF 03.03.2022 Rz. 19; the drives to work keep their 0,03 %, Rz. 11).
  describe('1.2.0: private use forbidden', () => {
    const banned = { agPrivatnutzung: false, agErsteTaetigkeitsstaette: 'ja' };
    const cars: [string, Record<string, FieldValue>][] = [
      ['combustion engine', { agAntrieb: 'verbrenner' }],
      ['electric car', electric('01.07.2025', '40.000')],
      ['electric car before 2019', electric('31.12.2018', '40.000')],
    ];

    it.each(cars)('proposes no rate for a %s', (_name, car) => {
      const none = rate({ ...car, ...banned, agFahrtenWohnung: false }, v120);
      expect(none).toMatchObject({ value: 'entfällt', check: true });
      expect(none?.reason).not.toContain('0,03 %');
      const drives = rate({ ...car, ...banned, agFahrtenWohnung: true }, v120);
      expect(drives).toMatchObject({ value: 'entfällt', check: true });
      expect(drives?.reason).toContain('0,03 %');
    });

    it.each(cars)('keeps the rate of 1.1.0 for a %s when private use is allowed', (_name, car) => {
      const values = { ...car, agPrivatnutzung: true };
      expect(rate(values, v120)).toEqual({
        ...rate(values, form),
        source: v120.definition.derivations?.[0]?.source,
      });
    });
  });

  it('1.2.0 differs from 1.1.0 only by the two rules for the ban and their source', () => {
    const { derivations: before = [], ...old } = form.definition;
    const { derivations: after = [], ...next } = v120.definition;
    expect({ ...next, version: old.version, revised: old.revised }).toEqual(old);
    expect(after[0]?.rules?.slice(2)).toEqual(before[0]?.rules);
    expect({ ...after[0], rules: [], source: '' }).toEqual({ ...before[0], rules: [], source: '' });
  });
});

describe('Dienstwagen — facts date', () => {
  it('takes the validity from the day the facts apply', () => {
    expect(form.definition.validity?.field).toBe('agAngabenAb');
  });
});

describe('Dienstwagen — person without an erste Tätigkeitsstätte', () => {
  it('tells the person what to answer when none was named', () => {
    for (const id of ['ersteTaetigkeitsstaette']) {
      expect(field(id).help, id).toMatch(/Haben Sie keine/);
    }
  });

  it('names a place the person gives although the employer has none', () => {
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
    q = ok(setValue(q, form, 'arbeitgeber', 'agErsteTaetigkeitsstaette', 'keine'));
    q = ok(startPart(q, form, 'person'));
    q = ok(setValue(q, form, 'person', 'ersteTaetigkeitsstaette', 'Musterstraße 1, Musterstadt'));
    expect(checkHints(q, form.definition).map((h) => h.id)).toContain(
      'fahrtenOhneErsteTaetigkeitsstaette',
    );
  });
});

describe('Dienstwagen — the two questions about the purchase and the first hand-over', () => {
  it('cites § 52 Abs. 12 the same way in purpose and because', () => {
    const f = field('agAnschaffung');
    expect(f.purpose).toContain('§ 52 Abs. 12 Satz 4 bis 6 EStG');
    expect(f.because).toContain('§ 52 Abs. 12 Satz 4 bis 6 EStG');
    expect(f.because).not.toContain('Satz 5, 6');
  });

  it('explains how the two questions relate', () => {
    expect(field('agAnschaffung').because).toContain('erste Überlassung');
    expect(field('agErstUeberlassung').because).toContain('Kauf oder Leasingbeginn');
  });
});
