// Austritt draft 0.1.0, audit findings of 2026-12-02: the date of a Kündigung only on paper, further
// check hints, a reference and the bounds of the end date; later audit findings follow. Fictitious
// data.
import { join } from 'node:path';
import { missingRequired, visibleFields } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { checkHints } from '../../src/logic/hints';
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

function draftWith(values: Record<string, unknown>): Questionnaire {
  return Object.entries(values).reduce(
    (q, [id, value]) => ok(setValue(q, form, ROLE, id, value)),
    ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, ROLE)),
  );
}
const data = (q: Questionnaire) => currentPart(q, ROLE)?.data ?? {};
const hintIds = (q: Questionnaire) => checkHints(q, form.definition).map((h) => h.id);
const fieldOf = (id: string) =>
  form.definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);
const missing = (q: Questionnaire) => missingRequired(form.definition, ROLE, data(q));

const KUENDIGUNG = {
  agBeendigungsart: 'kuendigungArbeitgeber',
  agSonderfall: 'keiner',
  agEndeArbeitsverhaeltnis: '31.12.2026',
};
const BEFRISTUNG = {
  agBeendigungsart: 'befristung',
  agSonderfall: 'keiner',
  agEndeArbeitsverhaeltnis: '31.12.2026',
};

describe('date of the Kündigung only for a paper one', () => {
  it('is required only when the Kündigung was on paper', () => {
    expect(missing(draftWith({ ...KUENDIGUNG, agKuendigungForm: 'papier' }))).toContain(
      'agKuendigungDatum',
    );
    expect(missing(draftWith({ ...KUENDIGUNG, agKuendigungForm: 'anders' }))).not.toContain(
      'agKuendigungDatum',
    );
  });

  it('says in the texts what to enter and when to leave it empty', () => {
    const field = fieldOf('agKuendigungDatum');
    expect(field?.question).toBe('Datum der Kündigung (des Schreibens, sonst der Erklärung)');
    expect(field?.help).toBe('Bei mündlicher Kündigung leer lassen');
    expect(field?.required).toBe(false);
  });

  const ABGEMAHNT = {
    ...KUENDIGUNG,
    agKuendigungsgrund: 'verhaltensbedingt',
    agAbmahnung: true,
    agAbmahnungDatum: '10.11.2026',
  };

  it('keeps the follow-up rules quiet while the date is empty', () => {
    const q = draftWith({
      ...ABGEMAHNT,
      agKuendigungForm: 'anders',
      agKuendigungZugang: '20.11.2026',
    });
    expect(data(q).agAbmahnungDatum).toBe('2026-11-10');
    expect(hintIds(q)).not.toContain('schreibenNachZugang');
    expect(hintIds(q)).not.toContain('abmahnungNachKuendigung');
  });

  it('hints at an Abmahnung dated after the letter, not at an earlier one', () => {
    const letter = (date: string) =>
      hintIds(draftWith({ ...ABGEMAHNT, agKuendigungForm: 'papier', agKuendigungDatum: date }));
    expect(letter('09.11.2026')).toContain('abmahnungNachKuendigung');
    expect(letter('11.11.2026')).not.toContain('abmahnungNachKuendigung');
  });
});

describe('a new version is needed also for the open answers of the end', () => {
  const settled = { ...KUENDIGUNG, agResturlaubTage: '0', agUrlaubGenommenTage: '0' };
  it('stays quiet when everything else is settled', () => {
    expect(hintIds(draftWith(settled))).not.toContain('neueFassungNoetig');
  });
  it.each(['agEntgeltUeberEnde', 'agVorruhestand'])('%s = offen', (id) => {
    expect(hintIds(draftWith({ ...settled, [id]: 'offen' }))).toContain('neueFassungNoetig');
  });
});

describe('the end later than the end of the fixed term', () => {
  it('hints when the end lies after the original end (no extension)', () => {
    const base = { ...BEFRISTUNG, agBefristungVerlaengert: false };
    expect(hintIds(draftWith({ ...base, agBefristungUrspruenglichBis: '30.11.2026' }))).toContain(
      'endeNachBefristung',
    );
    expect(
      hintIds(draftWith({ ...base, agBefristungUrspruenglichBis: '31.12.2026' })),
    ).not.toContain('endeNachBefristung');
  });

  it('hints against the extended end after an extension', () => {
    const base = {
      ...BEFRISTUNG,
      agBefristungUrspruenglichBis: '30.06.2026',
      agBefristungVerlaengert: true,
      agBefristungAbschluss: '01.01.2026',
      agBefristungVerlaengertAm: '01.05.2026',
    };
    const late = hintIds(draftWith({ ...base, agBefristetBis: '30.11.2026' }));
    expect(late).toContain('endeNachBefristungVerlaengert');
    expect(late).not.toContain('endeNachBefristung');
    expect(hintIds(draftWith({ ...base, agBefristetBis: '31.12.2026' }))).not.toContain(
      'endeNachBefristungVerlaengert',
    );
  });

  // Audit 2026-12-23: the contract names only the expected end there, a later one is normal.
  it('says nothing for a term fixed by its purpose', () => {
    const zweck = { ...BEFRISTUNG, agBefristungsart: 'zweck' };
    expect(
      hintIds(
        draftWith({
          ...zweck,
          agBefristungUrspruenglichBis: '30.11.2026',
          agBefristungVerlaengert: false,
        }),
      ),
    ).not.toContain('endeNachBefristung');
    expect(
      hintIds(
        draftWith({
          ...zweck,
          agBefristungUrspruenglichBis: '30.06.2026',
          agBefristungVerlaengert: true,
          agBefristungAbschluss: '01.01.2026',
          agBefristungVerlaengertAm: '01.05.2026',
          agBefristetBis: '30.11.2026',
        }),
      ),
    ).not.toContain('endeNachBefristungVerlaengert');
  });

  // A fixed-term contract ended by a Kündigung still names the end of its term.
  it('says nothing for another kind of ending', () => {
    const original = {
      ...KUENDIGUNG,
      agBefristet: true,
      agBefristungUrspruenglichBis: '30.11.2026',
      agBefristungVerlaengert: false,
    };
    expect(hintIds(draftWith(original))).not.toContain('endeNachBefristung');
    const extended = {
      ...KUENDIGUNG,
      agBefristet: true,
      agBefristungUrspruenglichBis: '30.06.2026',
      agBefristungVerlaengert: true,
      agBefristetBis: '30.11.2026',
    };
    expect(hintIds(draftWith(extended))).not.toContain('endeNachBefristungVerlaengert');
  });
});

