// Scenarios of the social-insurance assessment (Tobias 2026-10-30: "automatisierte Tests, z. B. Azubis
// mit unter 600 € Gehalt"): answers of person and employer → Personengruppe proposal, check hints and
// exclusions. One table row per case; add a case by adding a row. Fictitious data.
import { join } from 'node:path';
import { derive } from '../../src/logic/derivations';
import { visibleFields } from '../../src/logic/form';
import { activeExclusions, checkHints } from '../../src/logic/hints';
import type { Questionnaire } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const { definition } = form;

type Answers = Record<string, unknown>;

function filled(role: string, values: Answers, base: Questionnaire): Questionnaire {
  let q = ok(startPart(base, form, role));
  for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, form, role, id, raw));
  return q;
}

function assess(employer: Answers, person: Answers = {}) {
  const q = filled(
    'arbeitgeber',
    { agBeschaeftigungsbeginn: '02.11.2026', ...employer },
    filled(
      'person',
      { weitereBeschaeftigung: false, ...person },
      createQuestionnaire(QUESTIONNAIRE_ID, form),
    ),
  );
  return {
    gruppe: derive(q, definition).find((d) => d.id === 'personengruppe'),
    beitraege: derive(q, definition).find((d) => d.id === 'beitragsgruppen'),
    hints: checkHints(q, definition).map((h) => h.id),
    exclusions: activeExclusions(q, definition).map((h) => h.id),
  };
}

const shown = (role: string, data: Answers) =>
  visibleFields(definition, role, data as never).map((f) => f.id);

const azubi = (betrag: string, art = 'ausbildung'): Answers => ({
  agEntgeltArt: 'ausbildungsverguetung',
  agAusbildungsverguetung: [
    { rowId: 'r1', avJahr: '1', avBetrag: betrag, avGueltigAb: '01.09.2026' },
  ],
  agBeschaeftigungsart: art,
  ...(art === 'ausbildung' ? { agAusserbetrieblich: false } : {}),
});
const monatlich = (betrag: string, art: string): Answers => ({
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: betrag,
  agBeschaeftigungsart: art,
});
const weihnachtsgeld = (betrag: string, anspruch: boolean): Answers => ({
  agEinmalzahlungen: [
    { rowId: 'r1', ezArt: 'weihnachtsgeld', ezBetrag: betrag, ezMonat: '11', ezAnspruch: anspruch },
  ],
});
const PRIVAT = { krankenversicherung: 'privat', versicherungsunternehmen: 'Muster-PKV' };

describe('Personengruppe per scenario', () => {
  it.each<[string, Answers, Answers, string, boolean]>([
    ['Azubi with 550 € — never a Minijob', azubi('550,00'), {}, '102', false],
    ['Azubi with exactly 603 €', azubi('603,00'), {}, '102', false],
    ['Azubi with 300 € (Geringverdiener)', azubi('300,00'), {}, '121', false],
    ['Azubi with exactly 325 €', azubi('325,00'), {}, '121', false],
    ['dual student with 550 €', azubi('550,00', 'dualesStudium'), {}, '102', false],
    ['Minijob with 520 €', monatlich('520,00', 'minijob'), {}, '109', false],
    ['Minijob with exactly 603 €', monatlich('603,00', 'minijob'), {}, '109', false],
    [
      'Minijob 600 € + Weihnachtsgeld 300 € with entitlement (7.500 € > 7.236 €)',
      { ...monatlich('600,00', 'minijob'), ...weihnachtsgeld('300,00', true) },
      {},
      '101',
      true,
    ],
    [
      'Minijob 600 € + voluntary Weihnachtsgeld 300 € (does not count)',
      { ...monatlich('600,00', 'minijob'), ...weihnachtsgeld('300,00', false) },
      {},
      '109',
      false,
    ],
    [
      'Minijob paid by the hour, 500 € expected',
      {
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '14,50',
        agErwartetMonat: '500,00',
        agBeschaeftigungsart: 'minijob',
      },
      {},
      '109',
      false,
    ],
    ['main employment with 2.500 €', monatlich('2.500,00', 'svpflichtig'), {}, '101', false],
    [
      'old-age pension of a Versorgungswerk',
      monatlich('1.200,00', 'svpflichtig'),
      { bezugRente: true, rentenart: 'versorgungswerkAlter', rvVerzicht: 'nein' },
      '119',
      false,
    ],
    [
      'never insured until the Regelaltersgrenze: free, but not Personengruppe 119',
      monatlich('1.200,00', 'svpflichtig'),
      { geburtsdatum: '1958-01-01', rvNieVersichert: 'nieVersichert', rvVerzicht: 'nein' },
      '101',
      false,
    ],
  ])('%s', (_name, employer, person, value, check) => {
    expect(assess(employer, person).gruppe).toMatchObject({ status: 'proposed', value, check });
  });
});

