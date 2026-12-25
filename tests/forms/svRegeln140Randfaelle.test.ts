// Personalfragebogen draft 1.4.0: rare combinations of the SV proposals (audit of December 2026) —
// a prescribed internship of someone enrolled, counted periods above 20 hours, a Minijob next to a main
// job, questions a Minijob does not ask, nothing due in any branch. "(p)" = "bitte prüfen".
// Fictitious persons. Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { checkHints } from '../../src/logic/hints';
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
  vorruhestand,
  werkstudent,
  withBoth,
} from '../support/svRegeln';

/** Other jobs of the person: kind, monthly pay, further answers; since 2025 unless said otherwise. */
const others = (...rows: [string, string, Answers?][]): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: rows.map(([jobArt, jobEntgeltMonat, more = {}], i) => ({
    rowId: `r${i + 1}`,
    jobArbeitgeber: `Betrieb ${i + 1}`,
    jobArt,
    jobSeit: '2025-01-01',
    jobEntgeltMonat,
    ...more,
  })),
});
/** The proposals with the marker of the Übergangsbereich. */
const all = (p: Answers, a: Answers) =>
  `${proposals(p, a)} · ${shownValue(assess(p, a, form).uebergang)}`;
/** Everything the Kanzlei reads about the proposals of one case. */
const text = (p: Answers, a: Answers) => {
  const { pgr, bgr, uebergang } = assess(p, a, form);
  return [pgr, bgr, uebergang].map((d) => (d ? proposalLine(d) : '')).join('\n');
};
const pay = (amount: string): Answers => ({ agMonatsentgelt: amount });
const privat = { krankenversicherung: 'privat', pkvBestand2002: 'nein' };
const befreit = { versorgungswerk: 'befreit' };

describe('a prescribed internship before or after the studies of someone enrolled', () => {
  const vor = (more: Answers = {}) =>
    praktikum({ agPraktikumArt: 'pflichtVorNach', agMonatsentgelt: '1500.00', ...more });
  const pflicht = { artLautVereinbarung: 'praktikum', praktikumArt: 'pflicht' };
  const fachschule = person({
    ...pflicht,
    status: 'schueler',
    schulart: 'beruflich',
    geburtsdatum: '2007-05-17',
  });

  it.each<[string, Answers, Answers, string]>([
    ['Studium, 1.500 €', student(pflicht), vor(), '105 (p) · 1111 (p)'],
    ['Studium, 300 €', student(pflicht), vor(pay('300.00')), '121 (p) · 1111 (p)'],
    [
      'Urlaubssemester, ohne Entgelt',
      student({ ...pflicht, urlaubssemester: true }),
      vor({ agEntgeltArt: 'keines' }),
      '105 (p) · 0110 (p)',
    ],
    ['Fachschule', fachschule, vor(), '105 (p) · 1111 (p)'],
  ])('%s: asks whether it is a Zwischenpraktikum', (_name, p, a, now) => {
    expect(proposals(p, a)).toBe(now);
    expect(text(p, a)).toMatch(/Zwischenpraktikum: 190 · 0000.*Tz\. 3\.3.*Tz\. 3\.4\.1/);
  });

  it('leaves it alone before the enrolment and for pupils of other schools', () => {
    const p = person({ ...pflicht, status: 'studienbewerber', geburtsdatum: '2007-05-17' });
    expect(proposals(p, vor())).toBe('105 · 1111');
    expect(text({ ...fachschule, schulart: 'allgemein' }, vor())).not.toContain(
      'Zwischenpraktikum',
    );
  });
});

