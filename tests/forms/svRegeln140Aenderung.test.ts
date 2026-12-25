// Personalfragebogen 1.4.0: a change of a job that has run on from before (GfR 2026 B 2.4, B 3.2), other
// Minijobs begun on the same day, the Pension wegen Alters next to the pension of a Versorgungswerk,
// several bAV contracts, and hints and helps that said too much or too little (audit 2026-12-25).
// "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { fieldsById } from '../../src/logic/form';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  employer,
  form,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  shortTerm,
  student,
  werkstudent,
} from '../support/svRegeln';

const all = (p: Answers, a: Answers) =>
  `${proposals(p, a)} · ${shownValue(assess(p, a, form).uebergang)}`;
/** Everything the proposals say. */
const text = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr, r.uebergang].flatMap((d) => [d?.reason, ...(d?.detail ?? [])]).join('\n');
};
const others = (...rows: [string, string, Answers?][]): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: rows.map(([jobArt, jobEntgeltMonat, more], i) => ({
    rowId: `r${String(i + 1)}`,
    jobArbeitgeber: `Betrieb ${String(i + 1)}`,
    jobArt,
    jobSeit: '2025-01-01',
    jobEntgeltMonat,
    ...more,
  })),
});
const nichtGenannt: Answers = { vorbeschJahr: false };
const frueher = (vbArt: string, vbVon: string, vbBis: string, more: Answers = {}): Answers => ({
  vorbeschJahr: true,
  vorbeschaeftigungen: [
    { rowId: 'r1', vbArbeitgeber: 'Hier', vbArt, vbVon, vbBis, vbEntgeltMonat: '1200.00', ...more },
  ],
});
const aenderung = (agErsteintritt: string): Answers => ({ agAnlass: 'aenderung', agErsteintritt });

describe('a Werkstudent job or internship that only changes has run since its first entry', () => {
  const intern = (more: Answers) =>
    person({
      status: 'haushalt',
      artLautVereinbarung: 'praktikum',
      praktikumArt: 'freiwillig',
      ...more,
    });
  const helper = (more: Answers) =>
    student({ artLautVereinbarung: 'werkstudent', rvBefreiungWunsch: 'nein', ...more });
  const internship = (more: Answers = {}) =>
    praktikum({ agMonatsentgelt: '1500.00', agPraktikumBis: '2026-03-31', ...more });
  const until = (agBefristetBis: string, more: Answers = {}) =>
    werkstudent({ agBefristet: true, agBefristetBis, ...aenderung('2024-03-01'), ...more });

  it.each<[string, Answers, Answers, string]>([
    [
      'internship of six months, the pay rises in the last one',
      intern(frueher('mehr', '2025-10-01', '2026-02-28')),
      internship(aenderung('2025-10-01')),
      '101 · 1111 · 1',
    ],
    [
      'the same, the earlier time not named',
      intern(nichtGenannt),
      internship(aenderung('2025-10-01')),
      '101 · 1111 · 1',
    ],
    [
      'Werkstudent since 2024',
      helper(frueher('mehr', '2024-03-01', '2026-02-28')),
      until('2026-03-31'),
      '106 · 0100 · 1',
    ],
    ['the same, not named', helper(nichtGenannt), until('2026-03-31'), '106 · 0100 · 1'],
    [
      'Werkstudent in a Minijob since 2024',
      helper(frueher('minijob', '2024-03-01', '2026-02-28', { vbEntgeltMonat: '450.00' })),
      until('2026-05-15', { agMonatsentgelt: '500.00' }),
      '109 · 6100 · 0',
    ],
    [
      'three months in all stay short-term',
      intern(frueher('mehr', '2026-02-01', '2026-02-28')),
      internship({ ...aenderung('2026-02-01'), agPraktikumBis: '2026-04-30' }),
      '110 · 0000 · 0',
    ],
    ['a new internship of one month', intern(nichtGenannt), internship(), '110 · 0000 · 0'],
  ])('%s', (_case, p, a, expected) => {
    expect(all(p, a)).toBe(expected);
  });

  it('counts for the JAEG hint and no longer speaks of a short-term job', () => {
    const p = intern(frueher('mehr', '2025-10-01', '2026-02-28'));
    const job = internship({ agMonatsentgelt: '7000.00', ...aenderung('2025-10-01') });
    expect(hints(p, job)).toContain('jaeg');
    expect(hints(p, internship({ agMonatsentgelt: '7000.00' }))).not.toContain('jaeg');
  });
});

