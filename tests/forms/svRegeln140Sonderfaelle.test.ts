// Personalfragebogen draft 1.4.0: the special cases of the audit of December 2026 — insured in
// another state, a waiver of the freedom from the RV that arrives after the start, Minijobs in a
// private household under another name, Vorruhestandsgeld without any contribution. "(p)" = "bitte
// prüfen". Fictitious persons. Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { ANLAGE_16 } from '../support/anlage16';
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
  shortTerm,
  student,
  vorruhestand,
  werkstudent,
} from '../support/svRegeln';

/** What the Kanzlei reads about Personengruppe and Beitragsgruppen. */
const reasons = (p: Answers, a: Answers) => {
  const { pgr, bgr } = assess(p, a, form);
  return [pgr, bgr].map((d) => (d === undefined ? '' : proposalLine(d)));
};

describe('insured in another state', () => {
  const ausland = (a1: boolean): Answers => ({
    agAuslandSvBetrieb: true,
    agSvAusland: true,
    agSvAuslandStaat: 'Polen',
    agSvAuslandA1: a1,
  });

  it.each<[string, Answers]>([
    ['a full job', employer({ agMonatsentgelt: '2500.00' })],
    ['a Minijob', minijob()],
    ['a short-term job', shortTerm()],
  ])('proposes no German key for %s, with or without the A1', (_name, a) => {
    for (const a1 of [true, false]) {
      const job = { ...a, ...ausland(a1) };
      expect(proposals(person(), job)).toBe('prüfen (p) · ???? (p)');
      expect(shownValue(assess(person(), job, form).uebergang)).toBe('? (p)');
      for (const text of reasons(person(), job)) expect(text).toContain('883/2004');
    }
  });

  it('leaves the proposal alone where the firm has such people, but not this one', () => {
    const job = employer({ agMonatsentgelt: '2500.00' });
    expect(proposals(person(), { ...job, agAuslandSvBetrieb: true, agSvAusland: false })).toBe(
      proposals(person(), job),
    );
  });

  it('is named to the Kanzlei with the A1 too', () => {
    expect(hints(person(), employer(ausland(true)))).toContain('agSvAuslandMitA1');
    expect(hints(person(), employer(ausland(true)))).not.toContain('agSvAuslandOhneA1');
    expect(hints(person(), employer(ausland(false)))).toContain('agSvAuslandOhneA1');
    expect(hints(person(), employer(ausland(false)))).not.toContain('agSvAuslandMitA1');
  });

  it('points to a place of work abroad, unless the person is insured there', () => {
    const dort = { agArbeitsortBundesland: 'ausland' };
    expect(hints(person(), employer(dort))).toContain('arbeitsortAusland');
    expect(hints(person(), employer({ ...dort, ...ausland(true) }))).not.toContain(
      'arbeitsortAusland',
    );
    expect(hints(person(), employer({ agArbeitsortBundesland: 'BE' }))).not.toContain(
      'arbeitsortAusland',
    );
  });
});

