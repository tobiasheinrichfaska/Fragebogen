// Personalfragebogen draft 1.4.0: the findings of the last audit round of December 2026 on the SV
// proposals — what runs next to a short-term job, other jobs with converted pay, a change of an
// existing job, parental leave at the JAEG, further Minijobs, open answers of privately insured
// persons, late exemption requests, Altersteilzeit, jobs that have ended. "(p)" = "bitte prüfen".
// Fictitious persons. Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { checkHints } from '../../src/logic/hints';
import type { FieldValue } from '../../src/logic/model';
import { availableOptions } from '../../src/logic/optionConditions';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  before,
  employer,
  exclusions,
  form,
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
/** Everything the Kanzlei reads about the proposals of one case. */
const text = (p: Answers, a: Answers, of = form) => {
  const { pgr, bgr, uebergang, taetigkeit } = assess(p, a, of);
  return [pgr, bgr, uebergang, taetigkeit].map((d) => (d ? proposalLine(d) : '')).join('\n');
};
const all = (p: Answers, a: Answers, of = form) =>
  `${proposals(p, a, of)} · ${shownValue(assess(p, a, of).uebergang)}`;
const hintText = (p: Answers, a: Answers, id: string) => {
  const hint = checkHints(withBoth(p, a, form), form.definition).find((h) => h.id === id);
  return hint === undefined ? undefined : [hint.message, ...hint.detail].join(' ');
};
const privat = {
  krankenversicherung: 'privat',
  pkvBestand2002: 'nein',
  gkvLetzte5Jahre: 'teilweise',
  kvBefreiung: 'nein',
};

describe('short-term next to a main occupation (GfR 2026 B 2.3.3.1, example 39)', () => {
  const vorher = (vbArt = 'mehr'): Answers => ({
    artLautVereinbarung: 'aushilfe',
    vorbeschJahr: true,
    vorbeschaeftigungen: [
      {
        rowId: 'r1',
        vbArbeitgeber: 'Früherer Betrieb',
        vbVon: '2026-01-01',
        vbBis: '2026-05-31',
        vbArt,
        vbArbeitstage: '105',
        vbEntgeltMonat: '2500.00',
      },
    ],
  });
  const aushilfe = shortTerm({
    agBeschaeftigungsbeginn: '2026-10-01',
    agKurzfristigBis: '2026-10-31',
    agBefristetBis: '2026-10-31',
    agKurzfristigArbeitstage: '20',
    agMonatsentgelt: '1500.00',
  });
  const seitJuni = { jobSeit: '2026-06-01' };

  it.each<[string, Answers]>([
    ['a main job', others(['svpflichtig', '3000.00', seitJuni])],
    ['a training', others(['ausbildung', '1100.00', seitJuni])],
    ['a Freiwilligendienst', others(['freiwilligendienst', '400.00', seitJuni])],
    ['a civil servant', { status: 'beamter', beamtBeihilfe: true }],
    ['a voluntary service as status', { status: 'dienst' }],
    ['a self-employed activity', { ...selfEmployed, selbstStunden: '40' }],
  ])('is not berufsmäßig because of an earlier job: %s', (_name, now) => {
    const p = person({ ...vorher(), ...now });
    expect(proposals(p, aushilfe)).toBe('110 · 0000');
    expect(text(p, aushilfe)).toContain('B 2.3.3.1');
  });

  it('stays berufsmäßig without one, with a Minijob only and once the main job has ended', () => {
    for (const now of [
      {},
      others(['minijob', '300.00', seitJuni]),
      others(['svpflichtig', '3000.00', { ...seitJuni, jobBefristetBis: '2026-09-30' }]),
    ]) {
      expect(proposals(person({ ...vorher(), ...now }), aushilfe)).toMatch(/^101 \(p\)/);
    }
  });

  it('stays berufsmäßig in parental leave (B 2.3.3.4)', () => {
    const p = person({
      ...vorher(),
      elternzeitAnderswo: true,
      ...others(['svpflichtig', '0.00', seitJuni]),
    });
    expect(proposals(p, aushilfe)).toMatch(/^101 \(p\)/);
  });
});

