// Personalfragebogen draft 1.4.0, decisions of 2026-12-25: which Personengruppe goes first where two
// fit (Gemeinsame Grundsätze § 28b SGB IV Nr. 1.8, DEÜV Anlagen 2 and 16) — training, a prescribed
// internship or a voluntary service next to a full old-age pension or a Pension wegen Alters —,
// Vorruhestandsgeld next to them, and the JAEG exceeded by a change (Grundsätzliche Hinweise des
// GKV-Spitzenverbandes of 04.12.2026, Nr. 4.2, 6.1). "(p)" = "bitte prüfen". Fictitious persons.
// Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { ANLAGE_16 } from '../support/anlage16';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  allowance,
  employer,
  form,
  full,
  hints,
  person,
  praktikum,
  proposals,
  training,
  vorruhestand,
} from '../support/svRegeln';

const fsj = (more: Answers = {}) =>
  employer({ agBeschaeftigungsart: 'freiwilligendienst', agMonatsentgelt: '500.00', ...more });
const vorNach = (agMonatsentgelt = '900.00', more: Answers = {}) =>
  praktikum({ agPraktikumArt: 'pflichtVorNach', agMonatsentgelt, ...more });
const ausbildung = (amount = '1100.00', more: Answers = {}) =>
  training({ ...allowance(amount), agMonatsentgelt: undefined, ...more });
const known = (answers: Answers) =>
  Object.fromEntries(Object.entries(answers).filter(([, value]) => value !== undefined));
const shown = (p: Answers, a: Answers) => proposals(p, known(a));
const reason = (p: Answers, a: Answers) => {
  const { pgr } = assess(p, known(a), form);
  return pgr === undefined ? '' : proposalLine(pgr);
};

/** A full old-age pension after the Regelaltersgrenze, before it, and a Pension wegen Alters. */
const voll = (more: Answers = {}) =>
  person({ ...full, geburtsdatum: '1955-01-01', rvVerzicht: 'nein', ...more });
const frueh = (more: Answers = {}) => person({ ...full, geburtsdatum: '1963-01-01', ...more });
const pension = (more: Answers = {}) =>
  person({
    status: 'ruhestand',
    bezugPension: true,
    pensionArt: 'alter',
    beamtBeihilfe: true,
    krankenversicherung: 'privat',
    geburtsdatum: '1962-06-06',
    rvVerzicht: 'nein',
    ...more,
  });
const versorgungswerk = (more: Answers = {}) =>
  voll({ rentenart: 'versorgungswerkAlter', versorgungswerk: 'befreit', ...more });

const JOBS: readonly [string, Answers][] = [
  ['Freiwilligendienst', fsj()],
  ['Vor- oder Nachpraktikum', vorNach()],
  ['Vor- oder Nachpraktikum bis 325 €', vorNach('300.00')],
  ['Ausbildung', ausbildung()],
  ['Ausbildung bis 325 €', ausbildung('300.00')],
  ['außerbetriebliche Ausbildung', ausbildung('1100.00', { agAusserbetrieblich: true })],
  ['duales Studium', ausbildung('1500.00', { agBeschaeftigungsart: 'dualesStudium' })],
];