describe('waiver of the freedom from the RV (§ 5 Abs. 4 S. 2 SGB VI)', () => {
  const eingang = (tag: string): Answers => ({
    agBeschaeftigungsbeginn: '2026-03-01',
    agUnterlagen: ['rvVerzicht'],
    agRvVerzichtEingang: tag,
  });
  const rentner = (more: Answers = {}) =>
    person({ geburtsdatum: '1955-05-05', ...full, rvVerzicht: 'ja', ...more });
  const nie: Answers = {
    ...full,
    bezugRente: false,
    rentenart: null,
    renteSeit: null,
    rvNieVersichert: 'nieVersichert',
  };
  const pension: Answers = {
    ...full,
    geburtsdatum: '1962-05-05',
    bezugRente: false,
    rentenart: null,
    renteSeit: null,
    bezugPension: true,
    pensionArt: 'alter',
  };
  const voll = (more: Answers = {}) => employer({ agMonatsentgelt: '2500.00', ...more });
  const zuLang: Answers = {
    agKurzfristigBis: '2026-12-31',
    agBefristetBis: '2026-12-31',
    agKurzfristigArbeitstage: '120',
    agMonatsentgelt: '500.00',
  };

  // Person, job, with the waiver on the first day, with the waiver on 20.08.2026.
  it.each<[string, Answers, Answers, string, string]>([
    ['Vollrente', rentner(), voll(), '120 · 3121', '119 (p) · 3321 (p)'],
    ['Pension', rentner(pension), voll(), '120 · 3111', '119 (p) · 3311 (p)'],
    ['nie versichert', rentner(nie), voll(), '101 · 1121', '101 · 1321 (p)'],
    ['Minijob', rentner(), minijob(), '109 · 6100', '109 · 6500 (p)'],
    [
      'als Minijob vorgesehen, aber keiner',
      rentner(),
      minijob({ agMonatsentgelt: '900.00' }),
      '120 (p) · 3121',
      '119 (p) · 3321 (p)',
    ],
    [
      'als Aushilfe vorgesehen, aber ein Minijob',
      rentner(),
      shortTerm(zuLang),
      '109 (p) · 6100',
      '109 (p) · 6500 (p)',
    ],
    [
      'daneben eine Befreiung für das Versorgungswerk',
      rentner({ versorgungswerk: 'befreit' }),
      voll(),
      '120 (p) · 3121 (p)',
      '119 (p) · 3321 (p)',
    ],
    [
      'Studium unklar',
      student({ ...full, geburtsdatum: '1955-05-05', rvVerzicht: 'ja', studienArt: 'dual' }),
      werkstudent({ agMonatsentgelt: '900.00' }),
      '120 (p) · 3121 (p)',
      '119 (p) · 3321 (p)',
    ],
    ['Vorruhestandsgeld', rentner(pension), vorruhestand(), '108 · 3101', '108 · 3301 (p)'],
  ])('works only from its receipt: %s', (_name, p, a, onTime, late) => {
    expect(proposals(p, { ...a, ...eingang('2026-03-01') }), 'on the first day').toBe(onTime);
    expect(proposals(p, { ...a, ...eingang('2026-02-10') }), 'before').toBe(onTime);
    expect(proposals(p, { ...a, ...eingang('2026-08-20') }), 'in August').toBe(late);
    // The day counts, not the month.
    expect(proposals(p, { ...a, ...eingang('2026-03-20') }), 'in the first month').toBe(late);
  });

  it('names the day of the receipt and what applies from then on', () => {
    const [pgr, bgr] = reasons(rentner(), voll(eingang('2026-08-20')));
    expect(pgr).toContain('Eingang der Verzichtserklärung: 20.08.2026.');
    expect(pgr).toContain('ab dann 120');
    expect(bgr).toContain('Eingang der Verzichtserklärung: 20.08.2026.');
    const [, minijobBgr] = reasons(rentner(), minijob(eingang('2026-08-20')));
    expect(minijobBgr).toContain('Eingang der Verzichtserklärung: 20.08.2026.');
  });

  it('proposes only combinations DEÜV Anlage 16 allows', () => {
    for (const a of [
      voll(),
      minijob(),
      shortTerm(zuLang),
      minijob({ agMonatsentgelt: '900.00' }),
    ]) {
      const { pgr, bgr } = assess(rentner(), { ...a, ...eingang('2026-08-20') }, form);
      [...(bgr?.value ?? '')].forEach((digit, i) => {
        expect(ANLAGE_16[pgr?.value ?? '']?.[i], bgr?.value).toContain(digit);
      });
    }
  });

  it('changes nothing before the month after the Regelaltersgrenze: insured anyway', () => {
    // Born 10.12.1959: the Regelaltersgrenze (66 years 2 months) falls into February 2026.
    const p = rentner({ geburtsdatum: '1959-12-10', renteSeit: '2026-01-01', ragErreicht: 'ja' });
    const a = voll({ ...eingang('2026-08-20'), agBeschaeftigungsbeginn: '2026-02-15' });
    expect(proposals(p, a)).toBe('120 · 3111');
  });
});

