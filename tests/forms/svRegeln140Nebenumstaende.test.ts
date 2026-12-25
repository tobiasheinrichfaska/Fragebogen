// Personalfragebogen draft 1.4.0, seven findings of the audit of 2026-12-25: circumstances beside the
// job that decide its key — hours above 20 only with another job, a Minijob begun on the same day, a
// pension that does not run yet or no longer, the second half of a Blockmodell, a bAV in a further
// Dienstverhältnis, a main job at rest. "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { fieldsById } from '../../src/logic/form';
import { HINT_TESTS } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  before,
  employer,
  form,
  full,
  minijob,
  person,
  praktikum,
  proposals,
  shortTerm,
  student,
  werkstudent,
} from '../support/svRegeln';

const job = (n: number, jobArt: string, betrag: string, more: Answers = {}) => ({
  rowId: `r${n}`,
  jobArbeitgeber: `Firma ${n}`,
  jobArt,
  jobSeit: '2020-01-01',
  jobEntgeltMonat: betrag,
  ...more,
});
const beside = (...jobs: Answers[]): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: jobs,
});
/** „Personengruppe · Beitragsgruppen · Übergangsbereich“. */
const all = (p: Answers, a: Answers, of = form) =>
  `${proposals(p, a, of)} · ${shownValue(assess(p, a, of).uebergang)}`;
/** What the Kanzlei reads about Personengruppe, Beitragsgruppen and Übergangsbereich. */
const text = (p: Answers, a: Answers, of = form) => {
  const { pgr, bgr, uebergang } = assess(p, a, of);
  return [pgr, bgr, uebergang].flatMap((r) => (r ? [proposalLine(r)] : [])).join('\n');
};

describe('hours above 20 a week only together with another job (Tz. A 1.2.4 a)', () => {
  const other = (jobStundenWoche: string) =>
    student(beside(job(1, 'svpflichtig', '400.00', { jobStundenWoche })));
  const until = (agBefristetBis: string): Answers => ({ agBefristet: true, agBefristetBis });

  it('asks when the hours lie, where the privilege may apply', () => {
    for (const of of [form, before]) {
      expect(proposals(other('7.00'), werkstudent(until('2026-07-31')), of)).toBe(
        '101 (p) · 1111 (p)',
      );
      const read = text(other('7.00'), werkstudent(until('2026-07-31')), of);
      expect(read).toMatch(/erst mit einer anderen Beschäftigung; wann diese Stunden liegen/);
    }
    expect(text(other('7.00'), werkstudent(until('2026-07-31')))).not.toMatch(/nicht überwiegend/);
    const intern = praktikum({ agPraktikumBis: '2026-07-31', ...until('2026-07-31') });
    expect(proposals(other('7.00'), intern)).toBe('101 (p) · 1111 (p)');
  });

  it('leaves nothing open without an end, above 26 weeks, or within 20 hours', () => {
    expect(proposals(other('7.00'), werkstudent())).toBe('101 · 1111');
    expect(proposals(other('7.00'), werkstudent(until('2026-12-31')))).toBe('101 · 1111');
    expect(proposals(other('2.00'), werkstudent(until('2026-07-31')))).toBe('106 · 0100');
    // This job alone above 20 hours: the employer said that they lie on working days.
    const alone = werkstudent({ agVorlesungszeitStunden: '25.00', agRandzeiten: false });
    expect(proposals(student(), { ...alone, ...until('2026-07-31') })).toBe('101 · 1111');
  });

  it('asks as well where this job exceeds 20 hours at the weekend and another one is added', () => {
    const weekend = werkstudent({
      agVorlesungszeitStunden: '25.00',
      agRandzeiten: true,
      ...until('2026-07-31'),
    });
    expect(proposals(student(), weekend)).toBe('106 · 0100');
    expect(proposals(other('7.00'), weekend)).toBe('106 (p) · 0100 (p)');
    expect(text(other('7.00'), weekend)).toMatch(/beschreibt das Rundschreiben für eine/);
  });
});

describe('another Minijob begun on the same day next to a main job (§ 8 Abs. 2 SGB IV)', () => {
  const main = job(1, 'svpflichtig', '3000.00');
  const second = (jobSeit: string) =>
    person(beside(main, job(2, 'minijob', '300.00', { jobSeit })));

  it('stays 109, but asks which one came first', () => {
    expect(proposals(second('2026-03-01'), minijob())).toMatch(/^109 \(p\) · 61.. \(p\)$/);
    expect(text(second('2026-03-01'), minijob())).toMatch(/beginnt am selben Tag/);
    expect(text(second('2026-03-01'), minijob())).not.toMatch(
      /der zuerst aufgenommene Minijob; er/,
    );
  });

  it('is settled by a day more or less', () => {
    expect(proposals(second('2026-03-02'), minijob())).toMatch(/^109 · /);
    expect(proposals(second('2026-02-28'), minijob())).toMatch(/^101/);
  });
});