describe('other jobs next to a pay whose conversion is open', () => {
  const offen: Answers = {
    agBav: 'beides',
    agBavVertraege: [{ rowId: 'r1', bavWeg: 'direktversicherung', bavBeitrag: '50.00' }],
  };
  const haupt: [string, string] = ['svpflichtig', '2400.00'];

  it('adds the Minijobs up all the same', () => {
    expect(proposals(person(others(['minijob', '500.00'])), minijob(offen))).toBe('101 (p) · 1111');
  });
  it('sees that another Minijob next to the main job was first', () => {
    const p = person(others(haupt, ['minijob', '300.00']));
    expect(proposals(p, minijob(offen))).toBe('101 (p) · 1101 (p)');
  });
  it('sees that a Werkstudent with two small jobs has no Minijob', () => {
    const p = student(others(['minijob', '400.00', { jobStundenWoche: '8' }]));
    const a = werkstudent({ ...offen, agMonatsentgelt: '400.00', agVorlesungszeitStunden: '8.00' });
    expect(proposals(p, a)).toMatch(/^106/);
  });
  it('sees it for an internship next to a main job', () => {
    const p = person(others(haupt, ['minijob', '300.00']));
    expect(proposals(p, praktikum({ ...offen, agMonatsentgelt: '400.00' }))).toMatch(/^101/);
  });
});

describe('a change of an existing job', () => {
  const seit = (ersteintritt: string, more: Answers = {}): Answers => ({
    agAnlass: 'aenderung',
    agErsteintritt: ersteintritt,
    ...more,
  });

  it('is the first Minijob by the day it was taken up, not by the day of the change', () => {
    const p = person(
      others(
        ['svpflichtig', '2400.00', { jobSeit: '2015-01-01' }],
        ['minijob', '300.00', { jobSeit: '2024-01-01' }],
      ),
    );
    const a = minijob(seit('2020-01-01'));
    expect(proposals(p, a)).toBe('109 (p) · 6100 (p)');
    // Whether it was a Minijob all the time, the form does not ask: both days are named.
    expect(text(p, a)).toContain('01.01.2020');
    expect(text(p, a)).toContain('01.03.2026');
    // Taken up after the other one, it stays the second.
    expect(proposals(p, minijob(seit('2025-01-01')))).toBe('101 (p) · 1101 (p)');
    expect(text(p, minijob(seit('2025-01-01')))).not.toContain('Ersteintritt');
  });

  it('counts ten weeks and one week from the first entry (§ 3 Abs. 3 EntgFG)', () => {
    const until = (bis: string) => ({ agBefristet: true, agBefristetBis: bis });
    expect(proposals(person(), employer(seit('2025-05-01', until('2026-04-30'))))).toBe(
      '101 · 1111',
    );
    // Fixed to at most three months it may be short-term, whatever the employer calls it.
    expect(proposals(person(), employer(until('2026-04-30')))).toBe('101 (p) · 3111 (p)');
    const kurz = employer(seit('2025-05-01', until('2026-03-04')));
    expect(exclusions(person(), kurz)).toEqual([]);
    expect(proposals(person(), kurz)).toBe('101 · 1111');
    expect(exclusions(person(), employer(until('2026-03-04')))).toEqual([
      'unstaendigVersicherungspflichtig',
    ]);
    const klein = until('2026-03-04');
    expect(hints(person(), minijob(klein))).toContain('unstaendigMoeglich');
    expect(hints(person(), minijob(seit('2025-05-01', klein)))).not.toContain('unstaendigMoeglich');
  });
});

