// Personalfragebogen 1.4.0: who may be berufsmäßig although nothing says so (applicants for a place at
// university who first take up a dual course or a service, employees without another job), the employer's
// share of the vermögenswirksame Leistungen in the pay tests, and hints or questions that were missing
// or said too much (audit 2026-12-25). "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { fieldsById, visibleFields, type PartData } from '../../src/logic/form';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  employer,
  form,
  full,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  shortTerm,
  student,
  werkstudent,
} from '../support/svRegeln';

const { definition } = form;
const fields = fieldsById(definition);
const all = (p: Answers, a: Answers) =>
  `${proposals(p, a)} · ${shownValue(assess(p, a, form).uebergang)}`;
/** Everything the proposals say. */
const text = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr, r.uebergang].flatMap((d) => [d?.reason, ...(d?.detail ?? [])]).join('\n');
};
const asked = (answers: Answers) =>
  visibleFields(definition, 'person', person(answers) as PartData).map(({ id }) => id);
const message = (id: string) => definition.checkHints?.find((h) => h.id === id)?.message ?? '';

/** Two months from 01.07.2026. */
const sommer = (more: Answers = {}) =>
  shortTerm({
    agBeschaeftigungsbeginn: '2026-07-01',
    agKurzfristigBis: '2026-08-31',
    agBefristetBis: '2026-08-31',
    agKurzfristigArbeitstage: '43',
    agMonatsentgelt: '2500.00',
    ...more,
  });
const kurzesPraktikum = (more: Answers = {}) =>
  praktikum({
    agBeschaeftigungsbeginn: '2026-07-01',
    agPraktikumArt: 'orientierung',
    agPraktikumBis: '2026-08-31',
    agMonatsentgelt: '1500.00',
    agVorlesungszeitStunden: null,
    agNurSemesterferien: null,
    ...more,
  });
const kurzeWerkstudententaetigkeit = (more: Answers = {}) =>
  werkstudent({
    agBeschaeftigungsbeginn: '2026-07-01',
    agBefristet: true,
    agBefristetBis: '2026-08-31',
    ...more,
  });
const aushilfe = (more: Answers = {}) =>
  person({
    artLautVereinbarung: 'aushilfe',
    vorbeschJahr: false,
    ruhendeBeschaeftigung: 'nein',
    ...more,
  });