describe.each(JOBS)('%s', (_name, job) => {
  const late = {
    agUnterlagen: ['rvVerzicht'],
    agRvVerzichtEingang: '2026-08-20',
  };

  it('is 119 for persons free of the RV, always to be checked', () => {
    expect(shown(voll(), job)).toBe('119 (p) · 3321');
    expect(shown(voll({ rvVerzicht: 'beratung' }), job)).toBe('119 (p) · 3321 (p)');
    // Before the Regelaltersgrenze the AV is still due in full.
    expect(shown(pension(), job)).toBe('119 (p) · 0310');
    expect(shown(versorgungswerk(), job)).toBe('119 (p) · 3321');
  });

  it('is 120 with a waiver, 119 until it is received', () => {
    expect(shown(voll({ rvVerzicht: 'ja' }), job)).toBe('120 (p) · 3121');
    expect(shown(pension({ rvVerzicht: 'ja' }), job)).toBe('120 (p) · 0110');
    expect(shown(voll({ rvVerzicht: 'ja' }), { ...job, ...late })).toBe('119 (p) · 3321 (p)');
    expect(shown(pension({ rvVerzicht: 'ja' }), { ...job, ...late })).toBe('119 (p) · 0310 (p)');
    expect(reason(voll({ rvVerzicht: 'ja' }), { ...job, ...late })).toContain('ab dann 120');
  });

  it('keeps RV 1 up to the end of the month of the Regelaltersgrenze', () => {
    // Regelaltersgrenze on 14.05.2026.
    const p = (rvVerzicht: string) =>
      person({ ...full, geburtsdatum: '1960-01-15', ragErreicht: 'ja', rvVerzicht });
    for (const answer of ['nein', 'ja']) {
      for (const more of [{}, late]) {
        const day = (agBeschaeftigungsbeginn: string) =>
          assess(p(answer), known({ ...job, ...more, agBeschaeftigungsbeginn }), form);
        expect(day('2026-05-20').pgr?.value, answer).not.toBe('119');
        expect(day('2026-05-20').bgr?.value, answer).toBe('3111');
        expect(day('2026-06-01').pgr?.value, answer).toBe(
          answer === 'nein' || 'agUnterlagen' in more ? '119' : '120',
        );
      }
    }
  });

  it('proposes only combinations DEÜV Anlage 16 allows', () => {
    for (const p of [
      voll(),
      pension(),
      versorgungswerk(),
      versorgungswerk({ geburtsdatum: '1963-01-01' }),
      frueh(),
      frueh({ versorgungswerk: 'befreit' }),
    ]) {
      for (const rvVerzicht of ['nein', 'ja', 'beratung']) {
        for (const more of [{}, late]) {
          const { pgr, bgr } = assess({ ...p, rvVerzicht }, known({ ...job, ...more }), form);
          [...(bgr?.value ?? '?')].forEach((digit, i) => {
            expect(ANLAGE_16[pgr?.value ?? '']?.[i], `${pgr?.value} · ${bgr?.value}`).toContain(
              digit,
            );
          });
        }
      }
    }
  });
});

describe('the reason', () => {
  it('names the rule of the lowest key, Anlage 2 and who bears the contributions', () => {
    for (const job of [fsj(), vorNach(), vorNach('300.00')]) {
      const text = reason(voll(), job);
      expect(text).toContain('§ 28b SGB IV, Fassung ab 01.01.2027, Nr. 1.8');
      expect(text).toContain('105 setzt ein rentenversicherungspflichtiges Praktikum voraus');
      expect(text).toContain('auch mit 119 allein (§ 20 Abs. 3 SGB IV)');
    }
  });

  it('says for a training that the rule speaks for 102 and the Einzugsstelle decides', () => {
    const text = reason(voll(), ausbildung());
    expect(text).toContain('Für 102 spricht dieselbe Regel gegen 119');
    expect(text).toContain('„Auszubildende ohne besondere Merkmale“');
    expect(text).toContain('Im Zweifel entscheidet die Einzugsstelle');
  });
});

describe('a full old-age pension before the Regelaltersgrenze', () => {
  it('is 120 before 121, 122 and 123, but not before 102 and 105', () => {
    expect(shown(frueh(), fsj())).toBe('120 (p) · 3111');
    expect(shown(frueh(), ausbildung('300.00'))).toBe('120 (p) · 3111');
    expect(shown(frueh(), vorNach('300.00'))).toBe('120 (p) · 3111');
    expect(shown(frueh(), ausbildung('1100.00', { agAusserbetrieblich: true }))).toBe(
      '120 (p) · 3111',
    );
    expect(shown(frueh(), ausbildung())).toBe('102 · 3111');
    expect(shown(frueh(), vorNach())).toBe('105 · 3111');
  });

  it('leaves the key of the job where an exemption for the Versorgungswerk leaves RV 0', () => {
    expect(shown(frueh({ versorgungswerk: 'befreit' }), fsj())).toBe('123 · 3011');
  });
});

describe('what stays open', () => {
  it('keeps the conflict between the law and Anlage 16 for persons free of the RV without a pension', () => {
    const p = person({
      status: 'haushalt',
      geburtsdatum: '1955-01-01',
      rvNieVersichert: 'nieVersichert',
      rvVerzicht: 'nein',
    });
    expect(shown(p, fsj())).toBe('123 · 1321 (p)');
    expect(shown(p, ausbildung())).toBe('102 · 1321 (p)');
    expect(proposalLine(assess(p, fsj(), form).bgr as never)).toContain('119, mit der 3 zulässig');
  });

  it('still doubts an enrolled person in a prescribed internship', () => {
    expect(reason(voll({ status: 'student', studienArt: 'vollzeit' }), vorNach())).toContain('190');
  });
});

