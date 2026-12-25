// Personalfragebogen draft 1.4.0, decisions of Tobias of 2026-12-25: everyone is asked about a
// Pension; the proposals that rest on an assumption say „prüfen“ and name what decides. "(p)" =
// "bitte prüfen". Fictitious persons. Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { fieldsById } from '../../src/logic/form';
import { prefillFrom } from '../../src/logic/prefill';
import { createQuestionnaire, currentPart, presetOf } from '../../src/logic/questionnaire';
import { assess, type Answers } from '../support/svCase';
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
  shortTerm,
  student,
  werkstudent,
  withBoth,
} from '../support/svRegeln';

const lines = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr, r.uebergang, r.taetigkeit].map((x) => (x ? proposalLine(x) : ''));
};

describe('a Pension with every status', () => {
  const field = fieldsById(form.definition).get('bezugPension');
  const pension = (status: string, more: Answers = {}) =>
    person({
      status,
      geburtsdatum: '1962-05-17',
      bezugPension: true,
      pensionArt: 'alter',
      pensionSeit: '2025-06-01',
      beamtBeihilfe: true,
      krankenversicherung: 'privat',
      ...more,
    });

  it('is asked of everyone, preselected „Nein“ like the Rente', () => {
    expect(field).toMatchObject({ required: true, initial: false });
    expect(field?.showIf).toBeUndefined();
    for (const status of ['arbeitnehmer', 'haushalt', 'ruhestand']) {
      const { data } = currentPart(withBoth({ status }, {}, form), 'person') ?? {};
      expect(data?.bezugPension, status).toBe(false);
    }
  });

  it.each<[string, Answers, Answers]>([
    ['a job subject to insurance', {}, employer()],
    ['a Minijob', { artLautVereinbarung: 'minijob' }, minijob()],
    ['a short-term job', { artLautVereinbarung: 'aushilfe' }, shortTerm()],
    [
      'a short-term job, statutory health insurance',
      { artLautVereinbarung: 'aushilfe', krankenversicherung: 'gesetzlich', beamtBeihilfe: false },
      shortTerm(),
    ],
    [
      'an internship of two months',
      { artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig' },
      praktikum({ agPraktikumBis: '2026-04-30' }),
    ],
  ])('gives an Arbeitnehmer the same as someone „im Ruhestand“: %s', (_case, more, a) => {
    const [working, retired] = [pension('arbeitnehmer', more), pension('ruhestand', more)];
    expect(lines(working, a)).toEqual(lines(retired, a));
    expect(hints(working, a)).toEqual(hints(retired, a));
    expect(exclusions(working, a)).toEqual(exclusions(retired, a));
  });

  it('comes over from a file of 1.3.0, where only „im Ruhestand“ was asked', () => {
    const from = (p: Answers) => {
      const { questionnaire } = prefillFrom(
        createQuestionnaire('7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', form),
        form,
        withBoth(p, {}, before),
        before,
      );
      const part = currentPart(questionnaire, 'person');
      if (part === undefined) throw new Error('person');
      return [part.data.bezugPension, presetOf(part, 'bezugPension') !== undefined];
    };
    expect(from(person({ status: 'ruhestand', bezugPension: true }))).toEqual([true, false]);
    // Never asked there: still the preselection, not an answer.
    expect(from(person())).toEqual([false, true]);
  });
});

describe('„prüfen“ where a proposal rests on an assumption', () => {
  it.each<[string, Answers, RegExp]>([
    [
      'Urlaubssemester',
      { urlaubssemester: true },
      /klären, ob sie .* nicht studiert; sonst .* 106/,
    ],
    ['Promotion', { studienArt: 'promotion' }, /klären, ob die Person den Abschluss schon hat/],
  ])('Werkstudent, %s: the person, KV, AV and PV, not the RV', (_case, more, decides) => {
    const [pgr = '', bgr = ''] = lines(student(more), werkstudent());
    expect(proposals(student(more), werkstudent())).toBe('101 (p) · 1111 (p)');
    expect(pgr).toMatch(decides);
    for (const part of ['KV', 'AV', 'PV']) {
      expect(bgr).toMatch(
        new RegExp(`${part} 1: Ob die Werkstudentenregel gilt[^.]*\\. \\(prüfen\\)`),
      );
    }
    // A Werkstudent pays into the RV either way.
    expect(bgr).toMatch(/RV 1: Rentenversicherungspflichtig: voller Beitrag\. AV/);
  });

  it('Altersteilzeit in the Blockmodell: from 40 hours before, too', () => {
    const block = (agAtzVorherStunden: string) =>
      lines(
        person({ geburtsdatum: '1966-05-17', schulabschluss: 'abitur', berufsabschluss: 'ohne' }),
        employer({
          agKldb: '73282',
          agArbeitnehmerueberlassung: false,
          agArbeitszeitmodell: 'altersteilzeit',
          agAtzModell: 'block',
          agAtzVon: '2026-01-01',
          agAtzBis: '2030-12-31',
          agAtzVorherStunden,
        }),
      )[3];
    expect(block('40')).toMatch(
      /Ab 40 Wochenstunden .* volle Arbeitszeit war; sonst 2\. \(prüfen\)/,
    );
    expect(block('38')).toMatch(/weniger als 40 Wochenstunden .* sonst 2\. \(prüfen\)/);
  });

  const row = (n: number, jobArt: string, jobEntgeltMonat: string, jobSeit: string) => ({
    rowId: `r${n}`,
    jobArt,
    jobEntgeltMonat,
    jobSeit,
  });
  const atRest = (...more: ReturnType<typeof row>[]) =>
    person({
      elternzeitAnderswo: true,
      weitereBeschaeftigung: true,
      weitereJobs: [row(1, 'svpflichtig', '0.00', '2020-01-01'), ...more],
    });

  it('Minijobs next to a main job at rest without pay', () => {
    const other = row(2, 'minijob', '300.00', '2025-06-01');
    const [pgr, bgr = ''] = lines(atRest(other), minijob({ agMonatsentgelt: '200.00' }));
    expect(pgr).toMatch(/arbeitet die Person dort in Teilzeit weiter, zählt sie – bitte prüfen/);
    expect(bgr.match(/\(prüfen\)/g)).toHaveLength(4);
    expect(proposals(atRest(other), minijob())).toBe('101 (p) · 1111 (p)');
    expect(lines(atRest(other), minijob())[1]).toMatch(/AV 1: [^(]*\(prüfen\) .* dann 0/);
  });

  it('not for the only Minijob: it stays free, whether the main job rests or not', () => {
    expect(proposals(atRest(), minijob())).toBe('109 · 6100');
  });
});