const praktikant = (more: Answers = {}) =>
  aushilfe({ artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig', ...more });
const hauptberuf: Answers = {
  weitereBeschaeftigung: true,
  weitereJobs: [
    {
      rowId: 'r1',
      jobArbeitgeber: 'Betrieb 1',
      jobArt: 'svpflichtig',
      jobSeit: '2025-01-01',
      jobEntgeltMonat: '3000.00',
    },
  ],
};

describe('Studienbewerber: what comes before or instead of an ordinary course (GfR B 2.3.3.2)', () => {
  const bewerber = (plan: string, more: Answers = {}) => ({
    ...more,
    geburtsdatum: '2007-05-17',
    status: 'studienbewerber',
    planNachSchule: plan,
  });

  it('asks for the plan instead of a start of studies nothing uses', () => {
    expect(asked({ status: 'studienbewerber' })).toContain('planNachSchule');
    expect(asked({ status: 'arbeitslos' })).not.toContain('planNachSchule');
    expect(fields.has('studienbeginnGeplant')).toBe(false);
    expect(fields.get('planNachSchule')?.question).not.toContain('nach der Schule');
  });

  it.each([
    ['studium', '110 · 0000', '110 · 0000'],
    ['ausbildung', '101 (p) · 3111 (p)', '101 (p) · 3111 (p)'],
    ['freiwilligendienst', '101 (p) · 3111 (p)', '101 (p) · 3111 (p)'],
    ['wehrdienst', '101 (p) · 3111 (p)', '101 (p) · 3111 (p)'],
    ['offen', '110 (p) · 0000 (p)', '110 (p) · 0000 (p)'],
  ])('%s: Aushilfe %s, Praktikum %s', (plan, helper, intern) => {
    expect(proposals(aushilfe(bewerber(plan)), sommer())).toBe(helper);
    expect(proposals(praktikant(bewerber(plan)), kurzesPraktikum())).toBe(intern);
    // Up to the Geringfügigkeitsgrenze it does not matter.
    const small = { agMonatsentgelt: '500.00' };
    expect(proposals(aushilfe(bewerber(plan)), sommer(small))).toBe('110 · 0000');
  });

  it('names the reason in a hint and asks for children', () => {
    expect(hints(aushilfe(bewerber('ausbildung')), sommer())).toContain('kurzfristigNachSchule');
    expect(asked(aushilfe(bewerber('ausbildung')))).toContain('kinder');
    expect(asked(aushilfe(bewerber('studium')))).not.toContain('kinder');
  });
});

describe('Arbeitnehmer without another job (GfR B 2.3.3, 2.3.3.1)', () => {
  it('keeps 110 for a job of two months above the limit, but asks for a check', () => {
    const jobs: [Answers, Answers][] = [
      [aushilfe(), sommer()],
      [praktikant(), kurzesPraktikum()],
      [aushilfe({ artLautVereinbarung: 'werkstudent' }), kurzeWerkstudententaetigkeit()],
    ];
    for (const [p, a] of jobs) {
      expect(all(p, a)).toBe('110 (p) · 0000 (p) · 0 (p)');
      expect(text(p, a)).toMatch(/keine andere Beschäftigung.*B 2\.3\.3\.1/);
      expect(all({ ...p, ...hauptberuf }, a)).toBe('110 · 0000 · 0');
      expect(all(p, { ...a, agMonatsentgelt: '500.00' })).toBe('110 · 0000 · 0');
    }
  });

  it('changes nothing where the status or an answer already decides', () => {
    expect(proposals(aushilfe({ status: 'haushalt' }), sommer())).toBe('110 · 0000');
    for (const more of [
      { grundsicherung: true },
      { elternzeitAnderswo: true, ruhendeBeschaeftigung: null },
      { ruhendeBeschaeftigung: 'unbezahlterUrlaub' },
    ]) {
      expect(proposals(aushilfe(more), sommer())).toBe('101 (p) · 3111 (p)');
      expect(proposals(praktikant(more), kurzesPraktikum())).toBe('101 (p) · 3111 (p)');
      expect(hints(aushilfe(more), sommer())).not.toContain('kurzfristigOhneHauptberuf');
    }
  });

  it('names it in a hint, only above the limit', () => {
    expect(hints(aushilfe(), sommer())).toContain('kurzfristigOhneHauptberuf');
    expect(hints(aushilfe(hauptberuf), sommer())).not.toContain('kurzfristigOhneHauptberuf');
    expect(hints(aushilfe(), sommer({ agMonatsentgelt: '500.00' }))).not.toContain(
      'kurzfristigOhneHauptberuf',
    );
    expect(hints(praktikant(), kurzesPraktikum())).toContain('praktikumBerufsmaessig');
    expect(hints(praktikant(hauptberuf), kurzesPraktikum())).not.toContain(
      'praktikumBerufsmaessig',
    );
  });
});

describe('children of someone whose Aushilfe may be berufsmäßig', () => {
  it('asks for them with „etwas anderes“ and without another job', () => {
    expect(asked(aushilfe({ status: 'sonstiges' }))).toContain('kinder');
    expect(asked(aushilfe())).toContain('kinder');
    expect(asked(aushilfe(hauptberuf))).not.toContain('kinder');
    expect(asked(aushilfe({ status: 'haushalt' }))).not.toContain('kinder');
  });
});

describe('RV exemption of a minor (GfR 2026 Anlage 2 and 3)', () => {
  it('says who signs the application', () => {
    const rule = 'Bei Minderjährigen unterschreibt die gesetzliche Vertretung den Antrag.';
    for (const id of ['rvBefreiungWunsch', 'agRvBefreiungEingang']) {
      expect(fields.get(id)?.help, id).toContain(rule);
    }
    expect(definition.legalNotes?.join(' ')).toContain(rule);
  });
});

// § 2 Abs. 6 5. VermBG: vermögenswirksame Leistungen are Arbeitsentgelt.
describe('the employer pays towards the vermögenswirksame Leistungen', () => {
  const vwl = (betrag: string): Answers => ({
    agVwl: true,
    agVwlArbeitgeber: betrag,
    agVwlSparrate: '40.00',
  });
  const main = person();

  it('asks for a check where its share decides about the Minijob', () => {
    const p = person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' });
    const at = (pay: string, share?: string) =>
      minijob({ agMonatsentgelt: pay, ...(share === undefined ? {} : vwl(share)) });
    expect(all(p, at('603.00'))).toBe('109 · 6100 · 0');
    expect(all(p, at('603.00', '26.59'))).toBe('109 (p) · 6100 (p) · 0 (p)');
    expect(text(p, at('603.00', '26.59'))).toMatch(/vermögenswirksamen Leistungen.*„101“/);
    expect(all(p, at('576.41', '26.59'))).toBe('109 · 6100 · 0');
    expect(all(p, at('576.42', '26.59'))).toBe('109 (p) · 6100 (p) · 0 (p)');
  });

  it('asks for a check at the end of the Übergangsbereich and at the JAEG', () => {
    const at = (pay: string, share: string, more: Answers = {}) =>
      employer({ agMonatsentgelt: pay, ...vwl(share), ...more });
    expect(all(main, at('1980.00', '40.00'))).toBe('101 · 1111 · 1 (p)');
    expect(all(main, at('1960.00', '40.00'))).toBe('101 · 1111 · 1');
    // 12 × 6.430 € = 77.160 €, with 40 € a month 77.640 €; the limit of 2026 is 77.400 €.
    expect(all(main, at('6430.00', '40.00'))).toBe('101 · 1111 (p) · 0');
    expect(all(main, at('6400.00', '40.00'))).toBe('101 · 1111 · 0');
  });

  it('leaves a short-term job alone, whose pay does not decide', () => {
    expect(all(aushilfe(hauptberuf), sommer({ agMonatsentgelt: '603.00', ...vwl('26.59') }))).toBe(
      '110 · 0000 · 0',
    );
  });

  it('says what the monthly pay contains, and names other pay in a Minijob', () => {
    for (const id of ['agMonatsentgelt', 'agErwartetMonat']) {
      expect(fields.get(id)?.help, id).toMatch(/Zulagen.*Sachbezüge/);
    }
    const id = 'weitereBezuegeImMinijob';
    const mini = person({ artLautVereinbarung: 'minijob' });
    expect(hints(mini, minijob({ agWeitereBezuege: 'Zulage 80 €' }))).toContain(id);
    const wagen = { agSachbezuege: [{ rowId: 'r1', sbArt: 'dienstwagen' }] };
    expect(hints(mini, minijob(wagen))).toContain(id);
    expect(hints(mini, minijob())).not.toContain(id);
    expect(hints(main, employer(wagen))).not.toContain(id);
  });

  it('does not call other pay left out where the expected pay should contain it', () => {
    // The help of the expected monthly pay asks for regular allowances and benefits in kind in it.
    expect(fields.get('agErwartetMonat')?.help).toContain('Sachbezüge rechnen Sie mit');
    const stundenlohn = minijob({
      agEntgeltArt: 'stundenlohn',
      agStundenlohn: '14.00',
      agErwartetMonat: '580.00',
      agWeitereBezuege: 'Zulage 40 € im Monat',
    });
    const id = 'weitereBezuegeImMinijob';
    expect(hints(person({ artLautVereinbarung: 'minijob' }), stundenlohn)).toContain(id);
    expect(message(id)).toContain('Ein festes Monatsentgelt enthält sie nicht');
    expect(message(id)).toMatch(/erwarteten Monatsverdienst \(.*\) sollen sie schon stecken/);
    expect(message(id)).not.toContain('Der Vorschlag rechnet sie nicht mit');
  });
});

describe('Landwirtschaftlicher Betrieb (GfR B 2.3.4)', () => {
  it('says which businesses count', () => {
    const help = fields.get('agLandwirtschaft')?.help ?? '';
    for (const word of ['Tierhaltung', 'Forst', 'Betriebsnummer', 'die meisten']) {
      expect(help).toContain(word);
    }
  });
});

describe('Kennzeichen Saisonarbeitnehmer of an Aushilfe that is none (DEÜV-Rundschreiben Tz. 1.1.11)', () => {
  const id = 'saisonarbeitNichtGefragt';
  const said = (p: Answers, a: Answers) => hints(p, a).filter((hint) => hint.startsWith(id));

  it('is named once where the job may be insured', () => {
    const lang = sommer({ agKurzfristigBis: '2026-12-31', agBefristetBis: '2026-12-31' });
    const days = { agKurzfristigArbeitstage: '130' };
    expect(said(aushilfe(hauptberuf), { ...lang, ...days })).toHaveLength(1);
    expect(
      said(aushilfe({ status: 'arbeitslos', leistungArbeitslos: 'keine' }), sommer()),
    ).toHaveLength(1);
    expect(said(aushilfe(), sommer())).toHaveLength(1);
    expect(said(aushilfe(hauptberuf), sommer())).toEqual([]);
    expect(said(person(), employer({ agBefristet: true, agBefristetBis: '2026-08-31' }))).toEqual(
      [],
    );
  });
});

describe('hints on the Versorgungswerk', () => {
  it.each(['versorgungswerkOhneBefreiung', 'versorgungswerkBeantragt'])(
    '%s says where nothing is to be done',
    (id) => {
      expect(message(id)).toMatch(/kurzfristigen Beschäftigung.*Altersvollrente/);
      expect(message(id)).toContain('nur, wenn die Beschäftigung rentenversicherungspflichtig ist');
    },
  );
  it('still appear there, because 110 and 119 may be doubtful', () => {
    const rentner = person({ ...full, geburtsdatum: '1955-05-05', versorgungswerk: 'offen' });
    expect(hints(rentner, employer())).toContain('versorgungswerkOhneBefreiung');
  });
});

describe('the pay the hours entitle to, in a job that is short-term anyway', () => {
  const stunden = {
    agArbeitszeitmodell: 'wechselnd',
    agWochenstunden: '20.00',
  };
  const zuviel = { agMonatsentgelt: '603.00', ...stunden };
  const viel = { agMonatsentgelt: '1900.00', ...stunden, agWochenstunden: '39.00' };
  const minijobHint = (list: string[]) =>
    list.filter((id) => id.startsWith('minijobAnspruchUeberGrenze'));
  const rangeHint = (list: string[]) =>
    list.filter((id) => id.startsWith('entgeltAnspruchUeberUebergangsbereich'));

  it('is no matter of a short-term internship or Werkstudent job', () => {
    const intern = student({ artLautVereinbarung: 'praktikum', vorbeschJahr: false });
    const helper = student({ artLautVereinbarung: 'werkstudent', vorbeschJahr: false });
    for (const [p, job] of [
      [intern, kurzesPraktikum],
      [helper, kurzeWerkstudententaetigkeit],
    ] as const) {
      expect(all(p, job(zuviel))).toBe('110 · 0000 · 0');
      expect(minijobHint(hints(p, job(zuviel)))).toEqual([]);
      expect(rangeHint(hints(p, job(viel)))).toEqual([]);
      const long = { agPraktikumBis: '2026-12-31', agBefristetBis: '2026-12-31' };
      expect(minijobHint(hints(p, job({ ...zuviel, ...long })))).toHaveLength(1);
      expect(rangeHint(hints(p, job({ ...viel, ...long })))).toHaveLength(1);
    }
  });

  it('stays for someone berufsmäßig, whose pay decides (B 2.3.3)', () => {
    const p = praktikant({ status: 'arbeitslos', leistungArbeitslos: 'keine' });
    expect(minijobHint(hints(p, kurzesPraktikum(zuviel)))).toHaveLength(1);
    expect(minijobHint(hints(praktikant(), kurzesPraktikum(zuviel)))).toHaveLength(1);
  });
});
