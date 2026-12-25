// Personalfragebogen draft 1.4.0: where the SV proposals ask for a check and where they do not (audit of
// 2026-12-25) — open circumstances that decide the key are named, others are left out. "(p)" =
// "bitte prüfen". Fictitious persons. Not legal advice.
import { derive, proposalLine } from '../../src/logic/derivations';
import { HINT_TESTS } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  allowance,
  before,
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
  training,
  werkstudent,
  withBoth,
} from '../support/svRegeln';

/** Other jobs of the person: kind and monthly pay, further answers; since 2025. */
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
const range = (p: Answers, a: Answers) => shownValue(assess(p, a, form).uebergang);
/** Everything the Kanzlei reads about the proposals of one case. */
const text = (p: Answers, a: Answers) => {
  const { pgr, bgr, uebergang } = assess(p, a, form);
  return [pgr, bgr, uebergang].map((d) => (d ? proposalLine(d) : '')).join('\n');
};
const pay = (amount: string): Answers => ({ agMonatsentgelt: amount });
const privat = {
  krankenversicherung: 'privat',
  pkvBestand2002: 'nein',
  kvBefreiung: 'nein',
  gkvLetzte5Jahre: 'ja',
};
const befreit = { versorgungswerk: 'befreit' };
const pension = (pensionArt: string, more: Answers = {}) =>
  person({ status: 'ruhestand', bezugPension: true, pensionArt, beamtBeihilfe: false, ...more });

describe('a prescribed internship of a pupil of a berufliche Schule', () => {
  it('is not said to lack an enrolment', () => {
    const pupil = person({ status: 'schueler', schulart: 'beruflich', geburtsdatum: '2006-05-17' });
    const job = praktikum({ ...pay('900.00'), agPraktikumArt: 'pflichtStudium' });
    expect(proposals(pupil, job)).toBe('190 (p) · 0000 (p)');
    expect(text(pupil, job)).toMatch(/Fachschule oder Berufsfachschule/);
    expect(text(pupil, job)).not.toMatch(/gibt kein Studium an/);
  });
});

describe('the start of an unpaid employment', () => {
  const job = (amount: string) =>
    praktikum({
      ...pay(amount),
      agPraktikumArt: 'pflichtVorNach',
      agBeschaeftigungsbeginn: '2026-03-03',
      agVertragsbeginnAbweichend: true,
      agVertragsbeginn: '2026-03-01',
    });
  const start = (amount: string) =>
    derive(withBoth(person(), job(amount), form), form.definition).find((d) => d.id === 'svBeginn');

  it('does not rest on a claim to pay', () => {
    expect(start('0.00')?.value).toBe('prüfen');
    expect(start('0.00')?.reason).not.toMatch(/Entgeltanspruch besteht/);
    expect(hints(person(), job('0.00'))).not.toContain('monatsentgeltErstAbArbeit');
  });

  it('nor does an unpaid training', () => {
    const contract = { agVertragsbeginnAbweichend: true, agVertragsbeginn: '2026-03-01' };
    const of = (amount: string) => {
      const a = training({
        ...allowance(amount),
        agBeschaeftigungsbeginn: '2026-03-03',
        ...contract,
      });
      const q = withBoth(person(), a, form);
      return derive(q, form.definition).find((d) => d.id === 'svBeginn')?.value;
    };
    expect(of('0.00')).toBe('prüfen');
    expect(of('900.00')).toBe('2026-03-01');
  });

  it('and with pay it still does', () => {
    expect(start('900.00')?.value).toBe('2026-03-01');
    expect(hints(person(), job('900.00'))).toContain('monatsentgeltErstAbArbeit');
  });
});

describe('„über der Jahresarbeitsentgeltgrenze“ that the pay does not confirm', () => {
  const job = (agFirmenzahler: string, more: Answers = {}) =>
    employer({ ...pay('6300.00'), agUeberJaeg: true, agFirmenzahler, ...more });

  it.each<[string, Answers, string]>([
    ['no pension', person(), '101 · 1111 (p)'],
    ['voll erwerbsgemindert', person({ bezugRente: true, rentenart: 'emVoll' }), '101 · 3101 (p)'],
    ['an old-age pension', person({ ...full, geburtsdatum: '1955-05-05' }), '119 · 3321 (p)'],
    ['a Pension wegen Dienstunfähigkeit', pension('dienstunfaehigkeit'), '101 · 3111 (p)'],
  ])('is doubted whatever the rate: %s', (_case, p, expected) => {
    for (const payer of ['firmenzahler', 'selbstzahler']) {
      expect(proposals(p, job(payer))).toBe(expected);
      expect(text(p, job(payer))).toMatch(/9 als Firmenzahler oder 0 als Selbstzahler/);
    }
    expect(proposals(p, { ...job('firmenzahler'), agUeberJaeg: false })).toBe(
      expected.replace(' (p)', ''),
    );
  });
});