describe('the periods above 20 hours are counted (Rundschreiben Studenten Tz. A 1.2.4 d)', () => {
  const zeiten = (von: string, bis: string | null, stunden: string | null = '38.00') =>
    student({
      ueber20hJahr: true,
      ueber20hZeiten: [
        { rowId: 'r1', ueber20hVon: von, ueber20hBis: bis, ueber20hStunden: stunden },
      ],
    });
  const ferien = (bis: string | null = '2026-10-14') =>
    werkstudent({
      agNurSemesterferien: true,
      agVorlesungszeitStunden: null,
      agArbeitszeitform: 'vollzeit',
      agBeschaeftigungsbeginn: '2026-07-10',
      agBefristet: bis !== null,
      agBefristetBis: bis,
    });

  it('asks nothing while they stay within 26 weeks with this job', () => {
    const p = zeiten('2025-08-01', '2025-09-15');
    expect(proposals(p, ferien())).toBe('106 · 0100');
    // The year up to 14.10.2026 starts on 15.10.2025: only this job lies in it.
    expect(text(p, ferien())).toContain('zusammen 97 Kalendertage, erlaubt sind 182');
    expect(text(zeiten('2025-12-01', '2025-12-31'), ferien())).toContain('zusammen 128');
    const amWochenende = werkstudent({
      agVorlesungszeitStunden: '25.00',
      agRandzeiten: true,
      agBefristet: true,
      agBefristetBis: '2026-06-15',
    });
    expect(proposals(p, amWochenende)).toBe('106 · 0100');
    expect(hints(p, ferien())).not.toContain('werkstudentFraglich');
    expect(proposals({ ...p, ...privat, ...befreit }, ferien())).toBe('190 · 0000');
  });

  it('keeps the check where a day or the hours are missing, and the end above 26 weeks', () => {
    // 85 days of the earlier period and 97 here: 182. One day more ends the rule.
    expect(proposals(zeiten('2025-12-01', '2026-02-23'), ferien())).toBe('106 · 0100');
    expect(proposals(zeiten('2025-12-01', '2026-02-24'), ferien())).toBe('101 (p) · 1111 (p)');
    expect(proposals(zeiten('2025-12-01', null), ferien())).toBe('106 (p) · 0100 (p)');
    expect(proposals(zeiten('2025-12-01', '2025-12-31', null), ferien())).toBe(
      '106 (p) · 0100 (p)',
    );
    expect(proposals(zeiten('2025-12-01', '2025-12-31'), ferien(null))).toBe('106 (p) · 0100 (p)');
  });
});

describe('a Minijob next to other jobs (GfR 2026 B 2.2.2)', () => {
  it('is one next to a main job, without a check', () => {
    for (const amount of ['2000.00', '3000.00']) {
      expect(proposals(person(others(['svpflichtig', amount])), minijob())).toBe('109 · 6100');
      expect(proposals(person(others(['svpflichtig', amount])), employer(pay('500.00')))).toBe(
        '109 (p) · 6100 (p)',
      );
    }
    const spaeter = others(['svpflichtig', '2000.00'], ['minijob', '100.00']);
    expect(proposals(person(spaeter), minijob())).toBe('101 (p) · 1101 (p)');
  });

  it('asks where a training or a service is named as the status only', () => {
    for (const status of ['ausbildungAnderswo', 'dienst']) {
      const p = person({ status, ...others(['minijob', '100.00']) });
      expect(proposals(p, minijob()), status).toBe('109 (p) · 6100 (p)');
      expect(text(p, minijob())).toContain('nur der zuerst aufgenommene Minijob frei');
    }
  });

  it('counts neither the first Minijob nor this one towards the BBG', () => {
    const bbg = 'mehrfachUeberBbgMonatsentgelt';
    const main = employer(pay('5400.00'));
    expect(hints(person(others(['minijob', '500.00'])), main)).not.toContain(bbg);
    expect(hints(person(others(['svpflichtig', '5400.00'])), minijob())).not.toContain(bbg);
    expect(hints(person(others(['svpflichtig', '1000.00'])), main)).toContain(bbg);
    // The second Minijob is added up.
    const zwei = others(['minijob', '500.00'], ['minijob', '500.00', { jobSeit: '2025-06-01' }]);
    expect(hints(person(zwei), main)).toContain(bbg);
    const hint = checkHints(withBoth(person(zwei), main, form), form.definition).find(
      (h) => h.id === bbg,
    );
    expect(hint?.detail.join(' ')).toContain('5.900,00');
  });

  it('is free in the KV for a civil servant with Beihilfe above the JAEG', () => {
    const p = person({
      status: 'beamter',
      beamtBeihilfe: true,
      ...others(['svpflichtig', '6000.00'], ['minijob', '300.00']),
    });
    expect(proposals(p, minijob(pay('600.00')))).toBe('101 (p) · 0100 (p)');
    expect(proposals({ ...p, beamtBeihilfe: false }, minijob(pay('600.00')))).toBe(
      '101 (p) · 1101 (p)',
    );
  });
});

