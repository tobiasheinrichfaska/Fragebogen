// The Personalfragebogen 1.4.0 where two readings of a job lie close together (audit 2026-12-25): a
// fixed term of at most three months chosen as insured or as Minijob, a job that goes on at the same
// employer, several main jobs around the JAEG, pensions before or from outside the German rules, and
// the hints and exclusions that name them. Fictitious persons.
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { describeRule } from '../../src/logic/derivations';
import { checkHints } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  allowance,
  employer,
  exclusions,
  form,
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

const until = (agBefristetBis: string): Answers => ({ agBefristet: true, agBefristetBis });
const pupil = person({
  geburtsdatum: '2009-01-10',
  status: 'schueler',
  schulart: 'allgemein',
  artLautVereinbarung: 'unbekannt',
});
/** Other current jobs: kind, monthly pay, start. */
const others = (...jobs: (readonly [string, string, string?])[]): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: jobs.map(([jobArt, jobEntgeltMonat, jobSeit = '2024-01-01'], i) => ({
    rowId: `r${i + 1}`,
    jobArt,
    jobEntgeltMonat,
    jobSeit,
  })),
});
const earlier = (...jobs: (readonly [string, string, string])[]): Answers => ({
  artLautVereinbarung: 'aushilfe',
  vorbeschJahr: true,
  vorbeschaeftigungen: jobs.map(([vbArt, vbVon, vbBis], i) => ({
    rowId: `r${i + 1}`,
    vbArt,
    vbVon,
    vbBis,
    vbEntgeltMonat: '900.00',
  })),
});
const says = (p: Answers, a: Answers, id: 'pgr' | 'bgr' | 'uebergang' = 'pgr') => {
  const result = assess(p, a, form)[id];
  return [result?.reason, ...(result?.detail ?? [])].join(' ');
};
const hintText = (p: Answers, a: Answers, id: string) =>
  checkHints(withBoth(p, a, form), form.definition).find((hint) => hint.id === id)?.message ?? '';

describe('a fixed term of at most three months chosen as insured or as Minijob (GfR 2026 B 2.3)', () => {
  const summer = { agBeschaeftigungsbeginn: '2026-07-15', agMonatsentgelt: '1200.00' };

  it.each<[string, Answers, Answers, string]>([
    [
      'a pupil in the holidays',
      pupil,
      employer({ ...summer, ...until('2026-08-31') }),
      '101 (p) · 3101 (p)',
    ],
    [
      'the same as a Minijob',
      pupil,
      minijob({ ...summer, ...until('2026-08-31') }),
      '101 (p) · 3101 (p)',
    ],
    [
      'next to a main job (example 39)',
      person(others(['svpflichtig', '2300.00'])),
      employer({ agMonatsentgelt: '1000.00', ...until('2026-04-30') }),
      '101 (p) · 1111 (p)',
    ],
    [
      'the household',
      person({ status: 'haushalt' }),
      employer({ agMonatsentgelt: '1200.00', ...until('2026-05-31') }),
      '101 (p) · 1111 (p)',
    ],
    [
      'a student',
      student(),
      employer({ agMonatsentgelt: '1200.00', ...until('2026-04-30') }),
      '106 (p) · 0100 (p)',
    ],
  ])('%s: the proposal names 110 · 0000', (_name, p, a, wanted) => {
    expect(proposals(p, a)).toBe(wanted);
    expect(says(p, a)).toContain('Personengruppe 110');
    expect(says(p, a)).toContain('früheren Beschäftigungen im Kalenderjahr');
    expect(says(p, a, 'bgr')).toContain('0000');
  });

  it.each<[string, Answers, Answers, string]>([
    ['a longer term', person(), employer(until('2026-06-01')), '101 · 1111'],
    [
      'someone registered as unemployed',
      person({ status: 'arbeitslos', arbeitsuchendSeit: '2026-01-01' }),
      employer(until('2026-05-31')),
      '101 · 1111',
    ],
    [
      'pay of a Minijob',
      person(),
      minijob({ agMonatsentgelt: '500.00', ...until('2026-04-30') }),
      '109 · 6100',
    ],
  ])('not for %s', (_name, p, a, wanted) => {
    expect(proposals(p, a)).toBe(wanted);
    expect(says(p, a)).not.toContain('Personengruppe 110');
  });

  it('nothing else says that the pay alone decides', () => {
    const a = minijob({ ...summer, ...until('2026-08-31') });
    expect(hintText(pupil, a, 'minijobUeberGrenze')).toContain('höchstens drei Monate');
    expect(says(student(), employer({ agMonatsentgelt: '1200.00' }))).not.toContain(
      'weder kurzfristig',
    );
    const help = form.definition.sections
      .flatMap((section) => section.fields)
      .find((field) => field.id === 'agBeschaeftigungsart')?.help;
    expect(help).toContain('höchstens drei Monate');
  });
});