describe('a pension that does not run on the first day', () => {
  const disabled = (more: Answers) =>
    person({
      status: 'sonstiges',
      bezugRente: true,
      rentenart: 'emVoll',
      renteSeit: '2024-01-01',
      ...more,
    });

  it('asks for a check where an Erwerbsminderungsrente ended before or begins later', () => {
    expect(proposals(disabled({ emBefristetBis: '2026-02-28' }), employer())).toBe(
      '101 · 3101 (p)',
    );
    expect(text(disabled({ emBefristetBis: '2026-02-28' }), employer())).toMatch(
      /Wird sie nicht verlängert, gilt der allgemeine Beitrag \(1\)\. 01\.03\.2026 liegt nach dem 28\.02\.2026/,
    );
    expect(proposals(disabled({ renteSeit: '2026-07-01' }), employer())).toBe('101 · 3101 (p)');
    expect(proposals(disabled({ emBefristetBis: '2028-12-31' }), employer())).toBe('101 · 3101');
  });

  it('asks for a check where a Vollrente or a Pension wegen Alters begins later', () => {
    const rente = (renteSeit: string) => person({ ...full, renteSeit, geburtsdatum: '1962-05-17' });
    expect(proposals(rente('2026-07-01'), employer())).toBe('120 (p) · 3111 (p)');
    expect(text(rente('2026-07-01'), employer())).toMatch(
      /01\.07\.2026 liegt nach dem 01\.03\.2026/,
    );
    expect(proposals(rente('2026-03-01'), employer())).toBe('120 · 3111');
    const pension = (pensionSeit: string) =>
      person({ status: 'ruhestand', bezugPension: true, pensionArt: 'alter', pensionSeit });
    expect(proposals(pension('2026-07-01'), employer())).toMatch(/^119 \(p\) · 33.. \(p\)$/);
    expect(proposals(pension('2026-01-01'), employer())).toMatch(/^119 · /);
  });
});

describe('Altersteilzeit in a Blockmodell from the middle on (§ 243 SGB V)', () => {
  const block = (beginn: string, more: Answers = {}) =>
    employer({
      agAnlass: 'aenderung',
      agErsteintritt: '2001-04-01',
      agBeschaeftigungsbeginn: beginn,
      agArbeitszeitmodell: 'altersteilzeit',
      agAtzModell: 'block',
      agAtzVon: '2023-03-01',
      agAtzBis: '2029-02-28',
      ...more,
    });
  const older = (more: Answers = {}) => person({ geburtsdatum: '1964-05-17', ...more });

  it('names the reduced rate of the Freistellungsphase', () => {
    for (const day of ['2026-03-01', '2027-03-01']) {
      const read = text(older(), block(day));
      expect(proposals(older(), block(day))).toBe('103 (p) · 1111 (p)');
      expect(read).toMatch(/ermäßigte Beitrag \(3; Ab- und Anmeldung .* 32 und 12\)/);
      expect(read).toMatch(/Die Hälfte ist am 01\.03\.2026 erreicht/);
    }
  });

  it('says nothing of it before the middle or in the Teilzeitmodell', () => {
    const laterEnd = block('2026-03-01', { agAtzBis: '2029-12-31' });
    expect(text(older(), laterEnd)).not.toMatch(/Freistellungsphase/);
    const even = block('2027-03-01', { agAtzModell: 'teilzeit' });
    expect(text(older(), even)).not.toMatch(/Freistellungsphase/);
  });

  it('finds the middle in whole months, whatever their lengths', () => {
    const run = (on: string, from: string, until: string) =>
      HINT_TESTS.abMitteDesZeitraums?.run([on, from, until]);
    expect(run('2026-07-01', '2025-01-01', '2027-12-31')?.holds).toBe(true);
    expect(run('2026-06-30', '2025-01-01', '2027-12-31')?.holds).toBe(false);
    expect(run('2026-02-15', '2026-01-01', '2026-03-31')?.holds).toBe(false);
    expect(run('2026-02-16', '2026-01-01', '2026-03-31')?.holds).toBe(true);
    expect(run('2028-01-01', '2025-01-01', '2027-12-31')?.holds).toBe(false);
    expect(run('2026-01-01', '2025-01-01', '2024-12-31')).toBeUndefined();
  });
});