describe('reasons for a free KV that were not asked or contradict each other', () => {
  const nichtGefragt = 'wird danach nicht gefragt';

  it.each<[string, Answers, Answers, string]>([
    [
      'Altersvollrente, 700 €',
      { geburtsdatum: '1956-01-10', ...full, artLautVereinbarung: 'minijob' },
      minijob(pay('700.00')),
      '119 (p) · 3321 (p)',
    ],
    [
      '59 Jahre, zwei Minijobs',
      { geburtsdatum: '1967-01-10', status: 'haushalt', ...others(['minijob', '300.00']) },
      minijob(),
      '101 (p) · 1111 (p)',
    ],
    [
      'Aushilfe über sechs Monate',
      { geburtsdatum: '1967-01-10', status: 'haushalt', vorbeschJahr: false },
      shortTerm({
        ...pay('1500.00'),
        agKurzfristigBis: '2026-08-31',
        agBefristetBis: '2026-08-31',
      }),
      '101 (p) · 1111 (p)',
    ],
  ])('says so where a Minijob or an Aushilfe was agreed: %s', (_name, more, a, now) => {
    const kind = a.agBeschaeftigungsart === 'kurzfristig' ? 'aushilfe' : 'minijob';
    const p = person({ ...privat, artLautVereinbarung: kind, ...more });
    expect(proposals(p, a)).toBe(now);
    expect(text(p, a)).toContain(nichtGefragt);
    expect(text(p, a)).toContain('§ 6 Abs. 3a SGB V');
    expect(text(p, a)).not.toContain('erkennbar');
  });

  it('names the employer’s word on the JAEG next to a lower pay', () => {
    const p = person({ ...privat, gkvLetzte5Jahre: 'teilweise', kvBefreiung: 'nein' });
    const a = employer({
      ...pay('6300.00'),
      agUeberJaeg: true,
      agFirmenzahler: 'nichtFreiwillig',
    });
    expect(proposals(p, a)).toBe('101 · 1111 (p)');
    expect(text(p, a)).toContain('Laut Arbeitgeber liegt der Verdienst über der');
    expect(text(p, a)).not.toContain(nichtGefragt);
    expect(text(p, employer({ agUeberJaeg: false }))).not.toContain('Laut Arbeitgeber');
  });
});

describe('a training or service elsewhere next to two Minijobs, here as an internship or student job', () => {
  const kinds: [string, Answers][] = [
    ['praktikum', praktikum({ ...pay('500.00'), agPraktikumBis: '2026-10-31' })],
    ['werkstudent', werkstudent(pay('500.00'))],
  ];
  it.each(kinds)('%s', (kind, a) => {
    const p = (status: string) =>
      person({
        geburtsdatum: '2005-05-17',
        status,
        artLautVereinbarung: kind,
        ...(kind === 'praktikum' ? { praktikumArt: 'freiwillig' } : {}),
        ...others(['minijob', '500.00']),
      });
    // § 27 Abs. 2 SGB III; GfR 2026 B 2.2.2.2
    expect(shownValue(assess(p('ausbildungAnderswo'), a, form).bgr)).toBe('1101 (p)');
    // The service may be the Wehrdienst (B 2.2.2.3).
    expect(shownValue(assess(p('dienst'), a, form).bgr)).toBe('1111 (p)');
    expect(text(p('dienst'), a)).toContain('zusammen 1101');
    expect(hints(p('dienst'), a)).toContain('dienstNebenMinijob');
    // Above the Minijob limit nothing hangs on it.
    const mehr = { ...a, ...pay('1500.00') };
    expect(hints(p('dienst'), mehr)).not.toContain('dienstNebenMinijob');
  });
});

describe('nothing due in any branch', () => {
  const frueh = { ...full, geburtsdatum: '1962-05-17', ...befreit };

  it('is 190 in every Minijob', () => {
    const kinds = [
      minijob(),
      employer(pay('500.00')),
      werkstudent(pay('500.00')),
      praktikum(pay('500.00')),
      shortTerm({ ...pay('500.00'), agKurzfristigBis: '2026-12-31', agBefristetBis: '2026-12-31' }),
    ];
    const jobs = [{}, others(['svpflichtig', '2000.00'])];
    for (const krankenversicherung of ['privat', 'anderweitig', 'keine']) {
      for (const who of [frueh, befreit, { ...full, geburtsdatum: '1956-01-10', ...befreit }]) {
        for (const more of jobs) {
          for (const a of kinds) {
            const p = person({ ...who, krankenversicherung, vorbeschJahr: false, ...more });
            const { pgr, bgr } = assess(p, a, form);
            expect(pgr?.value, `${text(p, a)}`).toBe(bgr?.value === '0000' ? '190' : '109');
          }
        }
      }
      const p = person({ ...frueh, krankenversicherung, artLautVereinbarung: 'minijob' });
      expect(proposals(p, minijob())).toBe('190 · 0000');
    }
    // After the Regelaltersgrenze the employer pays its share.
    const danach = person({ ...frueh, geburtsdatum: '1956-01-10', ...privat });
    expect(proposals(danach, minijob())).toBe('109 · 0500');
  });

  it('asks for the age limit of the Versorgungswerk and for the Werkstudentenregel', () => {
    const rente = person({ ...frueh, ...privat, rentenart: 'versorgungswerkAlter' });
    expect(proposals(rente, minijob())).toBe('109 (p) · 0000 (p)');
    expect(text(rente, minijob())).toContain('190 · 0000 statt 109');
    const p = student({ bezugRente: true, rentenart: 'altersvoll', geburtsdatum: '1962-05-17' });
    expect(all({ ...p, ...befreit }, werkstudent())).toBe('106 (p) · 0000 · 1 (p)');
    expect(text({ ...p, ...befreit }, werkstudent())).toContain('190 · 0000 statt 106');
  });

  it('has no Übergangsbereich', () => {
    const kvFrei = {
      ...privat,
      gkvLetzte5Jahre: 'teilweise',
      kvBefreiung: 'ja',
      kvBefreiungGrund: 'teilzeit',
    };
    const em = person({ status: 'ruhestand', bezugRente: true, rentenart: 'emVoll' });
    const alg = person({ status: 'arbeitslos', leistungArbeitslos: 'arbeitslosengeld' });
    const a = employer({ ...pay('1000.00'), agWochenstunden: '14.00' });
    for (const p of [em, alg]) {
      expect(all({ ...p, ...kvFrei, ...befreit }, a)).toBe('190 (p) · 0000 (p) · 0 (p)');
      expect(all({ ...p, ...kvFrei }, a)).toBe('101 · 0100 (p) · 1');
    }
    // From 15 hours on the job is insured in the unemployment insurance.
    const mehr = { ...a, agWochenstunden: '15.00' };
    expect(all({ ...alg, ...kvFrei, ...befreit }, mehr)).toBe('101 · 0010 (p) · 1');

    const geld = vorruhestand({ agVorruhestandBetrag: '1800.00' });
    expect(all(person({ ...selfEmployed, ...befreit }), geld)).toBe('108 · 0000 (p) · 0 (p)');
    expect(all(person(selfEmployed), geld)).toBe('108 · 0100 (p) · 1');
  });
});