describe('a short-term job right after another one at the same employer (GfR 2026 B 2.4)', () => {
  const again = (more: Answers = {}) =>
    shortTerm({
      agKurzfristigBis: '2026-04-30',
      agKurzfristigArbeitstage: '40',
      agBefristetBis: '2026-04-30',
      agFrueherBeschaeftigt: true,
      agErsteintritt: '2026-01-01',
      ...more,
    });

  it.each<[string, Answers, Answers]>([
    ['a Minijob here', person(earlier(['minijob', '2026-01-01', '2026-02-28'])), again()],
    ['a main job here', person(earlier(['mehr', '2026-02-01', '2026-02-28'])), again()],
    [
      'a job here that ended last year',
      person({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false }),
      again({
        agBeschaeftigungsbeginn: '2026-01-02',
        agErsteintritt: '2020-05-01',
        agKurzfristigBis: '2026-02-28',
        agBefristetBis: '2026-02-28',
      }),
    ],
  ])('after %s it is to be checked', (_name, p, a) => {
    expect(proposals(p, a)).toBe('110 (p) · 0000 (p)');
    expect(says(p, a)).toContain('B 2.4');
  });

  it('the same for a Werkstudent of two months', () => {
    const p = student({
      ...earlier(['minijob', '2026-01-01', '2026-02-28']),
      artLautVereinbarung: 'werkstudent',
    });
    const a = werkstudent({
      ...until('2026-04-30'),
      agFrueherBeschaeftigt: true,
      agErsteintritt: '2026-01-01',
    });
    expect(proposals(p, a)).toBe('110 (p) · 0000 (p)');
  });

  /** Not berufsmäßig by the status: only the time with this employer is in question. */
  const neben = (answers: Answers): Answers => ({ ...answers, status: 'haushalt' });
  it.each<[string, Answers, Answers]>([
    [
      'two months in between',
      person(
        neben(
          earlier(['minijob', '2025-06-01', '2025-12-31'], ['minijob', '2026-01-01', '2026-01-31']),
        ),
      ),
      again({
        agBeschaeftigungsbeginn: '2026-04-01',
        agKurzfristigBis: '2026-05-31',
        agBefristetBis: '2026-05-31',
      }),
    ],
    [
      'an earlier short-term job here',
      person(neben(earlier(['kurzfristig', '2026-01-01', '2026-01-20']))),
      again(),
    ],
    [
      'a job here years ago and none this year',
      person(neben({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false })),
      again({ agErsteintritt: '2020-05-01' }),
    ],
    [
      'an earlier job elsewhere',
      person(neben(earlier(['minijob', '2026-01-01', '2026-02-28']))),
      again({ agFrueherBeschaeftigt: false }),
    ],
  ])('not after %s', (_name, p, a) => {
    expect(says(p, a)).not.toContain('B 2.4)');
    expect(proposals(p, a)).toMatch(/^110 · 0000$/);
  });
});

