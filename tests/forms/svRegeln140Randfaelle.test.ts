// Personalfragebogen draft 1.4.0: rare combinations of the SV proposals (audit of December 2026) —
// a prescribed internship of someone enrolled, counted periods above 20 hours, a Minijob next to a main
// job, questions a Minijob does not ask, nothing due in any branch. "(p)" = "bitte prüfen".
// Fictitious persons. Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { checkHints } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  allowance,
  before,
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

describe('a job without any pay (Rundschreiben Studenten Tz. A 3.6)', () => {
  const zwei = { ...pay('0.00'), agPraktikumBis: '2026-04-30' };

  it('asks whether there is anything to report, also up to three months', () => {
    for (const agPraktikumArt of ['orientierung', 'begleitend', 'freiwillig']) {
      const a = praktikum({ ...zwei, agPraktikumArt });
      for (const p of [
        person({ artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig' }),
        student(),
        person({ status: 'arbeitslos', leistungArbeitslos: 'arbeitslosengeld' }),
      ]) {
        expect(all(p, a)).toBe('110 (p) · 0000 (p) · 0 (p)');
        expect(text(p, a)).toContain('ob überhaupt eine Meldung nötig ist');
      }
    }
    const lang = praktikum(pay('0.00'));
    expect(all(person(), lang)).toBe('109 (p) · 6100 (p) · 0 (p)');
    const helfer = shortTerm({
      ...pay('0.00'),
      agKurzfristigBis: '2026-04-30',
      agBefristetBis: '2026-04-30',
      agKurzfristigArbeitstage: '40',
    });
    expect(all(person({ vorbeschJahr: false, artLautVereinbarung: 'aushilfe' }), helfer)).toBe(
      '110 (p) · 0000 (p) · 0 (p)',
    );
    const bezahlt = praktikum({ ...zwei, ...pay('400.00') });
    expect(all(person(), bezahlt)).toBe('110 · 0000 · 0');
  });

  it('gives no hint on a request for exemption, on self-employment or on the BBG', () => {
    const p = student({
      artLautVereinbarung: 'praktikum',
      praktikumArt: 'freiwillig',
      rvBefreiungWunsch: 'ja',
      ...others(['svpflichtig', '4500.00'], ['svpflichtig', '4500.00']),
    });
    for (const a of [praktikum(zwei), praktikum(pay('0.00'))]) {
      const told = hints(p, a).filter((id) =>
        /^(befreiungsantragFehlt|studierendeSelb|mehrfach)/.test(id),
      );
      expect(told).toEqual([]);
    }
  });
});

describe('a school internship (Rundschreiben Studenten Tz. A 4.1)', () => {
  const schueler = person({
    geburtsdatum: '2010-05-17',
    status: 'schueler',
    schulart: 'allgemein',
    artLautVereinbarung: 'praktikum',
    praktikumArt: 'pflicht',
  });
  const zweiWochen = { agPraktikumBis: '2026-03-14' };

  it('is as a rule no employment', () => {
    for (const [agPraktikumArt, amount, now] of [
      ['pflichtVorNach', '0.00', '105 (p) · 0100 (p) · 0'],
      ['pflichtVorNach', '200.00', '121 (p) · 3101 (p) · 0'],
      ['pflichtStudium', '0.00', '190 (p) · 0000 (p) · 0'],
    ] as const) {
      const a = praktikum({ ...zweiWochen, agPraktikumArt, ...pay(amount) });
      expect(all(schueler, a), `${agPraktikumArt} ${amount}`).toBe(now);
      const { pgr, bgr } = assess(schueler, a, form);
      expect(pgr?.detail.join(' ')).toMatch(/Schülerpraktikum.*nichts zu melden/);
      const digits = bgr?.detail.filter((line) => /^(KV|RV|AV|PV) \d: .*\(prüfen\)$/.test(line));
      expect(digits).toHaveLength(4);
    }
    const hint = checkHints(
      withBoth(schueler, praktikum({ ...zweiWochen, agPraktikumArt: 'pflichtVorNach' }), form),
      form.definition,
    ).find((h) => h.id === 'schuelerNebenVollzeit');
    expect(hint?.message).toContain('Schülerpraktikum');
  });

  it('is none of a person who has left school', () => {
    const p = { ...schueler, status: 'studienbewerber', schulart: null };
    const a = praktikum({ agPraktikumArt: 'pflichtVorNach', ...pay('0.00') });
    expect(proposals(p, a)).toBe('105 · 0110');
  });
});

describe('Vorruhestandsgeld next to an early old-age pension', () => {
  it('has no Übergangsbereich where no contribution is due', () => {
    const geld = vorruhestand({ agVorruhestandBetrag: '1500.00' });
    const rente = person({
      ...full,
      ...befreit,
      geburtsdatum: '1963-05-05',
      renteSeit: '2025-06-01',
      rentenart: 'versorgungswerkAlter',
      rvVerzicht: 'nein',
    });
    for (const kv of [privat, { krankenversicherung: 'keine' }]) {
      expect(all({ ...rente, ...kv }, geld)).toBe('108 (p) · 0000 (p) · 0 (p)');
      expect(text({ ...rente, ...kv }, geld)).toMatch(
        /Übergangsbereich: 0 .*rentenversicherungsfrei/,
      );
      expect(all({ ...rente, ...kv, rentenart: 'altersvoll' }, geld)).toBe(
        '108 (p) · 0000 (p) · 0',
      );
    }
    // With a waiver or statutory insurance a contribution is due. After the Regelaltersgrenze
    // none is: the employer's share is for employees only (§ 172 SGB VI).
    expect(all({ ...rente, ...privat, rvVerzicht: 'ja' }, geld)).toMatch(/ · 1$/);
    expect(all(rente, geld)).toMatch(/^108 \(p\) · 3001 \(p\) · 1$/);
    expect(all({ ...rente, ...privat, geburtsdatum: '1956-01-10' }, geld)).toBe(
      '108 (p) · 0000 (p) · 0 (p)',
    );
  });
});

describe('hints on the BBG and the JAEG for a job that owes no contributions', () => {
  const bis = { agPraktikumBis: '2026-04-30' };
  const befristet = { agBefristet: true, agBefristetBis: '2026-04-30' };
  const main = others(['svpflichtig', '5500.00']);
  const told = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => /^(mehrfachUeberBbg|jaeg)/.test(id));
  const three = ['mehrfachUeberBbgMonatsentgelt', 'jaeg', 'jaegNichtAngegeben'];

  it('not where the proposal is 110 or 190 without a check', () => {
    for (const [p, a, now] of [
      [person(main), praktikum({ ...bis, ...pay('2000.00') }), '110 · 0000'],
      [student(main), werkstudent({ ...befristet, ...pay('2000.00') }), '110 · 0000'],
      [
        student(main),
        praktikum({ ...bis, ...pay('1500.00'), agPraktikumArt: 'pflichtStudium' }),
        '190 · 0000',
      ],
      [
        student(main),
        praktikum({ ...pay('1500.00'), agPraktikumArt: 'pflichtStudium' }),
        '190 · 0000',
      ],
    ] as const) {
      expect(proposals(p, a)).toBe(now);
      expect(told(p, a)).toEqual([]);
    }
  });

  it('but where it is insured, may be, or lasts longer', () => {
    for (const [p, a] of [
      [person(main), praktikum(pay('2000.00'))],
      [student(main), werkstudent({ ...pay('2000.00'), agVorlesungszeitStunden: '30.00' })],
      [person(main), praktikum({ ...bis, ...pay('2000.00'), agPraktikumArt: 'pflichtVorNach' })],
      [person(main), praktikum({ ...pay('1500.00'), agPraktikumArt: 'pflichtStudium' })],
      [
        student({ ...main, studienArt: 'promotion' }),
        praktikum({ ...pay('1500.00'), agPraktikumArt: 'pflichtStudium' }),
      ],
    ] as const) {
      expect(told(p, a), proposals(p, a)).toEqual(three);
    }
  });

  it('not for a Minijob next to an Aushilfe elsewhere, as its proposal says', () => {
    const aushilfe = { jobSeit: '2026-02-01', jobBefristetBis: '2026-04-15' };
    const p = person(others(['svpflichtig', '5300.00'], ['kurzfristig', '1000.00', aushilfe]));
    const arbeitszeit = student(others(['kurzfristig', '1000.00', aushilfe]));
    for (const a of [minijob(pay('600.00')), praktikum(pay('600.00'))]) {
      expect(proposals(p, a)).toBe('109 · 6100');
      expect(told(p, a)).toEqual([]);
      expect(proposals(arbeitszeit, a)).toBe('109 · 6100');
      expect(hints(arbeitszeit, a).filter((id) => id.startsWith('studierendeSelb'))).toEqual([]);
    }
    // An Aushilfe beyond the time limit is a Minijob by its own pay (GfR B 2.2.2, example 16).
    const helfer = shortTerm({ ...pay('600.00'), agWochenstunden: '12.00' });
    expect(proposals(arbeitszeit, helfer)).toBe('109 (p) · 6100');
    expect(hints(arbeitszeit, helfer)).not.toContain('studierendeSelbstaendigArbeitszeit');
  });
});

describe('a flat-rate tax for a Werkstudent job or an internship that is a Minijob', () => {
  const told = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => id.startsWith('pauschalsteuer'));
  const zwanzig = { ...pay('500.00'), agBesteuerung: 'pauschal20' };
  const zwei = { ...pay('500.00'), agBesteuerung: 'pauschal2' };
  const praktikant = { artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig' };
  const bis = { agPraktikumBis: '2026-08-31' };
  const fest = { agBefristet: true, agBefristetBis: '2026-08-31' };
  const minijob20 = ['pauschalsteuer20MitRentenbeitragBefristet'];

  it('rules out 20 % where the employer pays the 15 % (GfR 2026 I 2.2)', () => {
    expect(told(student(), werkstudent({ ...zwanzig, ...fest }))).toEqual(minijob20);
    for (const p of [person(praktikant), student(praktikant)]) {
      expect(told(p, praktikum({ ...zwanzig, ...bis }))).toEqual(minijob20);
      expect(told(p, praktikum({ ...zwanzig, agPraktikumBis: '2026-04-30' }))).toEqual([
        'pauschalsteuerKurzfristig',
      ]);
      expect(told({ ...p, ...befreit }, praktikum({ ...zwanzig, ...bis }))).toEqual([]);
      expect(told(p, praktikum({ ...zwei, ...bis }))).toEqual([]);
    }
  });

  it('rules out 2 % where no pension contribution is due (§ 172 Abs. 3 S. 2 SGB VI)', () => {
    const p = student({ ...praktikant, rvBefreiungWunsch: 'ja' });
    expect(proposals(p, praktikum(pay('500.00')))).toMatch(/^109 · 6000/);
    expect(told(p, praktikum({ ...zwei, ...bis }))).toEqual(['pauschalsteuer2OhneRentenbeitrag']);
    expect(told(p, praktikum({ ...zwanzig, ...bis }))).toEqual([]);
    const angestellt = person({ ...praktikant, rvBefreiungWunsch: 'ja' });
    expect(told(angestellt, praktikum({ ...zwei, ...bis }))).toEqual([]);
    expect(told(angestellt, praktikum({ ...zwanzig, ...bis }))).toEqual(minijob20);
  });
});

describe('a pupil of a berufliche Schule and the Werkstudentenregel', () => {
  const pupil = (more: Answers = {}) =>
    person({ status: 'schueler', schulart: 'beruflich', geburtsdatum: '2006-05-17', ...more });
  const insured = (more: Answers = {}) => employer({ ...pay('1200.00'), ...more });

  it.each<[string, Answers]>([
    ['10 hours', insured({ agWochenstunden: '10' })],
    ['20 hours', insured({ agWochenstunden: '20' })],
    ['fixed days', insured({ agArbeitszeitmodell: 'festeTage' })],
    ['a Minijob above the limit', minijob(pay('1200.00'))],
    ['a voluntary internship', praktikum(pay('1200.00'))],
  ])('asks for a check, naming 106 · 0100: %s', (_case, a) => {
    expect(proposals(pupil(), a)).toBe('101 (p) · 1111 (p)');
    expect(assess(pupil(), a, form).pgr?.reason).toMatch(/Fachschule.*106 · 0100/);
  });

  it.each<[string, Answers, Answers, string]>([
    ['30 hours', pupil(), insured({ agWochenstunden: '30' }), '101 · 1111'],
    ['full time', pupil(), insured({ agArbeitszeitform: 'vollzeit' }), '101 · 1111'],
    ['a Minijob', pupil(), minijob(), '109 · 6100'],
    ['a training', pupil(), training(allowance('1200.00')), '102 · 1111'],
    ['an Abendschule', pupil({ schulart: 'abendschule' }), insured(), '101 · 1111'],
  ])('and not where the rule cannot apply: %s', (_case, p, a, expected) => {
    expect(proposals(p, a)).toBe(expected);
  });
});

describe('a private household and an open kind of employment', () => {
  const household = (more: Answers = {}) =>
    employer({ agPrivathaushalt: true, agBeschaeftigungsart: 'pruefen', ...more });

  it('names the Haushaltsscheck, excludes nothing', () => {
    expect(hints(person(), household(pay('300.00')))).toContain('haushaltsscheckMoeglich');
    expect(exclusions(person(), household(pay('300.00')))).toEqual([]);
  });

  it('and says nothing outside a household or where the exclusion does', () => {
    const outside = household({ ...pay('300.00'), agPrivathaushalt: false });
    expect(hints(person(), outside)).not.toContain('haushaltsscheckMoeglich');
    const chosen = household({ ...pay('300.00'), agBeschaeftigungsart: 'minijob' });
    expect(hints(person(), chosen)).not.toContain('haushaltsscheckMoeglich');
    expect(exclusions(person(), chosen)).toEqual(['haushaltsscheck']);
  });
});

describe('an Altersteilzeit that does not run on the first day', () => {
  const told = (agAtzVon: string, agAtzBis: string) =>
    hints(
      person({ geburtsdatum: '1965-05-17' }),
      employer({
        agAnlass: 'aenderung',
        agErsteintritt: '2010-01-01',
        agArbeitszeitmodell: 'altersteilzeit',
        agAtzModell: 'teilzeit',
        agAtzVorherStunden: '40',
        agAtzVon,
        agAtzBis,
      }),
    ).filter((id) => id.startsWith('altersteilzeit'));

  it.each([
    ['later', '2028-01-01', '2030-12-31', ['altersteilzeitSpaeter']],
    ['over', '2020-01-01', '2025-12-31', ['altersteilzeitBeendet']],
    ['from the first day', '2026-03-01', '2030-12-31', []],
    ['until the first day', '2020-01-01', '2026-03-01', []],
  ])('is named: %s', (_case, from, until, expected) => {
    expect(told(from, until)).toEqual(expected);
  });
});

describe('an Aushilfe next to another one (GfR 2026 B 2.2.2, B 2.3.3, examples 4d and 16)', () => {
  const neben = (entgelt: string, bis: string, more: Answers = {}) =>
    person({
      artLautVereinbarung: 'aushilfe',
      ...others(['kurzfristig', entgelt, { jobSeit: '2026-05-02', jobBefristetBis: bis }]),
      ...more,
    });
  const haushalt = { status: 'haushalt', vorbeschJahr: false };
  const aushilfe = (amount: string, bis: string, tage: string, more: Answers = {}) =>
    shortTerm({
      ...pay(amount),
      agBeschaeftigungsbeginn: '2026-05-02',
      agKurzfristigBis: bis,
      agBefristetBis: bis,
      agKurzfristigArbeitstage: tage,
      ...more,
    });

  it('is a Minijob by its own pay where it is no short-term job (example 16, employer B)', () => {
    const b = aushilfe('600.00', '2026-08-03', '79');
    const p = neben('1200.00', '2026-06-28', haushalt);
    expect(all(p, b)).toMatch(/^109( \(p\))? · 6100( \(p\))? · 0$/);
    expect(proposals(p, b, before)).toMatch(/^109( \(p\))? · 6100/);
    // The same pay under its own name.
    expect(proposals(p, minijob({ ...b, agBeschaeftigungsart: 'minijob' }))).toMatch(/^109/);
  });

  it.each([
    ['fixed to five months', aushilfe('500.00', '2026-10-01', '100')],
    [
      'a framework agreement without an end',
      aushilfe('500.00', '2026-07-01', '40', {
        agRahmenvereinbarung: true,
        agBefristet: false,
        agKurzfristigBis: null,
      }),
    ],
    ['not fixed', aushilfe('500.00', '2026-07-01', '40', { agBefristet: false })],
  ])('also %s', (_case, a) => {
    const p = neben('900.00', '2026-07-15', haushalt);
    expect(proposals(p, a)).toMatch(/^109( \(p\))? · 6100/);
  });

  it('is added up where only the Berufsmäßigkeit speaks against it (example 4d)', () => {
    const p = neben('900.00', '2026-07-15', { status: 'arbeitslos', leistungArbeitslos: 'keine' });
    const a = aushilfe('500.00', '2026-07-01', '40');
    expect(proposals(p, a)).toMatch(/^101/);
    expect(text(p, a)).toContain('1.400,00 €');
  });
});

/** How the proposal of an insured job names the other reading. */
const KURZ = 'Personengruppe 110, Beitragsgruppen 0000';

describe('at most three months, in agriculture 15 weeks (GfR 2026 B 2.3.4)', () => {
  const bis = (tag: string, more: Answers = {}): Answers => ({
    agLandwirtschaft: true,
    agBefristet: true,
    agBefristetBis: tag,
    agPraktikumBis: tag,
    ...more,
  });
  const schueler = person({
    status: 'schueler',
    schulart: 'allgemein',
    geburtsdatum: '2009-05-17',
    artLautVereinbarung: 'praktikum',
    praktikumArt: 'freiwillig',
  });
  // 15 weeks from 01.03.2026 end on 13.06.2026; three months end on 31.05.2026.
  it.each([
    ['a Werkstudent job', student(), werkstudent],
    ['a voluntary internship', schueler, praktikum],
  ])('%s', (_case, p, art) => {
    expect(proposals(p, art(bis('2026-06-13')))).toMatch(/^110( \(p\))? · 0000/);
    expect(text(p, art(bis('2026-06-13')))).toContain('15 Wochen');
    expect(proposals(p, art(bis('2026-06-14')))).not.toMatch(/^110/);
    expect(proposals(p, art(bis('2026-06-13', { agLandwirtschaft: false })))).not.toMatch(/^110/);
    expect(proposals(p, art(bis('2026-05-31', { agLandwirtschaft: false })))).toMatch(/^110/);
  });

  it('names 110 for a job called insured', () => {
    for (const p of [person(), person({ ...full, geburtsdatum: '1955-05-17' })]) {
      const [kurz, lang] = ['2026-06-13', '2026-06-14'].map((tag) => employer(bis(tag)));
      expect(proposals(p, kurz as Answers)).toMatch(/^1(01|19) \(p\) · \d{4} \(p\)$/);
      expect(text(p, kurz as Answers)).toContain(KURZ);
      expect(proposals(p, lang as Answers)).not.toContain('(p)');
      expect(text(p, lang as Answers)).not.toContain(KURZ);
    }
  });

  it('leaves such a job out of the JAEG hints', () => {
    const p = student(others(['svpflichtig', '6500.00']));
    const kurz = werkstudent(bis('2026-06-13'));
    const lang = werkstudent(bis('2026-06-14'));
    expect(hints(p, kurz)).not.toContain('jaeg');
    expect(hints(p, lang)).toContain('jaeg');
  });

  it('allows no 2 % in such a job', () => {
    const zwei = { ...pay('500.00'), agBesteuerung: 'pauschal2' };
    const kurz = werkstudent(bis('2026-06-13', zwei));
    expect(hints(student(), kurz)).toContain('pauschalsteuerKurzfristig');
    expect(hints(student(), werkstudent(bis('2026-06-14', zwei)))).not.toContain(
      'pauschalsteuerKurzfristig',
    );
  });
});

describe('a job of at most three months of someone berufsmäßig, next to a Minijob', () => {
  const zwei = { agBefristet: true, agBefristetBis: '2026-04-30' };
  const neben = others(['minijob', '300.00']);
  it.each([
    ['job-seeking', person({ status: 'arbeitslos', leistungArbeitslos: 'keine', ...neben })],
    ['in parental leave', person({ elternzeitAnderswo: true, ...neben })],
    ['before a training', person({ status: 'schulende', planNachSchule: 'ausbildung', ...neben })],
    ['in an Urlaubssemester', student({ urlaubssemester: true, ...neben })],
  ])('names 110 · 0000 up to the Minijob limit: %s', (_case, p) => {
    for (const a of [minijob(zwei), employer({ ...pay('500.00'), ...zwei })]) {
      expect(proposals(p, a)).toMatch(/^101 \(p\)/);
      expect(text(p, a)).toContain(KURZ);
      expect(text(p, a)).toContain('B 2.3.3');
      // Above the limit the Berufsmäßigkeit rules it out.
      expect(text(p, { ...a, ...pay('700.00') })).not.toContain(KURZ);
    }
    const lang = minijob({ ...zwei, agBefristetBis: '2026-07-31' });
    expect(text(p, lang)).not.toContain(KURZ);
  });
});