it('cites the Drittschuldnererklärung and the Pfändungsschutz correctly', () => {
  const hint = form.definition.checkHints?.find((h) => h.id === 'pfaendungNeu');
  expect(hint?.source).toBe('§ 840 ZPO; §§ 850 ff. ZPO');
  expect(fieldOf('agPfaendungNeu')?.purpose).toContain('§ 840 ZPO; §§ 850 ff. ZPO');
  expect(fieldOf('agPfaendungNeu')?.purpose).not.toContain('850i');
});

it('bounds the end date to 2000 until 2036', () => {
  const q = draftWith({ agBeendigungsart: 'befristung' });
  expect(fieldOf('agEndeArbeitsverhaeltnis')).toMatchObject({
    minDate: '2000-01-01',
    maxDate: '2036-12-31',
  });
  expect(setValue(q, form, ROLE, 'agEndeArbeitsverhaeltnis', '31.12.1999')).toMatchObject({
    ok: false,
  });
  expect(setValue(q, form, ROLE, 'agEndeArbeitsverhaeltnis', '01.01.2037')).toMatchObject({
    ok: false,
  });
  expect(setValue(q, form, ROLE, 'agEndeArbeitsverhaeltnis', '31.12.2036').ok).toBe(true);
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
  const PERIOD = ['agKuendigungsfrist', 'agKuendigungsfristZum'];
  const visible = (q: Questionnaire) =>
    visibleFields(form.definition, ROLE, data(q)).map((f) => f.id);

  it.each(['kuendigungArbeitgeber', 'kuendigungPerson', 'aufhebungsvertrag'])(
    'takes „keine Frist“ and then asks no length and no end date: %s',
    (agBeendigungsart) => {
      const q = draftWith({ ...KUENDIGUNG, agBeendigungsart, agKuendigungsfristEinheit: 'keine' });
      expect(visible(q)).toContain('agKuendigungsfristEinheit');
      for (const id of PERIOD) {
        expect(visible(q)).not.toContain(id);
        expect(missing(q)).not.toContain(id);
      }
      expect(hintIds(q)).toContain('ausbildungProbezeitOhneFrist');
    },
  );

  it('asks length and end date for every real unit, and still refuses a length of 0', () => {
    const units = fieldOf('agKuendigungsfristEinheit')?.options?.map((o) => o.id) ?? [];
    expect(units).toEqual(['kalendertage', 'werktage', 'wochen', 'monate', 'keine']);
    for (const agKuendigungsfristEinheit of units.filter((id) => id !== 'keine')) {
      const q = draftWith({ ...KUENDIGUNG, agKuendigungsfristEinheit });
      expect(missing(q)).toEqual(expect.arrayContaining(PERIOD));
      expect(setValue(q, form, ROLE, 'agKuendigungsfrist', '0')).toMatchObject({ ok: false });
      expect(hintIds(q)).not.toContain('ausbildungProbezeitOhneFrist');
    }
  });

  it('does not call an end within a week too short then', () => {
    const short = {
      ...KUENDIGUNG,
      agKuendigungArt: 'ordentlich',
      agKuendigungZugang: '30.12.2026',
    };
    expect(hintIds(draftWith(short))).toContain('fristSehrKurz');
    expect(hintIds(draftWith({ ...short, agKuendigungsfristEinheit: 'keine' }))).not.toContain(
      'fristSehrKurz',
    );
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

// December 2026: two pairs of answers that cannot both be true.
describe('fristlos with a later end, § 1a KSchG without its offer', () => {
  const fristlos = (end: string) =>
    draftWith({
      ...KUENDIGUNG,
      agEndeArbeitsverhaeltnis: end,
      agKuendigungArt: 'fristlos',
      agKuendigungZugang: '15.12.2026',
    });
  it('asks about an end after the day of receipt only', () => {
    expect(hintIds(fristlos('16.12.2026'))).toContain('fristlosMitSpaeteremEnde');
    expect(hintIds(fristlos('15.12.2026'))).not.toContain('fristlosMitSpaeteremEnde');
  });

  const operational = {
    ...KUENDIGUNG,
    agKuendigungArt: 'ordentlich',
    agKuendigungZugang: '30.11.2026',
    agKuendigungsgrund: 'betriebsbedingt',
    agAbfindung: 'ja',
    agAbfindungGrundlage: 'kschg1a',
  };
  it('asks where the offer was denied or could not be made', () => {
    const offered = (yes: boolean) =>
      hintIds(draftWith({ ...operational, agAbfindungsangebot1a: yes }));
    expect(offered(false)).toContain('abfindung1aOhneAngebot');
    expect(offered(true)).not.toContain('abfindung1aOhneAngebot');
    expect(
      hintIds(draftWith({ ...operational, agKuendigungsgrund: 'verhaltensbedingt' })),
    ).toContain('abfindung1aOhneAngebot');
  });
});