describe('a bAV in a further Dienstverhältnis (§ 3 Nr. 63 EStG, § 1 Abs. 1 S. 1 Nr. 9 SvEV)', () => {
  const second = (art: string, more: Answers = {}) =>
    person({
      ...beside(job(1, art, '3000.00')),
      dienstverhaeltnis: 'weiteres',
      ...more,
    });
  const bav = (agBav: string, bavWeg: string, bavBeitrag: string): Answers => ({
    agBav,
    agBavVertraege: [{ rowId: 'r1', bavWeg, bavBeitrag }],
  });
  const taxed = { agBesteuerung: 'elstam' };
  const converted = (weg: string) =>
    minijob({ ...taxed, agMonatsentgelt: '700.00', ...bav('umwandlung', weg, '100.00') });
  const paid = (weg: string) =>
    minijob({ ...taxed, agMonatsentgelt: '590.00', ...bav('arbeitgeber', weg, '50.00') });

  it('asks for a check where converted pay or the employer’s part counts there', () => {
    for (const of of [form, before]) {
      expect(proposals(second('svpflichtig'), converted('direktversicherung'), of)).toMatch(
        /^109 \(p\) · 61.. \(p\)$/,
      );
    }
    expect(proposals(second('svpflichtig'), paid('direktversicherung'))).toMatch(/^109 \(p\) · /);
    expect(text(second('svpflichtig'), converted('pensionskasse'))).toMatch(
      /§ 3 Nr\. 63 EStG steuerfrei .*Steuerklasse VI\) sind sie Arbeitsentgelt, und es ergibt sich „101“/,
    );
    const main = employer({
      agMonatsentgelt: '2100.00',
      ...bav('umwandlung', 'pensionskasse', '150.00'),
    });
    expect(shownValue(assess(second('beamter'), main, form).uebergang)).toBe('1 (p)');
  });

  it('asks as well where the flat-rate tax leaves the question out', () => {
    const flat = { ...converted('direktversicherung'), agBesteuerung: 'pauschal2' };
    expect(proposals(person(beside(job(1, 'svpflichtig', '3000.00'))), flat)).toMatch(/^109 \(p\)/);
    expect(proposals(person(), flat)).toMatch(/^109 · /);
  });

  it('changes nothing in the first Dienstverhältnis or for ways with 4 % of their own', () => {
    const first = second('svpflichtig', { dienstverhaeltnis: 'erstes' });
    expect(text(first, converted('direktversicherung'))).not.toMatch(/§ 3 Nr\. 63/);
    for (const weg of ['unterstuetzungskasse', 'direktzusage']) {
      expect(text(second('svpflichtig'), converted(weg))).not.toMatch(/§ 3 Nr\. 63/);
    }
  });
});

describe('a main job at rest in unpaid leave or in parental leave with this employer', () => {
  const resting = (more: Answers, ...jobs: Answers[]) =>
    person({
      artLautVereinbarung: 'aushilfe',
      ruhendeBeschaeftigung: 'unbezahlterUrlaub',
      ...beside(...jobs),
      ...more,
    });
  const main = (betrag: string) => job(1, 'svpflichtig', betrag, { jobStundenWoche: '38.00' });
  const start = { agBeschaeftigungsbeginn: '2026-03-02' };
  const aushilfe = (agMonatsentgelt: string, bis: string) =>
    shortTerm({
      ...start,
      agMonatsentgelt,
      agKurzfristigBis: bis,
      agBefristetBis: bis,
      agKurzfristigArbeitstage: bis > '2026-05-01' ? '200' : '35',
    });
  const privat = { krankenversicherung: 'privat' };

  it('does not count for the JAEG, the Übergangsbereich and the Minijobs, always with a check', () => {
    const intern = praktikum({
      ...start,
      agMonatsentgelt: '1500.00',
      agPraktikumBis: '2026-12-31',
    });
    const praktikant = { ...privat, artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig' };
    expect(all(resting(praktikant, main('7000.00')), intern)).toMatch(
      /^101(?: \(p\))? · 1111 \(p\) · 1 \(p\)$/,
    );
    expect(proposals(resting(privat, main('7000.00')), aushilfe('2500.00', '2026-04-19'))).toBe(
      '101 (p) · 3111 (p)',
    );
    expect(all(resting({}, main('3000.00')), aushilfe('1500.00', '2026-04-19'))).toMatch(
      / · 1 \(p\)$/,
    );
    const older = job(2, 'minijob', '200.00', { jobSeit: '2024-01-01' });
    for (const pay of ['3000.00', '0.00']) {
      expect(proposals(resting({}, main(pay), older), aushilfe('400.00', '2026-12-31'))).toMatch(
        /^109 \(p\) · 61.. \(p\)$/,
      );
    }
  });

  it('names the month in which unpaid leave still counts (§ 7 Abs. 3 SGB IV)', () => {
    const read = text(resting({}, main('3000.00')), aushilfe('1500.00', '2026-04-19'));
    expect(read).toMatch(/länger als einen Monat dauert: .*§ 7 Abs\. 3 S\. 1 SGB IV/);
  });

  it('reads parental leave with this employer like that with another one', () => {
    const here = { ruhendeBeschaeftigung: 'elternzeitHier' };
    const older = job(2, 'minijob', '200.00', { jobSeit: '2024-01-01' });
    const a = aushilfe('400.00', '2026-12-31');
    expect(text(resting(here, main('0.00'), older), a)).toBe(
      text(resting({ elternzeitAnderswo: true }, main('0.00'), older), a),
    );
  });

  it('counts a main job that does not rest, and says how one at rest is entered', () => {
    const running = resting({ ruhendeBeschaeftigung: 'nein' }, main('3000.00'));
    expect(all(running, aushilfe('1500.00', '2026-04-19'))).toMatch(/ · 0$/);
    expect(fieldsById(form.definition).get('weitereJobs')?.help).toMatch(/die ruht .* mit 0 €/);
  });
});