// Audit 2026-12-24: the time of a short-term job named among the current ones was left out.
describe('a second short-term job next to a current one', () => {
  const aushilfe = {
    ...monatlich('1.500,00', 'kurzfristig'),
    agBeschaeftigungsbeginn: '15.03.2026',
    agKurzfristigBis: '30.04.2026',
    agKurzfristigArbeitstage: '45',
    agRahmenvereinbarung: false,
  };
  const current = (bis: string, earlier: Answers = { vorbeschJahr: false }) => ({
    artLautVereinbarung: 'aushilfe',
    weitereBeschaeftigung: true,
    weitereJobs: [
      {
        rowId: 'r1',
        jobArbeitgeber: 'Muster GmbH',
        jobArt: 'kurzfristig',
        jobSeit: '01.01.2026',
        jobBefristetBis: bis,
        jobEntgeltMonat: '800,00',
      },
    ],
    ...earlier,
  });

  it('asks for a check when both together last more than 90 days', () => {
    const { gruppe } = assess(aushilfe, current('31.03.2026'));
    expect(gruppe).toMatchObject({ status: 'proposed', value: '110', check: true });
    expect(JSON.stringify(gruppe)).toContain('137 Kalendertage');
  });

  it('stays 110 without a check within 90 days', () => {
    expect(assess(aushilfe, current('31.01.2026')).gruppe).toMatchObject({
      value: '110',
      check: false,
    });
  });

  it('counts a job entered in both tables once, with its working days', () => {
    const earlier = (tage: string) => ({
      vorbeschJahr: true,
      vorbeschaeftigungen: [
        {
          rowId: 'r1',
          vbArbeitgeber: 'Muster GmbH',
          vbVon: '01.01.2026',
          vbBis: '31.03.2026',
          vbArt: 'kurzfristig',
          vbArbeitstage: tage,
          vbEntgeltMonat: '500,00',
        },
      ],
    });
    expect(assess(aushilfe, current('31.03.2026', earlier('20'))).gruppe).toMatchObject({
      value: '110',
      check: false,
    });
    expect(assess(aushilfe, current('31.03.2026', earlier('60'))).gruppe).toMatchObject({
      value: '101',
    });
  });
});

// Audit 2026-12-24: working days of the next year were counted in the start year (GfR 2026 B 2.3.2).
describe('a short-term job across the turn of the year after an earlier one', () => {
  const winter = (tage: string) => ({
    ...monatlich('2.500,00', 'kurzfristig'),
    agBeschaeftigungsbeginn: '01.12.2026',
    agKurzfristigBis: '28.02.2027',
    agKurzfristigArbeitstage: tage,
    agRahmenvereinbarung: false,
  });
  const summer = (art: string, tage: string) => ({
    status: 'haushalt',
    krankenversicherung: 'gesetzlich',
    artLautVereinbarung: 'aushilfe',
    vorbeschJahr: true,
    vorbeschaeftigungen: [
      {
        rowId: 'r1',
        vbArbeitgeber: 'Muster GmbH',
        vbVon: '01.06.2026',
        vbBis: '15.08.2026',
        vbArt: art,
        vbArbeitstage: tage,
        vbEntgeltMonat: '2.000,00',
      },
    ],
  });

  it.each<[string, string, string, string, string, boolean]>([
    ['kurzfristig', '50', '25', '110', '0000', false],
    ['mehr', '50', '25', '110', '0000', false],
    ['kurzfristig', '50', '45', '110', '0000', true],
    ['mehr', '50', '45', '110', '0000', true],
    ['kurzfristig', '61', '71', '101', '1111', false],
  ])('%s, %s working days after %s', (art, tage, vorher, gruppe, beitraege, open) => {
    const result = assess(winter(tage), summer(art, vorher));
    expect(result.gruppe).toMatchObject({ value: gruppe, check: open || gruppe === '101' });
    expect(result.beitraege).toMatchObject({ value: beitraege, check: open });
  });
});