describe('times registered as looking for work (GfR 2026 B 2.3.3.3)', () => {
  const sought = person(earlier(['arbeitsuchend', '2026-01-01', '2026-05-31']));
  const helper = shortTerm({
    agBeschaeftigungsbeginn: '2026-06-01',
    agKurzfristigArbeitstage: '40',
  });

  it('count for the Berufsmäßigkeit above the limit, not for the time limit', () => {
    expect(proposals(sought, helper)).toMatch(/^101 \(p\)/);
    expect(says(sought, helper)).toContain('arbeit- oder ausbildungsuchend');
    expect(proposals(sought, { ...helper, agMonatsentgelt: '500.00' })).toBe('110 · 0000');
  });
});

describe('limits counted from the start (GfR 2026 B 2.3.1; § 44 SGB V)', () => {
  it('a different start of the contract is told with them', () => {
    const a = shortTerm({ agVertragsbeginnAbweichend: true, agVertragsbeginn: '2026-02-27' });
    const text = hintText(person(), a, 'vertragsbeginnWeichtAb');
    for (const limit of ['drei Monate', '90 Kalendertage', 'zehn Wochen']) {
      expect(text).toContain(limit);
    }
  });
});

describe('an exemption from the health insurance as a student (§ 8 Abs. 1 Nr. 5 SGB V)', () => {
  const exempt = (kvBefreiungGrund: string, more: Answers = {}) =>
    person({
      krankenversicherung: 'privat',
      gkvLetzte5Jahre: 'ja',
      kvBefreiung: 'ja',
      kvBefreiungGrund,
      ...more,
    });

  it('does not free from the insurance of a job', () => {
    const a = employer({ agMonatsentgelt: '3500.00' });
    expect(proposals(exempt('studium'), a)).toBe('101 · 1111 (p)');
    expect(says(exempt('studium'), a, 'bgr')).toContain('§ 8 Abs. 1 Nr. 5 SGB V');
    expect(hintText(exempt('studium'), a, 'kvBefreiungsbescheid')).toContain('Studium');
    expect(proposals(exempt('rente'), a)).toBe('101 · 0110 (p)');
    expect(proposals(exempt('teilzeit'), a)).toBe('101 · 0110 (p)');
  });
});

describe('several main jobs around the Jahresarbeitsentgeltgrenze', () => {
  const second = minijob({ agMonatsentgelt: '300.00' });
  const both = (...pays: string[]) =>
    person(
      others(...pays.map((pay) => ['svpflichtig', pay] as const), [
        'minijob',
        '300.00',
        '2025-01-01',
      ] as const),
    );

  it('only one above it alone frees the further Minijob in the KV', () => {
    expect(proposals(both('4000.00', '4000.00'), second)).toBe('101 (p) · 1101 (p)');
    expect(says(both('4000.00', '4000.00'), second, 'bgr')).toContain('Kalenderjahr');
    expect(proposals(both('8000.00'), second)).toBe('101 (p) · 0100 (p)');
  });

  it('an employer who calls a statutorily insured person not voluntarily insured is asked', () => {
    const a = employer({
      agMonatsentgelt: '7000.00',
      agUeberJaeg: true,
      agFirmenzahler: 'nichtFreiwillig',
    });
    expect(proposals(person(), a)).toBe('101 · 9111 (p)');
    expect(says(person(), a, 'bgr')).not.toContain('fehlt beim Arbeitgeber');
    expect(says(person(), a, 'bgr')).toContain('nicht freiwillig');
  });

  it('KV 9 is not known for the Personengruppe 105 (DEÜV Anlage 16)', () => {
    const a = praktikum({
      agPraktikumArt: 'pflichtVorNach',
      agMonatsentgelt: '6500.00',
      agUeberJaeg: true,
      agFirmenzahler: 'firmenzahler',
    });
    expect(proposals(person(), a)).toBe('105 · 9111 (p)');
    expect(says(person(), a, 'bgr')).toContain('Anlage 16');
  });
});

