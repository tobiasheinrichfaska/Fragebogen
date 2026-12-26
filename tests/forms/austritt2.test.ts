// Austritt draft 0.1.0, audit findings of 2026-12-02: the date of a Kündigung only on paper, further
// references and the bounds of the end date; later audit findings follow. The cases stand in
// tests/faelle/austritt/; here are the texts, the definition and the takeover from another form.
import { join } from 'node:path';
import { missingRequired } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { Questionnaire } from '../../src/logic/model';
import { prefillFrom } from '../../src/logic/prefill';
import {
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { DRAFTS_DIR, FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form: RegisteredForm = registeredFrom(readJson(join(DRAFTS_DIR, 'austritt', '0.1.0.json')));
const ROLE = 'arbeitgeber';

const data = (q: Questionnaire) => currentPart(q, ROLE)?.data ?? {};
const fieldOf = (id: string) =>
  form.definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);
const missing = (q: Questionnaire) => missingRequired(form.definition, ROLE, data(q));

it('says in the texts what to enter and when to leave it empty', () => {
  const field = fieldOf('agKuendigungDatum');
  expect(field?.question).toBe('Datum der Kündigung (des Schreibens, sonst der Erklärung)');
  expect(field?.help).toBe('Bei mündlicher Kündigung leer lassen');
  expect(field?.required).toBe(false);
});

it('cites the Drittschuldnererklärung and the Pfändungsschutz correctly', () => {
  const hint = form.definition.checkHints?.find((h) => h.id === 'pfaendungNeu');
  expect(hint?.source).toBe('§ 840 ZPO; §§ 850 ff. ZPO');
  expect(fieldOf('agPfaendungNeu')?.purpose).toContain('§ 840 ZPO; §§ 850 ff. ZPO');
  expect(fieldOf('agPfaendungNeu')?.purpose).not.toContain('850i');
});

// Audit 2026-12-26: „nach sechs Monaten“ stood for both. The six months of § 173 Abs. 1 Nr. 1 SGB IX concern
// the Integrationsamt only; without the Schwerbehindertenvertretung a dismissal is void from the first day
// on (§ 178 Abs. 2 Satz 3 SGB IX; BAG 29.01.2026, 2 AZR 128/25).
it('names the Schwerbehindertenvertretung before every dismissal, the Integrationsamt after six months', () => {
  const text = form.definition.infoBlocks.find((b) => b.id === 'hinweisBesondererSchutz')?.text;
  expect(text).toContain(
    'ist diese vorher zu beteiligen, auch in den ersten sechs Monaten; sonst ist die Kündigung unwirksam (§ 178 Abs. 2 SGB IX)',
  );
  expect(text).toContain(
    'Nach sechs Monaten Beschäftigung braucht die Kündigung außerdem vorher die Zustimmung des Integrationsamts (§§ 168, 173 SGB IX)',
  );
});

it('bounds the end date to 2000 until 2036', () => {
  expect(fieldOf('agEndeArbeitsverhaeltnis')).toMatchObject({
    minDate: '2000-01-01',
    maxDate: '2036-12-31',
  });
});

// Audit 2026-12-24: at hiring „nein“ reads „Noch nicht“, here „Nein“ — taken over, the fixed term
// counted as never agreed in writing.
it('asks the form of the fixed term anew instead of taking the answer given at hiring', () => {
  const hiringForm = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.3.0.json')));
  const hiring = Object.entries({ agBefristet: true, agBefristungSchriftlich: 'nein' }).reduce(
    (q, [id, value]) => ok(setValue(q, hiringForm, ROLE, id, value)),
    ok(
      startPart(
        createQuestionnaire('7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', hiringForm),
        hiringForm,
        ROLE,
      ),
    ),
  );
  const { questionnaire } = prefillFrom(
    createQuestionnaire(QUESTIONNAIRE_ID, form),
    form,
    hiring,
    hiringForm,
  );
  expect(data(questionnaire).agBefristet).toBe(true);
  expect(data(questionnaire).agBefristungSchriftlich).toBeUndefined();
  expect(missing(questionnaire)).toContain('agBefristungSchriftlich');
});

// Audit 2026-12-24: § 22 Abs. 1 BBiG — in the probation of a training either side may give notice at
// any time without a period; the form demanded a period of at least 1.
describe('a dismissal in the probation of a training has no notice period', () => {
  // A new unit needs its case in tests/faelle/austritt/kuendigung.json.
  it('knows the units with a case of their own', () => {
    const units = fieldOf('agKuendigungsfristEinheit')?.options?.map((o) => o.id);
    expect(units).toEqual(['kalendertage', 'werktage', 'wochen', 'monate', 'keine']);
  });

  it('says so wherever the two weeks of an agreed probation are named', () => {
    const notice = form.definition.infoBlocks.find((b) => b.id === 'hinweisFristen')?.text;
    for (const text of [
      fieldOf('agKuendigungProbezeit')?.help,
      fieldOf('agKuendigungsfristEinheit')?.help,
      notice,
    ]) {
      expect(text).toContain('§ 22 Abs. 1 BBiG');
    }
  });
});

// Audit 2026-12-24: Abs. 5 is the right to terminate a contract for life or over five years.
it.each(['endeNachBefristung', 'endeNachBefristungVerlaengert'])(
  'cites the continuation after a fixed term correctly: %s',
  (id) => {
    const hint = form.definition.checkHints?.find((h) => h.id === id);
    expect(hint?.source).toBe('§ 15 Abs. 6 TzBfG');
  },
);

// Audit 2026-12-26: a termination agreement in a court settlement was called ineffective, although the
// settlement replaces the written form (§ 127a BGB).
it('takes a court settlement for the form of a termination agreement', () => {
  const field = fieldOf('agAufhebungsvertragForm');
  expect(field?.options?.find((o) => o.id === 'papier')?.label).toContain(
    'oder in einem gerichtlichen Vergleich',
  );
  const notice = form.definition.infoBlocks.find((b) => b.id === 'hinweisSchriftform')?.text;
  for (const text of [field?.help, notice]) {
    expect(text).toMatch(/gerichtlicher Vergleich [^.]*\(§ 127a BGB\)/);
  }
  // Nowhere else is paper called the only form of it (audit 2026-12-26: signature screen, legal note).
  const { signatureBasis, legalNotes } = form.definition;
  for (const text of [signatureBasis, ...legalNotes]) {
    if (text?.includes('§ 623 BGB')) expect(text).toMatch(/Vergleich[^.]*§ 127a BGB/);
  }
  expect(signatureBasis).toContain('Aufhebungsvertrag');
});