describe('a household, an exemption elsewhere, the Aktivrente', () => {
  it('excludes a short-term job of someone berufsmäßig next to another Minijob', () => {
    const a = shortTerm({
      ...pay('500.00'),
      agPrivathaushalt: true,
      agBefristetBis: '2026-04-30',
      agKurzfristigBis: '2026-04-30',
      agKurzfristigArbeitstage: '40',
    });
    for (const who of [
      { status: 'arbeitslos', leistungArbeitslos: 'arbeitslosengeld' },
      { grundsicherung: true },
      { elternzeitAnderswo: true },
    ]) {
      for (const amount of ['100.00', '104.00', '300.00']) {
        const p = person({
          artLautVereinbarung: 'aushilfe',
          vorbeschJahr: false,
          ...who,
          ...others(['minijob', amount]),
        });
        expect(exclusions(p, a), `${JSON.stringify(who)} ${amount}`).toEqual([
          'haushaltsscheckAushilfeBerufsmaessig',
        ]);
      }
    }
  });

  it('asks where the other Minijob is not stated as exempt', () => {
    const schon = (jobRvBefreit: string | null, artLautVereinbarung: string) => ({
      artLautVereinbarung,
      rvBefreiungWunsch: 'schonBefreit',
      ...others(['minijob', '200.00', { jobRvBefreit }]),
    });
    const freiwillig = { praktikumArt: 'freiwillig' };
    for (const other of ['nein', 'unbekannt', null]) {
      for (const [p, a] of [
        [student(schon(other, 'werkstudent')), werkstudent(pay('300.00'))],
        [person({ ...schon(other, 'praktikum'), ...freiwillig }), praktikum(pay('300.00'))],
        [person(schon(other, 'minijob')), minijob(pay('300.00'))],
      ] as const) {
        expect(proposals(p, a)).toBe('109 · 6500 (p)');
        expect(text(p, a)).toContain('bei dem genannten laufenden Minijob steht das aber nicht');
      }
    }
    expect(proposals(person(schon('ja', 'minijob')), minijob(pay('300.00')))).toBe('109 · 6500');
  });

  it('names the Aktivrente and the flat tax by what the job is, not by what was agreed', () => {
    const p = person({ geburtsdatum: '1956-01-10', ...full, artLautVereinbarung: 'minijob' });
    expect(hints(p, minijob())).toContain('aktivrenteMinijob');
    expect(hints(p, minijob(pay('700.00')))).not.toContain('aktivrenteMinijob');
    const zwei = { ...p, ...others(['minijob', '300.00']) };
    expect(hints(zwei, minijob())).not.toContain('aktivrenteMinijob');

    const jung = person({ artLautVereinbarung: 'minijob' });
    for (const agBesteuerung of ['pauschal2', 'pauschal20']) {
      expect(hints(jung, minijob({ ...pay('700.00'), agBesteuerung }))).toContain(
        'pauschalsteuerUeberGrenze',
      );
    }
    const zusammen = { ...jung, ...others(['minijob', '300.00']) };
    expect(hints(zusammen, minijob({ agBesteuerung: 'pauschal2' }))).toContain(
      'pauschalsteuerZusammengerechnet',
    );
  });
});