describe('old-age pensions the German rule does not settle', () => {
  const pensioner = (more: Answers) =>
    person({ geburtsdatum: '1956-03-01', status: 'ruhestand', bezugRente: true, ...more });
  const foreign = pensioner({ rentenart: 'ausland', auslandsrenteArt: 'altersvoll' });

  it('a full one from the EU, the EEA or Switzerland may free from the RV', () => {
    for (const a of [employer(), minijob()]) {
      const p = { ...foreign, rvNieVersichert: 'nein' };
      expect(assess(p, a, form).bgr?.check).toBe(true);
      expect(says(p, a, 'bgr')).toContain('883/2004');
    }
    expect(proposals({ ...foreign, rvNieVersichert: 'nein' }, employer())).toBe(
      '101 (p) · 3121 (p)',
    );
    expect(proposals({ ...foreign, rvNieVersichert: 'nein' }, minijob())).toBe('109 · 6100 (p)');
  });

  it('not before the Regelaltersgrenze', () => {
    const p = { ...foreign, geburtsdatum: '1965-03-01', ragErreicht: 'nein' };
    expect(says(p, employer(), 'bgr')).not.toContain('883/2004');
  });

  it('one of a Versorgungswerk before the Regelaltersgrenze depends on its own age limit', () => {
    const early = (versorgungswerk: string) =>
      pensioner({
        geburtsdatum: '1964-03-01',
        rentenart: 'versorgungswerkAlter',
        versorgungswerk,
        rvVerzicht: 'nein',
      });
    for (const membership of ['nein', 'offen', 'beantragt']) {
      expect(proposals(early(membership), employer())).toBe('119 (p) · 3311 (p)');
      expect(proposals(early(membership), minijob())).toBe('109 · 6500 (p)');
      expect(says(early(membership), employer(), 'bgr')).toContain('Altersgrenze des Versorgungs');
    }
    const late = { ...early('nein'), geburtsdatum: '1956-03-01' };
    expect(proposals(late, employer())).toBe('119 · 3321');
    expect(proposals(late, minijob())).toBe('109 · 6500');
  });
});

describe('prescribed internships of dual or doctoral students', () => {
  it('without pay are to be reported at most as 190 · 0000', () => {
    for (const studienArt of ['dual', 'promotion']) {
      const a = praktikum({ agPraktikumArt: 'pflichtStudium', agMonatsentgelt: '0.00' });
      expect(proposals(student({ studienArt }), a)).toBe('190 (p) · 0000 (p)');
      expect(shownValue(assess(student({ studienArt }), a, form).uebergang)).toBe('0');
    }
  });
});

describe('a second Minijob next to a training elsewhere (§ 27 Abs. 2 SGB III)', () => {
  it('stays free of the AV, the training being the main job', () => {
    const p = person({ status: 'ausbildungAnderswo', ...others(['minijob', '400.00']) });
    expect(assess(p, minijob(), form).bgr?.value?.[2]).toBe('0');
    expect(says(p, minijob(), 'bgr')).toContain('Hauptbeschäftigung');
    expect(assess(p, minijob(), form).bgr?.check).toBe(true);
  });
});

describe('Übergangsbereich next to other jobs', () => {
  const uebergang = (p: Answers) =>
    shownValue(assess(p, employer({ agMonatsentgelt: '1500.00' }), form).uebergang);

  it('is to be checked only where the pay of another job counts', () => {
    expect(uebergang(person(others(['minijob', '400.00'])))).toBe('1');
    expect(uebergang(person(others(['beamter', '3000.00'])))).toBe('1');
    expect(uebergang(person(others(['svpflichtig', '300.00'])))).toBe('1 (p)');
    expect(
      uebergang(person(others(['minijob', '200.00'], ['minijob', '250.00', '2025-01-01']))),
    ).toBe('1 (p)');
  });
});