describe('check hints per scenario', () => {
  it.each<[string, Answers, Answers, string[], string[]]>([
    [
      'Azubi with 550 € gets no Minijob hint',
      azubi('550,00'),
      { artLautVereinbarung: 'ausbildung' },
      [],
      ['minijobUeberGrenze', 'svpflichtigUnterGrenze', 'minijobAusbildung', 'artWeichtAb'],
    ],
    [
      'Azubi entered as Minijob by the employer',
      { ...monatlich('550,00', 'minijob') },
      { artLautVereinbarung: 'ausbildung' },
      ['minijobAusbildung', 'artWeichtAb'],
      [],
    ],
    [
      'Minijob above the limit in the yearly view',
      { ...monatlich('600,00', 'minijob'), ...weihnachtsgeld('300,00', true) },
      {},
      ['minijobUeberGrenze'],
      ['svpflichtigUnterGrenze'],
    ],
    [
      'hourly Minijob expected above the limit',
      {
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '15,00',
        agErwartetMonat: '700,00',
        agBeschaeftigungsart: 'minijob',
      },
      {},
      ['minijobUeberGrenze'],
      [],
    ],
    [
      'employment subject to insurance with Minijob pay',
      monatlich('500,00', 'svpflichtig'),
      {},
      ['svpflichtigUnterGrenze'],
      ['minijobUeberGrenze'],
    ],
    [
      'private insurance on 31.12.2002: the lower JAEG applies (72.000 € > 69.750 €)',
      monatlich('6.000,00', 'svpflichtig'),
      { ...PRIVAT, pkvBestand2002: 'ja' },
      ['jaeg'],
      [],
    ],
    [
      'same pay without that status stays below the JAEG (72.000 € < 77.400 €)',
      monatlich('6.000,00', 'svpflichtig'),
      { ...PRIVAT, pkvBestand2002: 'nein' },
      [],
      ['jaeg'],
    ],
    [
      'an entitled one-off payment lifts the yearly pay above the JAEG (78.000 €)',
      { ...monatlich('6.000,00', 'svpflichtig'), ...weihnachtsgeld('6.000,00', true) },
      { ...PRIVAT, pkvBestand2002: 'nein' },
      ['jaeg'],
      [],
    ],
    [
      'an exemption from KV without the notice at hand',
      monatlich('3.000,00', 'svpflichtig'),
      { ...PRIVAT, kvBefreiung: 'ja', kvBefreiungGrund: 'teilzeit' },
      ['kvBefreiungsbescheid'],
      [],
    ],
    [
      'an exemption from KV with the notice at hand',
      { ...monatlich('3.000,00', 'svpflichtig'), agUnterlagen: ['kvBefreiungsbescheid'] },
      { ...PRIVAT, kvBefreiung: 'ja', kvBefreiungGrund: 'teilzeit' },
      [],
      ['kvBefreiungsbescheid'],
    ],
    [
      'Vorruhestandsgeld without pay',
      {
        agEntgeltArt: 'keines',
        agBeschaeftigungsart: 'vorruhestand',
        agVorruhestandBis: '31.12.2028',
        agVorruhestandBetrag: '1.500,00',
      },
      {},
      [],
      ['entgeltOhneVorruhestand'],
    ],
    [
      'Vorruhestandsgeld with a monthly salary',
      { ...monatlich('1.500,00', 'vorruhestand') },
      {},
      ['entgeltOhneVorruhestand'],
      [],
    ],
  ])('%s', (_name, employer, person, present, absent) => {
    const { hints } = assess(employer, person);
    expect(hints).toEqual(expect.arrayContaining(present));
    for (const id of absent) expect(hints).not.toContain(id);
  });
});

describe('special cases are excluded (Tobias: not covered → pre-question)', () => {
  it.each<[string, Answers, string]>([
    ['member of the board of a stock corporation', { agSonderstatus: 'vorstandAg' }, 'vorstandAg'],
    ['clergy or member of a religious order', { agSonderstatus: 'geistlich' }, 'geistlich'],
    ['civil-service style protection', { agSonderstatus: 'beamtenrechtlich' }, 'beamtenrechtlich'],
    ['miners’ insurance (Knappschaft)', { agBetriebsart: 'knappschaft' }, 'knappschaft'],
  ])('%s', (_name, employer, exclusion) => {
    expect(assess({ ...monatlich('2.500,00', 'svpflichtig'), ...employer }).exclusions).toEqual([
      exclusion,
    ]);
    expect(assess({ ...monatlich('2.500,00', 'svpflichtig'), ...employer }).gruppe?.status).toBe(
      'excluded',
    );
  });

  it('excludes nothing for an ordinary employee', () => {
    expect(assess(monatlich('2.500,00', 'svpflichtig')).exclusions).toEqual([]);
  });
});

