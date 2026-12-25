// Personalfragebogen 1.4.0, second look at the short-term rules and their neighbours (audit 2026-12-25):
// which main job speaks against Berufsmäßigkeit, the training pay at the Jahresarbeitsentgeltgrenze, the
// reduced KV rate below ten weeks, § 16i SGB II, a signed request for the RV exemption and jobs of less
// than a week without „befristet“. "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { HINT_TESTS } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  employer,
  exclusions,
  form,
  full,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  selfEmployed,
  shortTerm,
  student,
  training,
  werkstudent,
} from '../support/svRegeln';

const all = (p: Answers, a: Answers) =>
  `${proposals(p, a)} · ${shownValue(assess(p, a, form).uebergang)}`;
/** Everything the proposals say. */
const text = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr, r.uebergang].flatMap((d) => [d?.reason, ...(d?.detail ?? [])]).join('\n');
};

/** Another job: kind, monthly pay, first day. */
const jobs = (...rows: [string, string, string][]): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: rows.map(([jobArt, jobEntgeltMonat, jobSeit], i) => ({
    rowId: `r${String(i + 1)}`,
    jobArbeitgeber: `Betrieb ${String(i + 1)}`,
    jobArt,
    jobEntgeltMonat,
    jobSeit,
  })),
});
const hauptberuf = jobs(['svpflichtig', '3000.00', '2025-01-01']);
const nurMinijob = jobs(['minijob', '300.00', '2025-01-01']);
const hauptberufSpaeter = jobs(['svpflichtig', '3000.00', '2026-10-01']);