describe('an Aushilfe entered as a change of an earlier job here (GfR B 2.4)', () => {
  const helper = (more: Answers) =>
    person({ status: 'haushalt', artLautVereinbarung: 'aushilfe', ...more });
  const maerz = shortTerm({
    agKurzfristigBis: '2026-03-31',
    agBefristetBis: '2026-03-31',
    agKurzfristigArbeitstage: '22',
    ...aenderung('2024-03-01'),
  });
  it.each<[string, Answers]>([
    ['Hauptbeschäftigung', frueher('mehr', '2024-03-01', '2026-02-28')],
    ['Minijob', frueher('minijob', '2024-03-01', '2026-02-28', { vbEntgeltMonat: '450.00' })],
    ['nicht genannt', nichtGenannt],
  ])('names the continuation: %s', (_case, more) => {
    expect(proposals(helper(more), maerz)).toBe('110 (p) · 0000 (p)');
    expect(text(helper(more), maerz)).toMatch(/fortgesetzt.*109.*101.*B 2\.4/);
  });
  it('is quiet for an earlier short-term time that is named', () => {
    const p = helper(frueher('kurzfristig', '2026-02-01', '2026-02-28', { vbArbeitstage: '20' }));
    expect(proposals(p, { ...maerz, agErsteintritt: '2026-02-01' })).toBe('110 · 0000');
  });
});

describe('two other Minijobs begun on the same day', () => {
  const haupt = (pay: string) => employer({ agMonatsentgelt: pay });
  const small: [string, string, Answers?] = ['minijob', '100.00'];
  const big: [string, string, Answers?] = ['minijob', '550.00'];

  it('asks for a check in either order where it matters which came first', () => {
    // 1.500 € + 550 € = 2.050 €, 1.500 € + 100 € = 1.600 €.
    expect(all(person(others(small, big)), haupt('1500.00'))).toBe('101 · 1111 · 0 (p)');
    expect(all(person(others(big, small)), haupt('1500.00'))).toBe('101 · 1111 · 1 (p)');
    expect(text(person(others(small, big)), haupt('1500.00'))).toMatch(
      /Mehrere andere Minijobs beginnen am selben Tag/,
    );
    expect(all(person(others(small, ['minijob', '120.00'], big)), haupt('1500.00'))).toBe(
      '101 · 1111 · 0 (p)',
    );
  });
  it('says nothing of it where it does not matter, or the days differ', () => {
    for (const rows of [
      [small, big],
      [big, small],
    ]) {
      expect(all(person(others(...rows)), haupt('2200.00'))).toBe('101 · 1111 · 0');
      expect(text(person(others(...rows)), haupt('1200.00'))).not.toContain('am selben Tag');
    }
    const later: Answers = { jobSeit: '2025-01-02' };
    expect(all(person(others(small, ['minijob', '550.00', later])), haupt('1500.00'))).toBe(
      '101 · 1111 · 0',
    );
    const smallLater = person(others(['minijob', '100.00', later], big));
    expect(text(smallLater, haupt('1500.00'))).not.toContain('am selben Tag');
  });
  it('gives the hint on the JAEG in either order', () => {
    // 12 × (6.300 € + 550 €) is above 77.400 €, 12 × (6.300 € + 100 €) is not.
    expect(hints(person(others(small, big)), haupt('6300.00'))).toContain('jaeg');
    expect(hints(person(others(big, small)), haupt('6300.00'))).toContain('jaeg');
    expect(hints(person(others(big, small)), haupt('5000.00'))).not.toContain('jaeg');
  });
});