describe('a main job at rest in parental leave (GfR 2026 B 2.2.2.4)', () => {
  const ruhend = (pay: string, ...more: [string, string, Answers?][]) => ({
    elternzeitAnderswo: true,
    ...others(['svpflichtig', pay], ...more),
  });

  it('does not count for the JAEG', () => {
    const a = employer({ agMonatsentgelt: '1500.00' });
    expect(proposals(person({ ...privat, ...ruhend('7000.00') }), a)).toBe('101 · 1111 (p)');
    expect(proposals(person(ruhend('0.00')), a)).toBe('101 · 1111');
    const zweiMinijobs = person(ruhend('7000.00', ['minijob', '300.00']));
    expect(proposals(zweiMinijobs, minijob())).toMatch(/^101 \(p\) · 11/);
  });

  it('names the JAEG where the person earns there and both together exceed it', () => {
    const text = (p: Answers, a: Answers) => proposalLine(assess(p, a, form).bgr as never);
    const a = (agMonatsentgelt: string) => employer({ agMonatsentgelt });
    for (const [dort, hier] of [
      ['6500.00', '1000.00'],
      ['4000.00', '3000.00'],
      ['7000.00', '1500.00'],
    ] as const) {
      for (const kv of [{}, privat, { krankenversicherung: 'keine' }]) {
        const p = person({ ...ruhend(dort), ...kv });
        expect(proposals(p, a(hier))).toBe('101 · 1111 (p)');
        expect(text(p, a(hier))).toContain('B 2.2.2.4');
        expect(text(p, a(hier))).toContain('Teilzeit');
        expect(text(p, a(hier))).toContain('dann 9');
      }
    }
    const urlaub = person({
      artLautVereinbarung: 'aushilfe',
      ruhendeBeschaeftigung: 'unbezahlterUrlaub',
      ...others(['svpflichtig', '6500.00']),
    });
    expect(proposals(urlaub, a('1000.00'))).toMatch(/1111 \(p\)$/);
    expect(text(urlaub, a('1000.00'))).toContain('dann 9');
    // Within the JAEG together, without pay there, or free anyway: nothing to add.
    for (const [p, hier] of [
      [person(ruhend('3000.00')), '2500.00'],
      [person(ruhend('0.00')), '2500.00'],
    ] as const) {
      expect(proposals(p, a(hier))).toBe('101 · 1111');
    }
    expect(text(person(ruhend('7000.00')), minijob())).not.toContain('dann 9');
  });

  it('gives no hint on the JAEG or the BBG', () => {
    const a = employer({ agMonatsentgelt: '1500.00' });
    const ids = hints(person(ruhend('7000.00')), a);
    for (const id of ['jaeg', 'jaegNichtAngegeben', 'mehrfachUeberBbgMonatsentgelt']) {
      expect(ids).not.toContain(id);
      expect(hints(person(others(['svpflichtig', '7000.00'])), a)).toContain(id);
    }
  });

  it('leaves the own pay above the JAEG as it is', () => {
    const a = employer({ agMonatsentgelt: '7000.00', agFirmenzahler: 'firmenzahler' });
    expect(proposals(person(ruhend('0.00')), { ...a, agUeberJaeg: true })).toBe('101 · 9111');
  });
});

describe('students who are self-employed as well (Rundschreiben Studenten Tz. A 1.2.4 a)', () => {
  it('the Kanzlei is told that nobody asked for those hours', () => {
    for (const [a, id] of [
      [werkstudent(), 'studierendeSelbstaendig'],
      [praktikum({ agMonatsentgelt: '1200.00' }), 'studierendeSelbstaendig'],
      [employer({ agMonatsentgelt: '1200.00' }), 'studierendeSelbstaendigArbeitszeit'],
    ] as const) {
      expect(proposals(student(), a)).toMatch(/^106/);
      expect(hintText(student(), a, id)).toContain('selbständigen Tätigkeit');
    }
  });
  it('not where the hours do not matter', () => {
    const ferien = werkstudent({ agNurSemesterferien: true });
    for (const [p, a] of [
      [student(), ferien],
      [student(), minijob()],
      [person(), employer()],
    ] as const) {
      expect(hints(p, a).filter((id) => id.startsWith('studierende'))).toEqual([]);
    }
  });
});