const wish = { vorbeschJahr: false, ruhendeBeschaeftigung: 'nein' };
const aushilfe = (more: Answers = {}) =>
  person({ artLautVereinbarung: 'aushilfe', ...wish, ...more });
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
/** The three kinds of job that can be short-term, each with the person's own answer about it. */
const kinds: [string, (more?: Answers) => Answers, (more?: Answers) => Answers][] = [
  ['Aushilfe', aushilfe, sommer],
  [
    'Praktikum',
    (more = {}) =>
      aushilfe({ artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig', ...more }),
    kurzesPraktikum,
  ],
  [
    'Werkstudent',
    (more = {}) => aushilfe({ artLautVereinbarung: 'werkstudent', ...more }),
    kurzeWerkstudententaetigkeit,
  ],
];

describe.each(kinds)('%s of an Arbeitnehmer: only a running main job counts', (kind, p, a) => {
  it.each([
    ['only a Minijob elsewhere', nurMinijob],
    ['a main job that starts later', hauptberufSpaeter],
  ])('%s: 110, to be checked', (_case, other) => {
    expect(all(p(other), a())).toBe('110 (p) · 0000 (p) · 0 (p)');
    expect(text(p(other), a())).toMatch(/keine andere Beschäftigung.*Hauptbeschäftigung/);
    // Like someone without any other job, and no check up to the Geringfügigkeitsgrenze.
    expect(all(p(), a())).toBe('110 (p) · 0000 (p) · 0 (p)');
    expect(all(p(other), a({ agMonatsentgelt: '500.00' }))).toBe('110 · 0000 · 0');
  });

  it('a running main job, a self-employment or a service leaves nothing to check', () => {
    for (const other of [
      hauptberuf,
      jobs(['beamter', '4000.00', '2025-01-01']),
      jobs(['minijob', '300.00', '2025-01-01'], ['svpflichtig', '3000.00', '2025-01-01']),
      { ...selfEmployed, grundsicherung: false },
      { status: 'haushalt', ...nurMinijob },
    ]) {
      expect(all(p(other), a())).toBe('110 · 0000 · 0');
    }
  });

  // A Werkstudent job has no such hint: there only the proposal asks for the check.
  const hintId = {
    Aushilfe: 'kurzfristigOhneHauptberuf',
    Praktikum: 'praktikumBerufsmaessig',
  }[kind];
  it(hintId === undefined ? 'is named in no hint' : 'is named in a hint as well', () => {
    const named = (other: Answers) =>
      hints(p(other), a()).filter((id) =>
        ['kurzfristigOhneHauptberuf', 'praktikumBerufsmaessig'].includes(id),
      );
    const expected = hintId === undefined ? [] : [hintId];
    expect(named(nurMinijob)).toEqual(expected);
    expect(named(hauptberufSpaeter)).toEqual(expected);
    expect(named(hauptberuf)).toEqual([]);
  });
});

describe('an Aushilfe of an Arbeitnehmer with only a Minijob elsewhere', () => {
  it('gets the hints of one without any other job', () => {
    const id = 'saisonarbeitNichtGefragtBerufsmaessig';
    expect(hints(aushilfe(nurMinijob), sommer())).toContain(id);
    expect(hints(aushilfe(hauptberuf), sommer())).not.toContain(id);
    const woche = sommer({
      agKurzfristigBis: '2026-07-03',
      agBefristetBis: '2026-07-03',
      agKurzfristigArbeitstage: '3',
    });
    const unstaendig = (p: Answers) =>
      hints(p, woche).filter((hint) => hint.startsWith('unstaendigMoeglich'));
    expect(unstaendig(aushilfe(nurMinijob))).toHaveLength(1);
    expect(unstaendig(aushilfe())).toHaveLength(1);
    expect(unstaendig(aushilfe(hauptberuf))).toEqual([]);
  });
});

// The generated catalogue named the pay limit only, although the test holds above it next to a main job.
it('says in the catalogue that a running main occupation lifts the pay limit', () => {
  const exception = 'neben einer laufenden Hauptbeschäftigung';
  for (const name of [
    'kurzfristigGegebenBisGeringfuegigkeitsgrenze',
    'nichtKurzfristigGegebenBisGeringfuegigkeitsgrenze',
    'kurzfristigBefristetBisDreiMonateBisGeringfuegigkeitsgrenze',
  ]) {
    const test = HINT_TESTS[name];
    if (!test) throw new Error(`no test ${name}`);
    const labels = test.args.map((_type, i) => `Feld ${String(i + 1)}`);
    expect(test.describe(labels)).toContain(exception);
    // Versions that hand over no status keep the plain limit.
    expect(test.describe(labels.slice(0, -(test.optional ?? 0)))).not.toContain(exception);
  }
});

describe.each(kinds)('%s next to a running main job (GfR B 2.3.3.1, example 39)', (kind, p, a) => {
  const arbeitslos = { status: 'arbeitslos', leistungArbeitslos: 'keine' };
  it.each<[string, Answers]>([
    ['Grundsicherungsgeld', { grundsicherung: true, leistungArbeitslos: 'grundsicherungsgeld' }],
    ['arbeitslos without a benefit', arbeitslos],
    ['selbständig with Grundsicherungsgeld', { ...selfEmployed, grundsicherung: true }],
  ])('%s: 110, the main job named', (_case, more) => {
    const p1 = p({ ...hauptberuf, ...more });
    expect(all(p1, a())).toBe('110 (p) · 0000 (p) · 0 (p)');
    expect(text(p1, a())).toMatch(/Hauptbeschäftigung.*B 2\.3\.3\.1.*B 2\.3\.3\.5/);
  });

  it('stays berufsmäßig without one, or while it is at rest', () => {
    for (const more of [
      arbeitslos,
      { ...arbeitslos, ...nurMinijob },
      { ...arbeitslos, ...hauptberufSpaeter },
      { grundsicherung: true, leistungArbeitslos: 'grundsicherungsgeld' },
      { ...hauptberuf, elternzeitAnderswo: true, ruhendeBeschaeftigung: null },
      // A Werkstudent is not asked about a job at rest.
      ...(kind === 'Werkstudent'
        ? []
        : [{ ...hauptberuf, ruhendeBeschaeftigung: 'unbezahlterUrlaub' }]),
    ]) {
      expect(proposals(p(more), a())).toMatch(/^101 \(p\) · [13]111 \(p\)$/);
    }
  });

  it('is not called berufsmäßig in a hint', () => {
    const said = (more: Answers) =>
      hints(p(more), a()).filter((id) =>
        ['kurzfristigArbeitslos', 'praktikumBerufsmaessig'].includes(id),
      );
    expect(said({ ...arbeitslos, ...hauptberuf })).toEqual([]);
    expect(said(arbeitslos)).toHaveLength(kind === 'Werkstudent' ? 0 : 1);
  });
});

describe('Ausbildungsvergütung at the Jahresarbeitsentgeltgrenze (§ 6 Abs. 3 S. 1 SGB V)', () => {
  const verguetung = (...rows: [string, string][]): Answers => ({
    agEntgeltArt: 'ausbildungsverguetung',
    agAusbildungsverguetung: rows.map(([avBetrag, avGueltigAb], i) => ({
      rowId: `r${String(i + 1)}`,
      avJahr: String(i + 1),
      avBetrag,
      avGueltigAb,
    })),
  });
  const azubi = (...rows: [string, string][]) => training(verguetung(...rows));
  const privat = { krankenversicherung: 'privat', pkvBestand2002: 'nein' };
  const gutBezahlt = jobs(['svpflichtig', '8000.00', '2025-01-01']);

  it('next to an insured job above it: free in the KV like with a fixed monthly pay', () => {
    const lehre = azubi(['1000.00', '2026-03-01'], ['1100.00', '2027-03-01']);
    const fest = training({ agMonatsentgelt: '1000.00' });
    for (const p of [person(gutBezahlt), person({ ...gutBezahlt, ...privat })]) {
      expect(all(p, lehre)).toBe(all(p, fest));
      expect(hints(p, lehre).filter((id) => id.startsWith('jaeg'))).toEqual(
        hints(p, fest).filter((id) => id.startsWith('jaeg')),
      );
    }
    expect(proposals(person(gutBezahlt), lehre)).toBe('102 · 9111 (p)');
    expect(proposals(person({ ...gutBezahlt, ...privat }), lehre)).toBe('102 · 0110');
    expect(hints(person(gutBezahlt), lehre)).toContain('jaeg');
    const dual = { ...lehre, agBeschaeftigungsart: 'dualesStudium' };
    expect(proposals(person(gutBezahlt), dual)).toBe('102 · 9111 (p)');
  });

  it('counts the pay valid at the start', () => {
    // 6.000 € a month elsewhere: 72.000 €, with 12 × 500 € 78.000 €, above 77.400 €.
    const other = person(jobs(['svpflichtig', '6000.00', '2025-01-01']));
    const spaeter = azubi(['500.00', '2025-03-01'], ['400.00', '2026-02-01']);
    expect(proposals(other, azubi(['500.00', '2026-03-01']))).toBe('102 · 1111 (p)');
    expect(proposals(other, spaeter)).toBe('102 · 1111');
    expect(proposals(person(), azubi(['1000.00', '2026-03-01']))).toBe('102 · 1111');
  });
});

describe('Beitragsgruppe KV below ten weeks and above the JAEG only together', () => {
  it('names the reduced rate (§ 44 Abs. 2 S. 1 Nr. 3, § 243 SGB V)', () => {
    const zweiMinijobs = jobs(
      ['minijob', '300.00', '2020-01-01'],
      ['minijob', '500.00', '2024-01-01'],
    );
    const job = employer({
      agMonatsentgelt: '6200.00',
      agBefristet: true,
      agBefristetBis: '2026-05-08',
      agArbeitszeitform: 'vollzeit',
    });
    for (const more of [{}, { krankenversicherung: 'privat', pkvBestand2002: 'nein' }]) {
      const p = person({ ...zweiMinijobs, ...more });
      expect(proposals(p, job)).toMatch(/^101 \(p\) · 1\d11 \(p\)$/);
      expect(text(p, job)).toMatch(/weniger als zehn Wochen.*3 statt 1/);
    }
  });
});

describe('Förderung nach § 16i SGB II', () => {
  const id = 'foerderungJobcenter';
  it('is asked for next to Grundsicherungsgeld in an insured job', () => {
    const p = person({ grundsicherung: true, leistungArbeitslos: 'grundsicherungsgeld' });
    const arbeitslos = person({ status: 'arbeitslos', leistungArbeitslos: 'grundsicherungsgeld' });
    expect(hints(p, employer())).toContain(id);
    expect(hints(arbeitslos, employer())).toContain(id);
    expect(hints(person(), employer())).not.toContain(id);
    expect(
      hints(person({ status: 'arbeitslos', leistungArbeitslos: 'keine' }), employer()),
    ).not.toContain(id);
    expect(hints(p, minijob())).not.toContain(id);
    expect(hints(p, employer({ agMonatsentgelt: '500.00' }))).not.toContain(id);
  });
});

describe('a signed request for the RV exemption before the Regelaltersgrenze', () => {
  const rentner = (more: Answers = {}) =>
    person({ ...full, geburtsdatum: '1962-08-10', renteSeit: '2025-09-01', ...more });
  const antrag = { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-02' };

  it.each<[string, Answers, Answers]>([
    [
      'Minijob, „Nein“',
      { artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' },
      minijob(antrag),
    ],
    ['Minijob, nicht gefragt', { artLautVereinbarung: 'festeStelle' }, minijob(antrag)],
    ['„sv-pflichtig“ mit Minijob-Entgelt', {}, employer({ agMonatsentgelt: '500.00', ...antrag })],
    [
      'Aushilfe, die keine ist',
      { artLautVereinbarung: 'aushilfe', ...wish },
      shortTerm({
        agMonatsentgelt: '500.00',
        agKurzfristigBis: '2026-12-31',
        agBefristetBis: '2026-12-31',
        agKurzfristigArbeitstage: '150',
        ...antrag,
      }),
    ],
  ])('%s: 109 · 6100, to be checked', (_case, more, job) => {
    expect(proposals(rentner(more), job)).toMatch(/^109( \(p\))? · 6100 \(p\)$/);
    expect(text(rentner(more), job)).toContain('Maßgeblich ist der unterschriebene Antrag');
    const without = { ...job, agUnterlagen: null, agRvBefreiungEingang: null };
    expect(proposals(rentner(more), without)).toMatch(/· 6100$/);
  });

  it('changes nothing in a job that is no Minijob', () => {
    expect(proposals(rentner(), employer(antrag))).toBe(proposals(rentner(), employer()));
  });
});

describe('less than a week by the end of the internship or Aushilfe, not „befristet“', () => {
  const kurz = { agBeschaeftigungsbeginn: '2026-05-04', agMonatsentgelt: '900.00' };
  const woche = (agPraktikumArt: string, more: Answers = {}) =>
    praktikum({ ...kurz, agPraktikumArt, agPraktikumBis: '2026-05-08', ...more });
  const laenger = { agBefristet: true, agBefristetBis: '2026-12-31' };
  const verbraucht: Answers = {
    vorbeschJahr: true,
    vorbeschaeftigungen: [
      {
        rowId: 'r1',
        vbArbeitgeber: 'Hof',
        vbArt: 'kurzfristig',
        vbVon: '2026-01-02',
        vbBis: '2026-04-30',
        vbArbeitstage: '80',
        vbEntgeltMonat: '1500.00',
      },
    ],
  };
  const arbeitslos = { status: 'arbeitslos', leistungArbeitslos: 'keine' };
  const freiwillig = { artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig' };
  const aushilfeWoche = (more: Answers = {}) =>
    shortTerm({
      ...kurz,
      agKurzfristigBis: '2026-05-08',
      agKurzfristigArbeitstage: '5',
      agBefristet: false,
      agBefristetBis: null,
      ...more,
    });

  it.each<[string, Answers, (more?: Answers) => Answers, string[]]>([
    ['Vorpraktikum', person(), (more) => woche('pflichtVorNach', more), ['unstaendig']],
    [
      'im Studium, nicht eingeschrieben',
      person(),
      (more) => woche('pflichtStudium', more),
      ['unstaendigPflichtpraktikum'],
    ],
    [
      'freiwillig, arbeitsuchend',
      person({ ...freiwillig, ...arbeitslos }),
      (more) => woche('freiwillig', more),
      ['unstaendigStudentenjobBerufsmaessig'],
    ],
    [
      'freiwillig, Zeitgrenze verbraucht',
      student({ ...freiwillig, ...verbraucht }),
      (more) => woche('freiwillig', more),
      ['unstaendigStudentenjob'],
    ],
    ['Aushilfe, arbeitsuchend', aushilfe(arbeitslos), aushilfeWoche, ['unstaendigBerufsmaessig']],
    [
      'Aushilfe, Zeitgrenze verbraucht',
      aushilfe(verbraucht),
      aushilfeWoche,
      ['unstaendigAushilfe'],
    ],
  ])('%s', (_case, p, job, excluded) => {
    expect(exclusions(p, job())).toEqual(excluded);
    expect(exclusions(p, job(laenger))).toEqual(excluded);
    expect(proposals(p, job())).toBe('– · –');
  });

  it('leaves out what stays free, and longer jobs', () => {
    expect(exclusions(student(), woche('pflichtStudium'))).toEqual([]);
    expect(exclusions(student(freiwillig), woche('freiwillig'))).toEqual([]);
    expect(exclusions(aushilfe({ status: 'haushalt' }), aushilfeWoche())).toEqual([]);
    const siebenTage = { agPraktikumBis: '2026-05-10' };
    expect(exclusions(person(), woche('pflichtVorNach', siebenTage))).toEqual([]);
    // A fixed term under a week still counts where the internship is said to last longer.
    const vertrag = {
      agPraktikumBis: '2026-12-31',
      agBefristet: true,
      agBefristetBis: '2026-05-08',
    };
    expect(exclusions(person(), woche('pflichtVorNach', vertrag))).toEqual(['unstaendig']);
    const helper = person({ ...freiwillig, ...arbeitslos });
    expect(exclusions(helper, woche('freiwillig', vertrag))).toEqual([
      'unstaendigStudentenjobBerufsmaessig',
    ]);
  });

  it('is pointed to where Berufsmäßigkeit is open', () => {
    const offen = { status: 'sonstiges' };
    expect(hints(person({ ...freiwillig, ...offen }), woche('freiwillig'))).toContain(
      'unstaendigMoeglich',
    );
    expect(hints(aushilfe(offen), aushilfeWoche())).toContain('unstaendigMoeglich');
  });
});

describe('fixed to more than three months, but to at most 70 working days (GfR B 2.3.1)', () => {
  const FEW = /Rund 3[45] Arbeitstage bis zum 31\.07\.2026.*höchstens 70 Arbeitstage/s;
  const fewDays: Answers = {
    agBeschaeftigungsbeginn: '2026-04-01',
    agBefristet: true,
    agBefristetBis: '2026-07-31',
    agMonatsentgelt: '1000.00',
    agArbeitszeitmodell: 'festeTage',
    agArbeitstageFest: ['mo', 'di'],
    agStdMo: '8.00',
    agStdDi: '8.00',
    agVorlesungszeitStunden: '16.00',
  };
  const studentin = (more: Answers = {}) =>
    student({ artLautVereinbarung: 'werkstudent', vorbeschJahr: false, ...more });
  const haushalt = person({ status: 'haushalt' });

  it.each<[string, Answers]>([
    ['fixed weekdays', {}],
    ['days a week', { agArbeitszeitmodell: 'wechselnd', agArbeitstageProWoche: '2.0' }],
    [
      'a shift cycle',
      { agArbeitszeitmodell: 'schicht', agZyklusWochen: '4', agArbeitstageZyklus: '8' },
    ],
    ['days a year', { agArbeitszeitmodell: 'jahresarbeitszeit', agArbeitstageJahr: '104' }],
  ])('asks for a check of a Werkstudent job by %s', (_name, more) => {
    expect(proposals(studentin(), werkstudent({ ...fewDays, ...more }))).toBe('106 (p) · 0100 (p)');
    expect(text(studentin(), werkstudent({ ...fewDays, ...more }))).toMatch(FEW);
  });

  it('asks for it with the pay of a Minijob and in a feste Stelle too', () => {
    const mini = werkstudent({ ...fewDays, agMonatsentgelt: '500.00' });
    expect(proposals(studentin({ rvBefreiungWunsch: 'nein' }), mini)).toBe('109 (p) · 6100 (p)');
    expect(proposals(haushalt, employer(fewDays))).toBe('101 (p) · 1111 (p)');
    expect(text(haushalt, employer(fewDays))).toMatch(FEW);
  });

  it.each<[string, Answers, Answers]>([
    ['without a fixed term', studentin(), { agBefristet: false, agBefristetBis: null }],
    [
      'with three days a week for six months',
      studentin(),
      {
        agArbeitstageFest: ['mo', 'di', 'mi'],
        agStdMi: '4.00',
        agBefristetBis: '2026-09-30',
      },
    ],
    [
      'for more than a year',
      studentin(),
      {
        agArbeitstageFest: ['mo'],
        agStdDi: null,
        agBefristetBis: '2027-04-01',
      },
    ],
    [
      'with earlier Aushilfen that use up the 70 days',
      studentin({
        vorbeschJahr: true,
        vorbeschaeftigungen: [
          {
            rowId: 'r1',
            vbArbeitgeber: 'Früher GmbH',
            vbArt: 'kurzfristig',
            vbVon: '2026-01-01',
            vbBis: '2026-02-28',
            vbArbeitstage: '40',
            vbEntgeltMonat: '1000.00',
          },
        ],
      }),
      {},
    ],
  ])('says nothing %s', (_name, p, more) => {
    expect(proposals(p, werkstudent({ ...fewDays, ...more }))).toBe('106 · 0100');
  });

  it('leaves a job of at most three months to its own rules', () => {
    const short = werkstudent({ ...fewDays, agBefristetBis: '2026-06-30' });
    expect(proposals(studentin(), short)).toBe('110 · 0000');
    expect(text(studentin(), short)).not.toMatch(/Rund \d/);
  });

  it('counts up to 90 working days in an agricultural business', () => {
    const farm = {
      ...fewDays,
      agBefristetBis: '2026-09-30',
      agArbeitstageFest: ['mo', 'di', 'mi'],
      agStdMi: '4.00',
    };
    expect(proposals(studentin(), werkstudent({ ...farm, agLandwirtschaft: true }))).toBe(
      '106 (p) · 0100 (p)',
    );
  });
});