describe('Vorruhestandsgeld', () => {
  it('has RV 0 and AV 0 next to a Pension wegen Alters or a full old-age pension', () => {
    expect(proposals(pension(), vorruhestand())).toBe('108 (p) · 0000 (p)');
    expect(proposals(voll(), vorruhestand())).toBe('108 (p) · 3001 (p)');
    expect(proposals(versorgungswerk(), vorruhestand())).toBe('108 (p) · 3001 (p)');
    expect(proposals(voll({ rvVerzicht: 'ja' }), vorruhestand())).toBe('108 (p) · 3101 (p)');
    // Up to the Regelaltersgrenze the pension does not free of the RV (§ 5 Abs. 4 SGB VI).
    expect(proposals(frueh(), vorruhestand())).toBe('108 (p) · 3101 (p)');
    expect(proposals(person(), vorruhestand())).toBe('108 · 3101 (p)');
    expect(reason(pension(), vorruhestand())).toContain('frühestmöglichen Beginn der Altersrente');
  });

  it('is outside the Übergangsbereich where no contribution is left', () => {
    const uebergang = (p: Answers, more: Answers = {}) =>
      shownValue(
        assess(p, vorruhestand({ agVorruhestandBetrag: '1500.00', ...more }), form).uebergang,
      );
    expect(uebergang(pension())).toBe('0 (p)');
    expect(uebergang(voll({ krankenversicherung: 'privat' }))).toBe('0 (p)');
    expect(uebergang(pension({ rvVerzicht: 'ja' }))).toBe('1');
    expect(uebergang(voll())).toBe('1');
  });
});

describe('the JAEG exceeded by a change (Grundsätzliche Hinweise Nr. 4.2, 6.1)', () => {
  const second = (jobEntgeltMonat: string): Answers => ({
    weitereBeschaeftigung: true,
    weitereJobs: [
      {
        rowId: 'r1',
        jobArbeitgeber: 'Betrieb',
        jobArt: 'svpflichtig',
        jobSeit: '2025-01-01',
        jobEntgeltMonat,
      },
    ],
  });
  const change = (more: Answers = {}) =>
    employer({ agAnlass: 'aenderung', agBeschaeftigungsbeginn: '2026-07-01', ...more });
  const kv = (p: Answers, a: Answers) => {
    const { bgr } = assess(p, a, form);
    return `${bgr?.value ?? ''} ${bgr === undefined ? '' : proposalLine(bgr)}`;
  };

  it('ends the obligation with the year, except after a Werkstudent job', () => {
    const text = kv(person(), change({ agMonatsentgelt: '7000.00', agUeberJaeg: true }));
    expect(text).toMatch(/^1111 /);
    for (const part of [
      'Nr. 4.2',
      'von Teilzeit in Vollzeit',
      'die Übernahme nach einer Ausbildung oder einem dualen Studium',
      'als Werkstudent(in) krankenversicherungsfrei (§ 6 Abs. 1 Nr. 3 SGB V), gilt das sofort',
      'neuen Vertrag ohne Unterbrechung',
      'Bitte prüfen',
    ]) {
      expect(text).toContain(part);
    }
  });

  it('is free at once where another job alone exceeds it', () => {
    for (const [p, a, digits] of [
      [person(second('7500.00')), change(), '9111'],
      [person(second('7500.00')), change({ agMonatsentgelt: '7000.00' }), '9111'],
      [person(second('7500.00')), employer(), '9111'],
      [voll(second('7500.00')), change(), '9321'],
      // Only together, or by this job alone: until the end of the year.
      [person(second('6000.00')), change(), '1111'],
      [person(second('1500.00')), change({ agMonatsentgelt: '7000.00' }), '1111'],
    ] as const) {
      const text = kv(p, a);
      expect(text.slice(0, 4)).toBe(digits);
      expect(text.includes('Nr. 6.1')).toBe(digits.startsWith('9'));
    }
  });

  it('is said in the check hint too', () => {
    const id = 'jaegAenderung';
    const hint = form.definition.checkHints?.find((h) => h.id === id);
    expect(hints(person(), change({ agMonatsentgelt: '7000.00', agUeberJaeg: true }))).toContain(
      id,
    );
    expect(hint?.message).toContain('als Werkstudent(in) krankenversicherungsfrei');
  });
});