describe('private household', () => {
  const haushalt: Answers = { agPrivathaushalt: true };
  const stunden: Answers = { agVorlesungszeitStunden: '8' };
  const bisZweiMonate: Answers = {
    agBeschaeftigungsbeginn: '2026-03-01',
    agBefristet: true,
    agBefristetBis: '2026-04-30',
  };
  const praktikant = person({ artLautVereinbarung: 'praktikum' });
  const arbeitslos = { status: 'arbeitslos', leistungArbeitslos: 'keine' };

  it.each<[string, Answers, Answers, string]>([
    ['Werkstudent', student(), werkstudent({ ...stunden, agMonatsentgelt: '500.00' }), '109'],
    [
      'voluntary internship',
      praktikant,
      praktikum({ agPraktikumArt: 'freiwillig', agMonatsentgelt: '300.00' }),
      '109',
    ],
    ['job meant to be insured', person(), employer({ agMonatsentgelt: '500.00' }), '109 (p)'],
    [
      'Werkstudent for two months',
      student(),
      werkstudent({ ...stunden, ...bisZweiMonate, agMonatsentgelt: '900.00' }),
      '110',
    ],
    [
      'voluntary internship of two months',
      praktikant,
      praktikum({
        agPraktikumArt: 'freiwillig',
        agBeschaeftigungsbeginn: '2026-03-01',
        agPraktikumBis: '2026-04-30',
        agMonatsentgelt: '900.00',
      }),
      '110',
    ],
  ])('keeps out a Minijob or short-term job chosen as %s', (_name, p, a, group) => {
    expect(shownValue(assess(p, a, form).pgr)).toBe(group);
    expect(exclusions(p, a)).toEqual([]);
    expect(exclusions(p, { ...a, ...haushalt })).toHaveLength(1);
    expect(exclusions(p, { ...a, ...haushalt })[0]).toMatch(/^haushaltsscheck/);
  });

  it.each<[string, Answers, Answers, string]>([
    ['a full job', person(), employer({ agMonatsentgelt: '2500.00' }), '101'],
    [
      'a Werkstudent over the limit',
      student(),
      werkstudent({ ...stunden, agMonatsentgelt: '900.00' }),
      '106',
    ],
    [
      'an unemployed Werkstudent over the limit for two months',
      student(arbeitslos),
      werkstudent({ ...stunden, ...bisZweiMonate, agMonatsentgelt: '900.00' }),
      '101 (p)',
    ],
  ])('still takes %s', (_name, p, a, group) => {
    expect(shownValue(assess(p, a, form).pgr)).toBe(group);
    expect(exclusions(p, { ...a, ...haushalt })).toEqual([]);
  });

  it('waits for the person where the employer comes first', () => {
    const a = { ...werkstudent({ ...stunden, agMonatsentgelt: '500.00' }), ...haushalt };
    expect(exclusions({}, a)).toEqual([]);
    expect(exclusions(person(), { ...minijob(), ...haushalt })).toEqual(['haushaltsscheck']);
  });
});

describe('Vorruhestandsgeld in the Übergangsbereich', () => {
  const uebergang = (p: Answers) =>
    shownValue(assess(p, vorruhestand({ agVorruhestandBetrag: '1000.00' }), form).uebergang);
  const privat = { krankenversicherung: 'privat' };

  it('is none where no contribution is left', () => {
    const p = person({ ...privat, versorgungswerk: 'befreit' });
    expect(proposals(p, vorruhestand({ agVorruhestandBetrag: '1000.00' }))).toBe('108 · 0000 (p)');
    expect(uebergang(p)).toBe('0');
  });

  it('stays one with at least one contribution', () => {
    expect(uebergang(person())).toBe('1');
    expect(uebergang(person(privat))).toBe('1');
    expect(uebergang(person({ versorgungswerk: 'befreit' }))).toBe('1');
  });
});