describe('an old-age pension of a Versorgungswerk next to a Pension wegen Alters', () => {
  const p = (more: Answers = {}) =>
    person({
      geburtsdatum: '1962-05-17',
      status: 'ruhestand',
      bezugPension: true,
      pensionArt: 'alter',
      pensionSeit: '2024-06-01',
      bezugRente: true,
      rentenart: 'versorgungswerkAlter',
      renteSeit: '2025-06-01',
      versorgungswerk: 'befreit',
      rvVerzicht: 'nein',
      ...more,
    });
  const ohneRente = { bezugRente: false, rentenart: null, renteSeit: null };

  it('is free by the Pension already, whatever the age limit of the Versorgungswerk', () => {
    expect(proposals(p(), employer())).toMatch(/^119 · .3/);
    expect(proposals(p(), minijob())).toBe('109 · 6500');
    for (const job of [employer(), minijob(), werkstudent({ agMonatsentgelt: '500.00' })]) {
      for (const more of [{}, { krankenversicherung: 'privat' }, { rvVerzicht: 'ja' }]) {
        expect(proposals(p(more), job)).toBe(proposals(p({ ...more, ...ohneRente }), job));
      }
    }
  });
  it('still asks without the Pension', () => {
    const none = { bezugPension: false, pensionArt: null, pensionSeit: null };
    expect(proposals(p(none), minijob())).toBe('109 · 6000 (p)');
  });
});

describe('several bAV contracts', () => {
  const contracts = (kind: string, ...amounts: string[]): Answers => ({
    agBav: kind,
    agBavVertraege: amounts.map((bavBeitrag, i) => ({
      rowId: `r${String(i + 1)}`,
      bavWeg: i === 0 ? 'direktversicherung' : 'pensionskasse',
      bavBeitrag,
    })),
  });
  it('ask for a check only where another reading changes the proposal', () => {
    const p = person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' });
    const two = contracts('umwandlung', '200.00', '200.00');
    expect(all(p, minijob(two))).toBe('109 · 6100 · 0');
    expect(all(person(), employer({ agMonatsentgelt: '1800.00', ...two }))).toBe('101 · 1111 · 1');
    // 2.350 € − 338 € is above 2.000 €, with two limits 2.350 € − 400 € is not.
    const between = employer({ agMonatsentgelt: '2350.00', ...two });
    expect(all(person(), between)).toBe('101 · 1111 · 0 (p)');
    expect(text(person(), between)).toContain('Durchführungsweg');
  });
  it('nor does an open subsidy that decides nothing', () => {
    const one = contracts('beides', '100.00');
    expect(all(person(), employer({ agMonatsentgelt: '1500.00', ...one }))).toBe('101 · 1111 · 1');
    expect(all(person(), employer({ agMonatsentgelt: '2050.00', ...one }))).toBe(
      '101 · 1111 · 1 (p)',
    );
  });
});

describe('the uniform exemption from the RV (§ 6 Abs. 1b SGB VI)', () => {
  const id = 'minijobBefreiungEinheitlich';
  const wish = { rvBefreiungWunsch: 'ja' };
  it('is named only next to another Minijob', () => {
    const p = (...rows: [string, string, Answers?][]) =>
      person({ artLautVereinbarung: 'minijob', ...wish, ...others(...rows) });
    expect(hints(p(['svpflichtig', '2500.00']), minijob())).not.toContain(id);
    expect(hints(p(['minijob', '100.00']), minijob())).toContain(id);
    const kurz = { agBefristet: true, agBefristetBis: '2026-04-30' };
    expect(hints(p(['minijob', '100.00']), minijob(kurz))).toContain(id);
  });
  it('but not where the job is short-term', () => {
    const p = student({
      artLautVereinbarung: 'praktikum',
      ...nichtGenannt,
      ...wish,
      ...others(['minijob', '100.00']),
    });
    const job = (agPraktikumBis: string) =>
      praktikum({ agMonatsentgelt: '400.00', agPraktikumBis });
    expect(hints(p, job('2026-04-30'))).not.toContain(id);
    expect(hints(p, job('2026-12-31'))).toContain(id);
  });
});

it('says that a raise above the JAEG ends the insurance only with the year (§ 6 Abs. 4 SGB V)', () => {
  const fields = fieldsById(form.definition);
  for (const id of ['agUeberJaeg', 'agFirmenzahler']) {
    expect(fields.get(id)?.help, id).toMatch(/Erhöhung|Gehaltserhöhung/);
    expect(fields.get(id)?.help, id).toContain('bis zum Jahresende');
  }
  const raise = employer({
    ...aenderung('2020-01-01'),
    agMonatsentgelt: '7000.00',
    agUeberJaeg: true,
    agFirmenzahler: 'nichtFreiwillig',
  });
  expect(proposals(person(), raise)).toBe('101 · 1111 (p)');
});