describe('students who are self-employed as well: only where the rule decides', () => {
  const asked = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => id.startsWith('studierendeSelbstaendig'));
  const bonus = {
    agEinmalzahlungen: [
      { rowId: 'r1', ezArt: 'bonus', ezBetrag: '600.00', ezMonat: '12', ezAnspruch: true },
    ],
  };

  it('follows the Minijob limit of the year with the one-off payments', () => {
    expect(asked(student(), werkstudent({ agMonatsentgelt: '600.00', ...bonus }))).toEqual([
      'studierendeSelbstaendig',
    ]);
    expect(asked(student(), employer({ agMonatsentgelt: '600.00', ...bonus }))).toEqual([
      'studierendeSelbstaendigArbeitszeit',
    ]);
    const next = { agBeschaeftigungsbeginn: '2027-03-01', agMonatsentgelt: '620.00' };
    expect(asked(student(), werkstudent(next))).toEqual([]);
    expect(asked(student(), employer(next))).toEqual([]);
  });

  it('not for a short-term job', () => {
    expect(asked(student(), werkstudent(until('2026-04-30')))).toEqual([]);
    const helper = { agKurzfristigBis: '2026-04-30', agKurzfristigArbeitstage: '40' };
    expect(asked(student(), shortTerm({ ...helper, ...until('2026-04-30') }))).toEqual([]);
  });
});

describe('special cases only where they are one', () => {
  const haushalt = { agPrivathaushalt: true };

  it('the household scheme is for Minijobs and short-term jobs', () => {
    const p = person({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false });
    expect(exclusions(person(), minijob({ ...haushalt, agMonatsentgelt: '1200.00' }))).toEqual([]);
    const long = { agKurzfristigBis: '2026-10-31', agKurzfristigArbeitstage: '150', ...haushalt };
    expect(exclusions(p, shortTerm({ ...long, agBefristetBis: '2026-10-31' }))).toEqual([]);
    expect(exclusions(person(), minijob(haushalt))).toHaveLength(1);
    expect(exclusions({}, minijob(haushalt))).toHaveLength(1);
    for (const more of [
      {
        agKurzfristigBis: '2026-04-30',
        agKurzfristigArbeitstage: '40',
        agBefristetBis: '2026-04-30',
      },
      { ...long, agBefristetBis: '2026-10-31', agMonatsentgelt: '400.00' },
      {
        agKurzfristigBis: '2026-04-30',
        agKurzfristigArbeitstage: '40',
        agBefristetBis: '2026-04-30',
        agMonatsentgelt: '400.00',
      },
    ]) {
      expect(exclusions(p, shortTerm({ ...haushalt, ...more }))).toHaveLength(1);
    }
  });

  it('a Minijob of less than a week is not unständig', () => {
    const a = employer({ agMonatsentgelt: '400.00', ...until('2026-03-04') });
    expect(exclusions(person(), a)).toEqual([]);
    expect(proposals(person(), a)).toBe('109 (p) · 6100');
    expect(exclusions(person(), { ...a, agMonatsentgelt: '1400.00' })).toEqual([
      'unstaendigVersicherungspflichtig',
    ]);
  });
});

