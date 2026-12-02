// Dienstwagen draft 0.1.0, audit follow-up: order of the dates, plausible limits, the contradiction in
// the special cases, and the person without an erste Tätigkeitsstätte. Fictitious data.
import { join } from 'node:path';
import { checkHints } from '../../src/logic/hints';
import type { FieldDefinition, FieldValue } from '../../src/logic/model';
import {
  createQuestionnaire,
  setValue,
  startPart,
  type Transition,
} from '../../src/logic/questionnaire';
import { DRAFTS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(DRAFTS_DIR, 'dienstwagen', '0.1.0.json')));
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

describe('Dienstwagen draft — date order', () => {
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

describe('Dienstwagen draft — limits', () => {
  it('bounds the numbers', () => {
    expect(field('agCo2')).toMatchObject({ min: 0, max: 500 });
    expect(field('agReichweite')).toMatchObject({ min: 0, max: 1500 });
    expect(field('entfernungKm')).toMatchObject({ min: 0, max: 999 });
    expect(field('entfernungKm').warnAbove).toBeGreaterThan(0);
    expect(tryValues('arbeitgeber', { agAntrieb: 'plugin', agCo2: '501' }).ok).toBe(false);
    expect(tryValues('arbeitgeber', { agAntrieb: 'plugin', agReichweite: '1501' }).ok).toBe(false);
    expect(tryValues('person', { fahrtenWohnung: true, entfernungKm: '1000' }).ok).toBe(false);
    expect(tryValues('person', { fahrtenWohnung: true, entfernungKm: '999' }).ok).toBe(true);
  });

  const hintIds = (values: Record<string, FieldValue>) => {
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
    for (const [id, raw] of Object.entries(values))
      q = ok(setValue(q, form, 'arbeitgeber', id, raw));
    return checkHints(q, form.definition).map((hint) => hint.id);
  };

  it('notes a list price of nothing or above 150.000 €', () => {
    expect(hintIds({ agListenpreis: '0' })).toContain('listenpreisUnplausibel');
    expect(hintIds({ agListenpreis: '150.001' })).toContain('listenpreisUnplausibel');
    expect(hintIds({ agListenpreis: '48.900' })).not.toContain('listenpreisUnplausibel');
    expect(hintIds({})).not.toContain('listenpreisUnplausibel');
  });

  it('notes „keiner davon“ together with another special case', () => {
    expect(hintIds({ agSonderfaelle: ['keine', 'fahrtenbuch'] })).toContain(
      'sonderfaelleWiderspruch',
    );
    expect(hintIds({ agSonderfaelle: ['keine'] })).not.toContain('sonderfaelleWiderspruch');
    expect(hintIds({ agSonderfaelle: ['fahrtenbuch', 'fahrer'] })).not.toContain(
      'sonderfaelleWiderspruch',
    );
  });
});

describe('Dienstwagen draft — person without an erste Tätigkeitsstätte', () => {
  it('tells the person what to answer when none was named', () => {
    for (const id of ['ersteTaetigkeitsstaette', 'fahrtenWohnung']) {
      expect(field(id).help, id).toMatch(/keine erste Tätigkeitsstätte/);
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

describe('Dienstwagen draft — the two questions about the purchase and the first hand-over', () => {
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