describe('Minijobs added up', () => {
  it('names the sum, not the own pay, as the reason (§ 8 Abs. 2 SGB IV)', () => {
    const p = person(others(['minijob', '400.00']));
    expect(proposals(p, minijob())).toMatch(/^101/);
    const reason = proposalLine(assess(p, minijob(), form).pgr as never);
    expect(reason).toContain('§ 8 Abs. 2 SGB IV');
    expect(reason).toContain('900,00 €');
    expect(reason).not.toContain('übersteigt die Geringfügigkeitsgrenze oder fehlt');
    const zuViel = assess(person(), minijob({ agMonatsentgelt: '700.00' }), form).pgr;
    expect(zuViel?.reason).toContain('übersteigt die Geringfügigkeitsgrenze');
  });

  it('a further Minijob next to a main job free by the JAEG is alike whatever it is called', () => {
    const p = person(others(['svpflichtig', '7000.00'], ['minijob', '150.00']));
    const wie = proposals(p, minijob({ agMonatsentgelt: '400.00' }));
    expect(wie).toBe('101 (p) · 0100 (p)');
    const lang = shortTerm({
      agMonatsentgelt: '400.00',
      agKurzfristigBis: '2026-12-31',
      agBefristetBis: '2026-12-31',
      agKurzfristigArbeitstage: '100',
    });
    expect(proposals(p, lang)).toBe(wie);
    expect(text(p, lang)).not.toContain('mit einem Entgelt über der Geringfügigkeitsgrenze');
    expect(proposals(p, praktikum({ agMonatsentgelt: '400.00' })).slice(-8)).toBe('0100 (p)');
    // Below the JAEG the further Minijob lifts it above: first subject to KV.
    const knapp = person(others(['svpflichtig', '6300.00'], ['minijob', '150.00']));
    expect(proposals(knapp, lang)).toBe(proposals(knapp, minijob({ agMonatsentgelt: '400.00' })));
    // A Werkstudent stays free of the KV: 106 knows no other digit there (DEÜV Anlage 16).
    const studierend = student(others(['svpflichtig', '6300.00'], ['minijob', '150.00']));
    for (const job of [lang, minijob({ agMonatsentgelt: '400.00' })]) {
      expect(proposals(studierend, job)).toBe('106 (p) · 0100 (p)');
    }
  });
});

describe('a job abroad next to this one', () => {
  it('asks which state is competent (Art. 13 VO (EG) 883/2004)', () => {
    const p = person(others(['ausland', '1500.00', { jobStaat: 'Polen' }]));
    expect(hintText(p, employer(), 'weitereBeschaeftigungAusland')).toContain('A1');
    expect(hints(person(), employer())).not.toContain('weitereBeschaeftigungAusland');
    const dort = { agAuslandSvBetrieb: true, agSvAusland: true, agSvAuslandStaat: 'Polen' };
    expect(hints(p, employer(dort))).not.toContain('weitereBeschaeftigungAusland');
  });
});

describe('open answers of persons not insured in the GKV', () => {
  const a = (pay: string) => employer({ agMonatsentgelt: pay });

  it('names the JAEG of § 6 Abs. 7 SGB V where only the answer about 2002 decides', () => {
    const p = person({ ...privat, pkvBestand2002: 'unbekannt' });
    expect(proposals(p, a('6000.00'))).toBe('101 · 1111 (p)');
    expect(text(p, a('6000.00'))).toContain('§ 6 Abs. 7 SGB V');
    expect(text(p, a('5000.00'))).not.toContain('§ 6 Abs. 7 SGB V');
    expect(text(person(privat), a('6000.00'))).not.toContain('§ 6 Abs. 7 SGB V');
  });
  it('asks for the notice where an exemption is not known', () => {
    const p = person({ ...privat, kvBefreiung: 'unbekannt' });
    expect(proposals(p, a('5000.00'))).toBe('101 · 1111 (p)');
    expect(text(p, a('5000.00'))).toContain('Bescheid');
    expect(text(p, a('5000.00'))).not.toContain('kein Grund für Versicherungsfreiheit erkennbar');
  });
  it('names § 6 Abs. 3a SGB V from 55 on for persons not insured at all', () => {
    const p = (geburtsdatum: string) => person({ geburtsdatum, krankenversicherung: 'keine' });
    expect(proposals(p('1966-01-01'), a('2500.00'))).toBe('101 · 1111 (p)');
    expect(text(p('1966-01-01'), a('2500.00'))).toContain('§ 6 Abs. 3a SGB V');
    expect(text(p('1990-01-01'), a('2500.00'))).not.toContain('§ 6 Abs. 3a SGB V');
  });
});