describe('a flat-rate wage tax for a Werkstudent or an internship nobody prescribes', () => {
  const taxed = (agBesteuerung: string, more: Answers = {}) => ({
    agMonatsentgelt: '500.00',
    agBesteuerung,
    ...more,
  });
  const told = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => id.startsWith('pauschalsteuer'));
  const intern = student({ artLautVereinbarung: 'praktikum' });
  const short = { agPraktikumBis: '2026-04-30' };

  it('that does not fit the kind of job is named', () => {
    expect(told(student(), werkstudent(taxed('pauschal25')))).toHaveLength(1);
    expect(told(intern, praktikum(taxed('pauschal25')))).toHaveLength(1);
    expect(
      told(student(), werkstudent(taxed('pauschal2', { agMonatsentgelt: '620.00' }))),
    ).toHaveLength(1);
    expect(told(student(), werkstudent(taxed('pauschal2', until('2026-04-30'))))).toHaveLength(1);
    expect(told(intern, praktikum(taxed('pauschal20', short)))).toHaveLength(1);
  });

  it('that fits is not', () => {
    expect(told(student(), werkstudent(taxed('pauschal2')))).toEqual([]);
    // 20 % only without the employer's pension contribution: exempt students (GfR 2026 C 3.3.2).
    const exempt = { ...intern, rvBefreiungWunsch: 'ja' };
    expect(told(exempt, praktikum(taxed('pauschal20')))).toEqual([]);
    expect(told(intern, praktikum(taxed('pauschal20')))).toHaveLength(1);
  });

  // § 40a Abs. 1 S. 2 EStG: at most 18 consecutive working days; two months were let pass (audit
  // 2026-12-25).
  it('of 25 % is named from more than four weeks on', () => {
    const of = (end: string) => [
      told(intern, praktikum(taxed('pauschal25', { agPraktikumBis: end }))),
      told(student(), werkstudent(taxed('pauschal25', until(end)))),
    ];
    for (const end of ['2026-03-18', '2026-03-28']) expect(of(end), end).toEqual([[], []]);
    for (const end of ['2026-03-29', '2026-04-30', '2026-05-31', '2026-12-31']) {
      expect(of(end), end).toEqual([['pauschalsteuerLaufend'], ['pauschalsteuerLaufend']]);
    }
    const twoMonths = praktikum(taxed('pauschal25', short));
    expect(hintText(intern, twoMonths, 'pauschalsteuerLaufend')).toMatch(
      /nicht auf höchstens vier Wochen begrenzt.*Einsätze von jeweils höchstens 18 Arbeitstagen/,
    );
  });
});

// Audit 2026-12-25: a hint must not ask for something this job has no use for.
describe('several jobs above the Beitragsbemessungsgrenze: only where contributions are due', () => {
  const main = person({
    artLautVereinbarung: 'aushilfe',
    vorbeschJahr: false,
    ...others(['svpflichtig', '4500.00']),
  });
  const two = {
    agKurzfristigBis: '2026-04-30',
    agBefristetBis: '2026-04-30',
    agKurzfristigArbeitstage: '40',
    agMonatsentgelt: '1500.00',
  };
  const told = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => id.startsWith('mehrfachUeberBbg'));
  const hourly = {
    agEntgeltArt: 'stundenlohn',
    agStundenlohn: '20.00',
    agErwartetMonat: '1500.00',
  };

  it('not in a short-term job', () => {
    expect(proposals(main, shortTerm(two))).toBe('110 · 0000');
    expect(told(main, shortTerm(two))).toEqual([]);
    expect(told(main, shortTerm({ ...two, ...hourly }))).toEqual([]);
  });

  it('in one beyond the time limits and in an insured one, fixed or not', () => {
    const long = { agMonatsentgelt: '1500.00', agKurzfristigArbeitstage: '100' };
    expect(proposals(main, shortTerm(long))).toMatch(/^101/);
    for (const a of [
      shortTerm(long),
      employer({ agMonatsentgelt: '1500.00' }),
      employer({ agMonatsentgelt: '1500.00', ...until('2026-04-30') }),
    ]) {
      expect(told(main, a)).toEqual(['mehrfachUeberBbgMonatsentgelt']);
    }
    expect(told(main, employer(hourly))).toEqual(['mehrfachUeberBbgErwartet']);
  });

  it('says which limit counts for a person free in the KV and PV', () => {
    const privat = { ...person(others(['svpflichtig', '1000.00'])), krankenversicherung: 'privat' };
    for (const pay of [{ agMonatsentgelt: '6600.00' }, { ...hourly, agErwartetMonat: '6600.00' }]) {
      const [id = ''] = told(privat, employer(pay));
      expect(hintText(privat, employer(pay), id)).toMatch(
        /privat versichert.*Grenze der Renten- und Arbeitslosenversicherung/,
      );
    }
  });
});