describe('a civil servant named among the other jobs only', () => {
  const row = others(['beamter', '1800.00']);
  const job = employer(pay('700.00'));

  it.each<[string, Answers]>([
    ['gesetzlich', person(row)],
    ['privat', person({ ...row, ...privat })],
    ['a training elsewhere', person({ ...row, status: 'ausbildungAnderswo' })],
  ])('may be free in KV and PV by the Beihilfe: %s', (_case, p) => {
    expect(proposals(p, job)).toBe('101 · 1111 (p)');
    expect(text(p, job)).toMatch(/KV 1[^\n]*Beihilfe oder Heilfürsorge/);
    expect(text(p, job)).toMatch(/PV 1[^\n]*Beihilfe oder Heilfürsorge/);
    expect(text(p, job)).not.toMatch(/ergibt sich kein Grund/);
  });

  it('is not doubted where nothing hangs on it', () => {
    expect(proposals(person(others(['svpflichtig', '1800.00'])), job)).toBe('101 · 1111');
    expect(proposals(person(row), minijob())).toBe('109 · 6100');
    const known = { ...row, status: 'beamter' };
    expect(proposals(person({ ...known, beamtBeihilfe: true }), job)).toBe('101 · 0110');
    expect(proposals(person({ ...known, beamtBeihilfe: false }), job)).toBe('101 · 1111');
  });
});

describe('an old exemption and this job alone above the Jahresarbeitsentgeltgrenze', () => {
  const exempt = person({ ...privat, kvBefreiung: 'ja', kvBefreiungGrund: 'jaeg' });

  it('needs no look at the Bescheid', () => {
    expect(proposals(exempt, employer({ ...pay('8000.00'), agUeberJaeg: true }))).toBe(
      '101 · 0110',
    );
  });
  it('and does below it', () => {
    expect(proposals(exempt, employer(pay('3000.00')))).toBe('101 · 0110 (p)');
  });
});

describe('the JAEG hints and the Beihilfe', () => {
  const told = (p: Answers, more: Answers = {}) =>
    hints(p, employer({ ...pay('7000.00'), ...more })).filter((id) => /^jaeg/.test(id));

  it('do not promise a subsidy nor ask for the payer (§ 257 SGB V)', () => {
    const change = { agAnlass: 'aenderung', agErsteintritt: '2020-01-01' };
    for (const beamtBeihilfe of [true, false]) {
      const p = pension('alter', { geburtsdatum: '1958-05-05', beamtBeihilfe });
      const expected = beamtBeihilfe ? [] : ['jaeg', 'jaegNichtAngegeben'];
      expect(told(p)).toEqual(expected);
      expect(told(p, change)).toEqual(beamtBeihilfe ? [] : [...expected, 'jaegAenderung']);
    }
  });
});

describe('two main jobs or one with pay in parental leave', () => {
  const leave = (...rows: Parameters<typeof others>) =>
    person({ elternzeitAnderswo: true, ...others(...rows) });

  it('the Übergangsbereich is open where the job at rest lifts the pay above it', () => {
    const job = employer(pay('900.00'));
    const two = (first: string, second: string) =>
      range(leave(['svpflichtig', first], ['svpflichtig', second]), job);
    expect(two('3000.00', '800.00')).toBe('0 (p)');
    expect(two('0.00', '800.00')).toBe('1 (p)');
    // Whichever rests, more than 2.000 € stay.
    expect(two('3000.00', '2500.00')).toBe('0');
  });

  const earlier: [string, string] = ['minijob', '300.00'];
  it.each<[string, Answers, Answers, string]>([
    ['two', leave(['svpflichtig', '0.00'], ['svpflichtig', '1000.00'], earlier), {}, '1101 (p)'],
    ['one with pay', leave(['svpflichtig', '1500.00'], earlier), {}, '1111 (p)'],
    ['one without pay', leave(['svpflichtig', '0.00'], earlier), {}, '1111 (p)'],
    ['none in leave', person(others(['svpflichtig', '1000.00'], earlier)), {}, '1101 (p)'],
  ])('a further Minijob is free in the AV next to a main job that runs: %s', (_c, p, a, bgr) => {
    expect(proposals(p, minijob({ ...pay('500.00'), ...a })).split(' · ')[1]).toBe(bgr);
  });

  it('says what decides', () => {
    const one = leave(['svpflichtig', '1500.00'], earlier);
    expect(text(one, minijob())).toMatch(/AV 1[^\n]*in Teilzeit weiter[^\n]*§ 27 Abs\. 2 SGB III/);
  });
});

describe('a Pension wegen Dienstunfähigkeit after the Regelaltersgrenze', () => {
  it('is doubted in the RV also with an exemption for a Versorgungswerk', () => {
    const p = pension('dienstunfaehigkeit', { geburtsdatum: '1955-05-05', ...befreit });
    expect(text(p, employer())).toMatch(/RV 0[^\n]*Pension als Versorgung wegen Alters/);
    const young = pension('dienstunfaehigkeit', { geburtsdatum: '1970-05-05', ...befreit });
    expect(proposals(young, employer())).toBe('101 · 3011');
  });
});