describe('a request for the RV exemption that arrives in a later month', () => {
  const wunsch: Answers = { artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'ja' };
  const spaet: Answers = { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-05-04' };

  it('matters in a Minijob only', () => {
    expect(proposals(person(wunsch), minijob(spaet))).toBe('109 · 6100 (p)');
    expect(text(person(wunsch), minijob(spaet))).toContain('Wirkt ab 01.05.2026');
    for (const a of [
      employer({ ...spaet, agMonatsentgelt: '1200.00' }),
      training({ ...spaet, agMonatsentgelt: '900.00' }),
    ]) {
      expect(text(person(wunsch), a)).not.toContain('Befreiungsantrag erst nach dem Monat');
    }
    expect(proposals(person(wunsch), employer({ ...spaet, agMonatsentgelt: '1200.00' }))).toBe(
      '101 · 1111',
    );
  });
  it('is not needed next to a Minijob already exempt (§ 6 Abs. 1b SGB VI)', () => {
    const p = person({ ...wunsch, ...others(['minijob', '80.00', { jobRvBefreit: 'ja' }]) });
    expect(proposals(p, minijob(spaet))).toMatch(/^109.* · 6500/);
  });
  it('counts in a helper job that is a Minijob', () => {
    const a = shortTerm({
      ...spaet,
      agMonatsentgelt: '500.00',
      agKurzfristigBis: '2026-12-31',
      agBefristetBis: '2026-12-31',
    });
    expect(proposals(person(wunsch), a)).toMatch(/ · 6100 \(p\)$/);
    expect(text(person(wunsch), a)).toContain('Wirkt ab 01.05.2026');
  });
});

describe('Altersteilzeit', () => {
  const atz = (more: Answers) =>
    employer({
      agArbeitszeitmodell: 'altersteilzeit',
      agAtzModell: 'teilzeit',
      agAtzVorherStunden: '40.00',
      ...more,
    });
  const p = person({ geburtsdatum: '1964-05-17' });

  it('within the Minijob limit keeps 103 and names the other reading', () => {
    expect(proposals(p, atz({ agMonatsentgelt: '500.00' }))).toBe('103 (p) · 1111 (p)');
    const reason = assess(p, atz({ agMonatsentgelt: '500.00' }), form).pgr?.reason ?? '';
    expect(reason).toContain('Geringfügigkeitsgrenze');
    expect(reason).toContain('109');
    expect(proposals(p, atz({ agMonatsentgelt: '2500.00' }))).toMatch(/^103.* · 1111$/);
  });
  it('is none in a job chosen as Minijob or short-term', () => {
    const klein = atz({ agBeschaeftigungsart: 'minijob', agMonatsentgelt: '500.00' });
    expect(proposals(p, klein)).toBe('109 · 6100');
    const aushilfe = shortTerm({
      agArbeitszeitmodell: 'altersteilzeit',
      agAtzModell: 'teilzeit',
      agKurzfristigBis: '2026-04-30',
      agBefristetBis: '2026-04-30',
      agKurzfristigArbeitstage: '30',
    });
    const helfer = {
      ...p,
      artLautVereinbarung: 'aushilfe',
      vorbeschJahr: false,
      status: 'haushalt',
    };
    expect(proposals(helfer, aushilfe)).toBe('110 · 0000');
    for (const a of [klein, aushilfe]) expect(hints(p, a)).toContain('altersteilzeitMinijob');
    expect(hints(p, atz({}))).not.toContain('altersteilzeitMinijob');
  });
});

describe('reasons and checks', () => {
  it('Vorruhestandsgeld in the RV: the time right before decides (§ 3 S. 1 Nr. 4 SGB VI)', () => {
    const rule = form.definition.derivations
      ?.find((d) => d.id === 'bgrRv')
      ?.rules?.find((r) => r.reason.includes('§ 3 S. 1 Nr. 4 SGB VI'));
    expect(rule?.reason).toContain('unmittelbar vor');
  });
  it('a pension for full Erwerbsminderung frees from the AV without a check', () => {
    const p = person({ bezugRente: true, rentenart: 'emVoll', status: 'ruhestand' });
    expect(proposals(p, employer())).toBe('101 · 3101');
  });

  it('the Übergangsbereich names the sum where only the sum decides', () => {
    const p = person(others(['minijob', '420.00', {}], ['minijob', '500.00']));
    const knapp = employer({ agMonatsentgelt: '1700.00' });
    const seite = person(others(['svpflichtig', '3000.00'], ['minijob', '300.00']));
    const atz = employer({
      agArbeitszeitmodell: 'altersteilzeit',
      agAtzModell: 'teilzeit',
      agAtzVorherStunden: '40.00',
      agMonatsentgelt: '500.00',
    });
    const cases: [Answers, Answers, string][] = [
      [p, knapp, '500,00 €'],
      [seite, minijob({ agMonatsentgelt: '300.00' }), '3.000,00 €'],
      [person({ geburtsdatum: '1964-05-17' }), atz, '500,00 €'],
    ];
    for (const [who, a, amount] of cases) {
      const uebergang = assess(who, a, form).uebergang;
      expect(shownValue(uebergang)).toBe('0');
      expect(uebergang?.reason).not.toContain('Arbeitsentgelt über 2.000 €');
      expect(uebergang?.detail.join(' ')).toContain(amount);
    }
    const viel = assess(person(), employer({ agMonatsentgelt: '2500.00' }), form).uebergang;
    expect(shownValue(viel)).toBe('0');
    expect(viel?.detail.join(' ')).toContain('2.500,00 €');
  });

  it('digit 9 asks for a check where a job with an end is said to be open-ended', () => {
    const p = person({ schulabschluss: 'abitur', berufsabschluss: 'bachelor' });
    const stelle = { agKldb: '71402', agArbeitnehmerueberlassung: false };
    const last = (a: Answers) => shownValue(assess(p, { ...a, ...stelle }, form).taetigkeit);
    expect(last(shortTerm({ agBefristet: false, agArbeitszeitform: 'teilzeit' }))).toMatch(
      /2 \(p\)$/,
    );
    const dienst = employer({
      agBeschaeftigungsart: 'freiwilligendienst',
      agArbeitszeitform: 'vollzeit',
      agMonatsentgelt: '400.00',
    });
    expect(last(dienst)).toMatch(/1 \(p\)$/);
    expect(last({ ...dienst, agBefristet: true, agBefristetBis: '2027-02-28' })).toMatch(/3$/);
    expect(last(employer())).toMatch(/2$/);
  });
});

describe('one bAV contract above 4 %', () => {
  it('is known: no check where no reading changes the value', () => {
    const p = person();
    const a = minijob({
      agBeschaeftigungsart: 'svpflichtig',
      agMonatsentgelt: '1500.00',
      agBav: 'umwandlung',
      agBavVertraege: [
        { rowId: 'r1', bavWeg: 'direktversicherung', bavBeitrag: '400.00', bavZuschuss: '0.00' },
      ],
    });
    expect(all(p, a)).toBe('101 · 1111 · 1');
  });
  it('stays open without its amount, or with an unstated subsidy that decides', () => {
    const job = (agMonatsentgelt: string, contract: Answers) =>
      minijob({
        agBeschaeftigungsart: 'svpflichtig',
        agMonatsentgelt,
        agBav: 'beides',
        agBavVertraege: [{ rowId: 'r1', bavWeg: 'direktversicherung', ...contract }],
      });
    const unstated = { bavBeitrag: '400.00' };
    expect(all(person(), job('1500.00', { bavZuschuss: '20.00' }))).toMatch(/ · 1 \(p\)$/);
    // 2.250 € − 338 € is within 2.000 €, without a conversion 2.250 € is not.
    expect(all(person(), job('2250.00', unstated))).toMatch(/ · 1 \(p\)$/);
    // 1.500 € is within the range either way: nothing is open (audit 2026-12-25).
    expect(all(person(), job('1500.00', unstated))).toMatch(/ · 1$/);
  });
});

describe('other jobs that ended before the start', () => {
  const endet = { jobBefristetBis: '2026-02-28' };

  it('give no hint about several jobs, whatever the own pay', () => {
    const p = person(others(['svpflichtig', '5000.00', endet]));
    const viel = { agFirmenzahler: 'firmenzahler', agUeberJaeg: true };
    for (const a of [
      employer({ ...viel, agMonatsentgelt: '6000.00' }),
      employer({
        ...viel,
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '40.00',
        agErwartetMonat: '6000.00',
        agMonatsentgelt: null,
      }),
    ]) {
      for (const of of [form, before]) {
        expect(hints(p, a, of).filter((id) => id.startsWith('mehrfachUeberBbg'))).toEqual([]);
      }
    }
  });

  it('leave the proposals and hints as without them', () => {
    const p = person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'ja' });
    const beendet = { ...p, ...others(['svpflichtig', '1500.00', endet]) };
    const a = minijob({ agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-01' });
    expect(all(beendet, a)).toBe(all(p, a));
    expect(hints(beendet, a)).toEqual(hints(p, a));
    const versichert = employer({ agMonatsentgelt: '1500.00' });
    expect(all(beendet, versichert)).toBe(all(p, versichert));
  });
});

// Second audit round of 2026-12-25.
describe('a short-term job of a person who was not asked about earlier jobs of the year', () => {
  const vorher: Answers = {
    vorbeschJahr: true,
    vorbeschaeftigungen: [
      {
        rowId: 'r1',
        vbArbeitgeber: 'Beispiel GmbH',
        vbVon: '2026-02-01',
        vbBis: '2026-04-15',
        vbArt: 'kurzfristig',
        vbArbeitstage: '50',
      },
    ],
  };
  const sommer = (more: Answers = {}) =>
    shortTerm({ agBeschaeftigungsbeginn: '2026-06-01', agKurzfristigArbeitstage: '45', ...more });

  it.each(['minijob', 'festeStelle', 'ausbildung'])('is to be checked: %s', (kind) => {
    const p = person({ ...vorher, artLautVereinbarung: kind });
    expect(proposals(p, sommer(), before)).toBe('110 · 0000');
    expect(proposals(p, sommer())).toBe('110 (p) · 0000 (p)');
    expect(text(p, sommer())).toContain('nicht nach früheren Beschäftigungen');
    expect(hints(p, sommer())).toContain('vorbeschaeftigungNichtGefragt');
  });

  it('also up to the Minijob limit with a person who may be berufsmäßig', () => {
    const p = person({ artLautVereinbarung: 'minijob', status: 'arbeitslos' });
    expect(proposals(p, sommer({ agMonatsentgelt: '500.00' }))).toBe('110 (p) · 0000 (p)');
  });

  it('is named for a Werkstudent job and an internship of up to three months too', () => {
    const p = student({ artLautVereinbarung: 'festeStelle' });
    const befristet = { agBefristet: true, agBefristetBis: '2026-04-30' };
    for (const a of [werkstudent(befristet), praktikum({ agPraktikumBis: '2026-04-30' })])
      expect(hints(p, a)).toContain('vorbeschaeftigungNichtGefragt');
    expect(hints(p, employer())).not.toContain('vorbeschaeftigungNichtGefragt');
  });

  it('stays without a check when the person was asked', () => {
    const p = person({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false, status: 'haushalt' });
    expect(proposals(p, sommer())).toBe('110 · 0000');
    expect(hints(p, sommer())).not.toContain('vorbeschaeftigungNichtGefragt');
    const asked = person({ ...vorher, artLautVereinbarung: 'aushilfe' });
    expect(proposals(asked, sommer())).toBe('101 (p) · 3111 (p)');
  });
});

// § 5 Abs. 4 S. 1 Nr. 2 SGB VI: "eine Versorgung nach Erreichen einer Altersgrenze"; BSG vom
// 17.06.1999, B 12 KR 18/98 R: one for Dienstunfähigkeit too, once the Altersgrenze is reached.
describe('a Pension wegen Dienstunfähigkeit after the Altersgrenze', () => {
  const pensioner = (more: Answers = {}) =>
    person({
      geburtsdatum: '1957-05-17',
      status: 'ruhestand',
      bezugPension: true,
      pensionArt: 'dienstunfaehigkeit',
      beamtBeihilfe: true,
      krankenversicherung: 'privat',
      rvNieVersichert: 'nein',
      ...more,
    });
  const field = form.definition.sections
    .flatMap((section) => section.fields)
    .find((f) => f.id === 'pensionArt');
  if (field === undefined) throw new Error('pensionArt');
  const offered = (data: Record<string, FieldValue>) =>
    availableOptions(form.definition, field, { bezugPension: true, ...data }, () => undefined).map(
      (option) => option.id,
    );

  it('is answered as a Versorgung wegen Alters', () => {
    expect(offered({ geburtsdatum: '1957-05-17' })).toEqual(['alter']);
    expect(offered({ geburtsdatum: '1960-01-17', ragErreicht: 'ja' })).toEqual(['alter']);
    expect(offered({ geburtsdatum: '1990-05-17' })).toEqual(['alter', 'dienstunfaehigkeit']);
    expect(field.options?.find((o) => o.id === 'alter')?.label).toMatch(/Dienstunfähigkeit/);
    expect(proposals(pensioner({ pensionArt: 'alter', rvVerzicht: 'nein' }), employer())).toBe(
      '119 · 0320',
    );
  });

  it.each<[string, Answers, string]>([
    ['insured job', employer(), '101 (p) · 0120 (p)'],
    ['Minijob', minijob(), '109 · 0100 (p)'],
  ])('is to be checked where the old answer stands: %s', (_name, a, now) => {
    expect(proposals(pensioner(), a)).toBe(now);
    expect(text(pensioner(), a)).toMatch(
      /Dienstunfähigkeit.*altersgrenze.*Versorgung wegen Alters/,
    );
  });

  it('is to be checked where the birth date contradicts the answer about the Altersgrenze', () => {
    const p = pensioner({ geburtsdatum: '1959-12-17', ragErreicht: 'unbekannt' });
    expect(text(p, employer())).toMatch(/Dienstunfähigkeit.*altersgrenze.*Versorgung wegen Alters/);
  });

  it('leaves the proposal before the Altersgrenze as it is', () => {
    expect(proposals(pensioner({ geburtsdatum: '1990-05-17' }), employer())).toBe('101 · 0110');
  });
});

// § 41 Abs. 2 SGB VI: § 14 Abs. 2 S. 2 TzBfG does not bar it after the Regelaltersgrenze.
describe('a second fixed term without Sachgrund', () => {
  const wieder = employer({
    agFrueherBeschaeftigt: true,
    agErsteintritt: '1990-01-01',
    agBefristet: true,
    agBefristungsart: 'kalender',
    agBefristetBis: '2027-02-28',
    agBefristungsgrund: 'ohneSachgrund',
    agBefristungSchriftlich: 'ja',
    agBefristungSchriftlichAm: '2026-02-01',
  });
  const about = (geburtsdatum: string) =>
    hints(person({ geburtsdatum }), wieder).filter((id) => id.startsWith('sachgrundlos'));

  it('is allowed within limits after the Regelaltersgrenze', () => {
    expect(about('1958-03-10')).toEqual(['sachgrundlosNachRegelaltersgrenze']);
    const message = hintText(
      person({ geburtsdatum: '1958-03-10' }),
      wieder,
      'sachgrundlosNachRegelaltersgrenze',
    );
    expect(message).toMatch(/acht Jahre.*zwölf/);
  });

  it('is as a rule not allowed before it', () => {
    expect(about('1990-05-17')).toEqual(['sachgrundlosVorbeschaeftigung']);
    expect(about('1961-05-17')).toEqual(['sachgrundlosVorbeschaeftigung']);
  });
});

describe('cases the proposals cannot settle', () => {
  it('excludes an Einstiegsqualifizierung instead of proposing a Minijob', () => {
    const p = person({ status: 'schulende', geburtsdatum: '2008-02-17' });
    const eq = praktikum({
      agPraktikumArt: 'einstiegsqualifizierung',
      agMonatsentgelt: '276.00',
    });
    expect(exclusions(p, eq)).toEqual(['einstiegsqualifizierung']);
    expect(proposals(p, eq)).toBe('– · –');
    expect(form.definition.limits?.join(' ')).toContain('Einstiegsqualifizierung');
  });

  it('asks to compare a Vorruhestandsgeld with the former pay (§ 5 Abs. 3 SGB V)', () => {
    const p = person({ artLautVereinbarung: 'vorruhestand', geburtsdatum: '1965-05-17' });
    const reasons = text(p, vorruhestand({ agVorruhestandBetrag: '800.00' }));
    expect(proposals(p, vorruhestand({ agVorruhestandBetrag: '800.00' }))).toBe('108 · 3101 (p)');
    expect(reasons).toMatch(/KV 3[^\n]*65 %/);
    expect(reasons).toMatch(/PV 1[^\n]*65 %/);
  });

  it('names the quota admission for a short-term job of a foreigner (§ 8 Abs. 2a SGB IV)', () => {
    const fremd = person({
      deutscheStaatsangehoerigkeit: false,
      andereStaatsangehoerigkeit: 'georgisch',
      artLautVereinbarung: 'aushilfe',
      vorbeschJahr: false,
    });
    expect(hintText(fremd, shortTerm(), 'kurzfristigKontingent')).toMatch(/Kontingent/);
    expect(hints(fremd, employer())).not.toContain('kurzfristigKontingent');
    expect(hints({ ...fremd, deutscheStaatsangehoerigkeit: true }, shortTerm())).not.toContain(
      'kurzfristigKontingent',
    );
  });
});