describe('a wished exemption from the RV without the request on paper', () => {
  const wish = (artLautVereinbarung: string): Answers => ({
    artLautVereinbarung,
    rvBefreiungWunsch: 'ja',
  });
  const missing = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => id.startsWith('befreiungsantragFehlt'));
  const p = person(wish('unbekannt'));
  const intern = student({ ...wish('praktikum'), praktikumArt: 'freiwillig' });
  const worker = student(wish('werkstudent'));
  const short = {
    agKurzfristigBis: '2026-04-30',
    agBefristetBis: '2026-04-30',
    agKurzfristigArbeitstage: '40',
    agMonatsentgelt: '500.00',
  };
  const low = { agMonatsentgelt: '500.00' };

  it.each<[string, Answers, Answers, RegExp]>([
    ['short-term', p, shortTerm(short), /^110/],
    ['insured by its pay', p, employer(), /^101/],
    ['Minijob above the limit', p, minijob({ agMonatsentgelt: '900.00' }), /^101/],
    ['Werkstudent above the limit', worker, werkstudent(), /^106/],
    ['Werkstudent of two months', worker, werkstudent({ ...low, ...until('2026-04-30') }), /^110/],
    [
      'internship of two months',
      intern,
      praktikum({ ...low, agPraktikumBis: '2026-04-30' }),
      /^110/,
    ],
    [
      'prescribed internship',
      student(wish('unbekannt')),
      praktikum({ ...low, agPraktikumArt: 'pflichtStudium' }),
      /^190/,
    ],
    ['training', p, training({ ...allowance('500.00') }), /^102/],
  ])('is not missing: %s', (_case, who, job, proposed) => {
    expect(proposals(who, job)).toMatch(proposed);
    expect(missing(who, job)).toEqual([]);
  });

  it.each<[string, Answers, Answers, RegExp]>([
    ['Minijob', p, minijob(), /^109/],
    ['kind still open', p, employer({ ...low, agBeschaeftigungsart: 'pruefen' }), /^prüfen/],
    ['called insured', p, employer(low), /^109/],
    ['called insured, two months', p, employer({ ...low, ...until('2026-04-30') }), /^109/],
    [
      'short-term beyond the time limits',
      p,
      shortTerm({ ...low, agKurzfristigArbeitstage: '100' }),
      /^109/,
    ],
    ['Werkstudent', worker, werkstudent(low), /^109/],
    ['internship', intern, praktikum(low), /^109/],
  ])('is missing: %s', (_case, who, job, proposed) => {
    expect(proposals(who, job)).toMatch(proposed);
    expect(missing(who, job)).toHaveLength(1);
  });
});

describe('a rule without a value of its own', () => {
  const { definition } = form;
  const table = (rules: unknown[]) =>
    checkFormDefinition({
      ...definition,
      derivations: [...(definition.derivations ?? []), { id: 'neu', label: 'Neu', rules }],
    } as never).map((issue) => issue.message);
  const when = { field: 'status', equals: 'schueler' };

  it('asks for a check and says when', () => {
    expect(
      table([
        { reason: 'Zweifel', when, check: true },
        { value: '1', reason: 'sonst' },
      ]),
    ).toEqual([]);
    for (const rule of [
      { reason: 'Zweifel', when },
      { reason: 'Zweifel', check: true },
    ]) {
      expect(table([rule])).toContain('a rule has either value or valueFrom');
    }
    expect(describeRule({ reason: 'Zweifel.', when, check: true } as never, definition)).toMatch(
      /^nur prüfen, .*Zweifel\.$/,
    );
  });
});