describe('the Übergangsbereich next to a service', () => {
  it('asks which service it is only where the pay lies in the range', () => {
    const p = person({ status: 'dienst' });
    expect(range(p, employer(pay('1500.00')))).toBe('0 (p)');
    expect(range(p, employer(pay('3000.00')))).toBe('0');
  });
});

describe('a student whose Werkstudentenregel is open, in a job not called Werkstudent', () => {
  const job = (more: Answers = {}) =>
    employer({ ...pay('1200.00'), agWochenstunden: '15', ...more });
  const teilzeit = student({ studienArt: 'teilzeit' });

  it.each<[string, Answers]>([
    ['part-time studies', teilzeit],
    ['dual studies', student({ studienArt: 'dual' })],
    ['27 semesters', student({ fachsemester: '27' })],
  ])('names 106 · 0100: %s', (_case, p) => {
    for (const agBeschaeftigungsart of ['svpflichtig', 'minijob']) {
      expect(proposals(p, job({ agBeschaeftigungsart }))).toBe('101 (p) · 1111 (p)');
      expect(text(p, job({ agBeschaeftigungsart }))).toMatch(/106 · 0100/);
    }
  });

  it.each<[string, Answers, Answers, string]>([
    ['30 hours', teilzeit, { agWochenstunden: '30' }, '101 · 1111'],
    ['full time', teilzeit, { agArbeitszeitform: 'vollzeit' }, '101 · 1111'],
    ['a doctorate', student({ studienArt: 'promotion' }), {}, '101 · 1111'],
    ['on leave', { ...teilzeit, urlaubssemester: true }, {}, '101 · 1111'],
    ['a Minijob', teilzeit, pay('500.00'), '109 (p) · 6100'],
    ['full-time studies', student(), {}, '106 (p) · 0100 (p)'],
  ])('and not where it cannot apply or decides nothing: %s', (_case, p, more, expected) => {
    expect(proposals(p, job(more))).toBe(expected);
  });

  it('counts unknown hours as open, unless the others are too many alone', () => {
    const open = (hours: string) =>
      HINT_TESTS.werkstudentenprivilegNachArbeitszeitMoeglich?.run([
        'andere',
        ...Array<null>(11).fill(null),
        false,
        '2026-03-01',
        null,
        false,
        [hours],
      ])?.holds;
    expect(open('15')).toBe(true);
    expect(open('25')).toBe(false);
  });
});

describe('„kein Arbeitsentgelt“ outside the Vorruhestand', () => {
  const none = { agEntgeltArt: 'keines' };
  it.each<[string, Answers, Answers, string]>([
    ['a voluntary internship', person(), praktikum(none), '101 (p) · 1111 (p)'],
    ['an insured job', person(), employer(none), '101 (p) · 1111 (p)'],
    ['a Werkstudent', student(), werkstudent(none), '106 (p) · 0100 (p)'],
  ])('is doubted: %s', (_case, p, a, expected) => {
    expect(proposals(p, a)).toBe(expected);
    expect(text(p, a)).toMatch(/Ohne Entgelt entsteht keine Versicherungspflicht/);
  });
});

describe('an Aushilfe of a pensioner with an end, but „befristet: Nein“', () => {
  const old = person({
    ...full,
    geburtsdatum: '1955-05-05',
    renteSeit: '2022-01-01',
    artLautVereinbarung: 'aushilfe',
    vorbeschJahr: false,
  });
  const job = (more: Answers = {}) =>
    shortTerm({ agKurzfristigBis: '2026-05-20', agKurzfristigArbeitstage: '40', ...more });
  const open = { agBefristet: false };

  it('names the short-term job it would be', () => {
    expect(proposals(old, job())).toBe('110 · 0000');
    expect(proposals(old, job(open))).toBe('119 (p) · 3321');
    expect(text(old, job(open))).toMatch(/110 · 0000/);
  });
  it('is quiet where the time limits are exceeded anyway', () => {
    const long = { agKurzfristigBis: '2026-12-20', agKurzfristigArbeitstage: '150' };
    expect(proposals(old, job({ ...open, ...long }))).toBe('119 · 3321');
  });
});

describe('a case without any contribution after the Regelaltersgrenze', () => {
  const p = (more: Answers = {}) =>
    person({
      status: 'beamter',
      beamtBeihilfe: true,
      bezugRente: true,
      rentenart: 'emVoll',
      ...privat,
      ...befreit,
      ...more,
    });
  it('is 101, for the employer pays to the Arbeitslosenversicherung', () => {
    expect(proposals(p({ geburtsdatum: '1955-05-05' }), employer())).toBe('101 · 0020');
    expect(proposals(p({ geburtsdatum: '1970-05-05' }), employer())).toBe('190 (p) · 0000');
  });
});

it('leaves the published 1.3.0 as it is', () => {
  const job = employer({ ...pay('1200.00'), agWochenstunden: '15' });
  expect(proposals(student({ studienArt: 'teilzeit' }), job, before)).toBe('101 · 1111');
});