describe('questions that close the gaps of the SV assessment (2026-10-30)', () => {
  it('asks pensioners about Beihilfe as well (§ 6 Abs. 1 Nr. 6 SGB V)', () => {
    expect(shown('person', { status: 'ruhestand', bezugPension: true })).toContain('beamtBeihilfe');
    expect(shown('person', { status: 'beamter' })).toContain('beamtBeihilfe');
    expect(shown('person', { status: 'arbeitnehmer' })).not.toContain('beamtBeihilfe');
  });

  it('asks about a KV exemption and the lower JAEG only outside the statutory insurance', () => {
    const privat = shown('person', { krankenversicherung: 'privat' });
    expect(privat).toEqual(expect.arrayContaining(['kvBefreiung', 'pkvBestand2002']));
    expect(shown('person', { krankenversicherung: 'anderweitig' })).toContain('kvBefreiung');
    expect(shown('person', { krankenversicherung: 'anderweitig' })).not.toContain('pkvBestand2002');
    const gesetzlich = shown('person', { krankenversicherung: 'gesetzlich' });
    expect(gesetzlich).not.toContain('kvBefreiung');
    expect(shown('person', { krankenversicherung: 'privat', kvBefreiung: 'ja' })).toEqual(
      expect.arrayContaining(['kvBefreiungGrund', 'kvBefreiungAb']),
    );
  });

  it('asks "never insured" only after the Regelaltersgrenze without old-age pension or Versorgung', () => {
    expect(shown('person', { geburtsdatum: '1958-01-01' })).toContain('rvNieVersichert');
    expect(
      shown('person', {
        status: 'ruhestand',
        bezugRente: true,
        geburtsdatum: '1958-01-01',
        rentenart: 'altersvoll',
      }),
    ).not.toContain('rvNieVersichert');
    expect(shown('person', { status: 'arbeitnehmer' })).not.toContain('rvNieVersichert');
  });

  it('offers the waiver to everyone free under § 5 Abs. 4 SGB VI', () => {
    for (const data of [
      { geburtsdatum: '1958-01-01', rvNieVersichert: 'nieVersichert' },
      { geburtsdatum: '1958-01-01', rvNieVersichert: 'erstattung' },
      { bezugRente: true, rentenart: 'versorgungswerkAlter' },
      {
        status: 'ruhestand',
        bezugRente: true,
        geburtsdatum: '1958-01-01',
        rentenart: 'altersvoll',
      },
    ]) {
      expect(shown('person', data)).toContain('rvVerzicht');
    }
    expect(shown('person', { geburtsdatum: '1958-01-01', rvNieVersichert: 'nein' })).not.toContain(
      'rvVerzicht',
    );
    expect(shown('person', { bezugRente: true, rentenart: 'versorgungswerkAndere' })).not.toContain(
      'rvVerzicht',
    );
  });

  it('asks the seasonal-worker flag only for fixed-term jobs that are not Minijob or short-term', () => {
    const base = { agBefristet: true };
    expect(shown('arbeitgeber', { ...base, agBeschaeftigungsart: 'svpflichtig' })).toContain(
      'agSaisonarbeit',
    );
    for (const art of ['minijob', 'kurzfristig']) {
      expect(shown('arbeitgeber', { ...base, agBeschaeftigungsart: art })).not.toContain(
        'agSaisonarbeit',
      );
    }
    expect(
      shown('arbeitgeber', { agBefristet: false, agBeschaeftigungsart: 'svpflichtig' }),
    ).not.toContain('agSaisonarbeit');
  });

  it('requires the employer’s tax number for a Minijob only (DEÜV Tz. 1.3.7)', () => {
    const field = definition.sections
      .flatMap((s) => s.fields)
      .find((f) => f.id === 'agSteuernummer');
    expect(field?.required).toBe(false);
    expect(field?.requiredIf).toEqual({ field: 'agBeschaeftigungsart', equals: 'minijob' });
  });
});

describe('pay first (Tobias 2026-10-30)', () => {
  it('asks the employer for the pay before the kind of employment', () => {
    const order = definition.sections.flatMap((s) => s.fields).map((f) => f.id);
    for (const id of ['agEntgeltArt', 'agMonatsentgelt', 'agErwartetMonat', 'agEinmalzahlungen']) {
      expect(order.indexOf(id)).toBeLessThan(order.indexOf('agBeschaeftigungsart'));
    }
    expect(order.indexOf('agSonderstatus')).toBeLessThan(order.indexOf('agEntgeltArt'));
  });

  it('asks the pay without knowing the kind of employment', () => {
    expect(shown('arbeitgeber', {})).toContain('agEntgeltArt');
    expect(shown('arbeitgeber', { agEntgeltArt: 'stundenlohn' })).toEqual(
      expect.arrayContaining(['agStundenlohn', 'agErwartetMonat']),
    );
  });
});

describe('details of a severe disability (Tobias 2026-10-30)', () => {
  const DETAILS = ['agGdb', 'agSbGueltigAb', 'agSbGueltigBis', 'agSbBehoerde', 'agSbAktenzeichen'];

  it('asks valid from, authority and file number only with a disability or equal status', () => {
    for (const status of ['schwerbehindert', 'gleichgestellt']) {
      expect(shown('arbeitgeber', { agSchwerbehinderung: status })).toEqual(
        expect.arrayContaining(DETAILS),
      );
    }
    for (const id of DETAILS) {
      expect(shown('arbeitgeber', { agSchwerbehinderung: 'nein' })).not.toContain(id);
    }
  });
});
