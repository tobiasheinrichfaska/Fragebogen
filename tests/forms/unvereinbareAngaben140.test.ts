// Personalfragebogen draft 1.4.0: answers that cannot both be true get a check hint, their neighbours
// none (December 2026). The net "no answer goes under" (tests/netz/nichtsGehtUnter.test.ts) looks for
// further pairs; this file holds the bounds of the ones found. Fictitious persons.
import { checkHints, fillingHints } from '../../src/logic/hints';
import {
  exclusions,
  full,
  hints,
  person,
  shortTerm,
  training,
  employer,
  withBoth,
  form,
} from '../support/svRegeln';
import type { Answers } from '../support/svCase';

type Case = [string, Answers, Answers, boolean];
const holds = (id: string, cases: Case[]) =>
  describe(id, () => {
    it.each(cases)('%s', (_name, p, a, told) => {
      expect(exclusions(p, a)).toEqual([]);
      expect(hints(p, a).includes(id)).toBe(told);
    });
  });
const pension = (since: string, more: Answers = {}) =>
  person({ ...full, status: 'arbeitnehmer', renteSeit: since, ...more });

holds('altersrenteVorDem60', [
  ['the day before the 60th birthday', pension('2050-05-16'), employer(), true],
  ['on the 60th birthday', pension('2050-05-17'), employer(), false],
  ['a pension from before the birth', pension('1989-01-01'), employer(), true],
  [
    'a pension for reduced earning capacity at any age',
    pension('2024-01-01', { rentenart: 'emVoll' }),
    employer(),
    false,
  ],
]);
holds('renteVorGeburt', [
  [
    "a survivor's pension from before the birth",
    pension('1989-01-01', { rentenart: 'hinterbliebene' }),
    employer(),
    true,
  ],
  [
    "a survivor's pension from the day of the birth",
    pension('1990-05-17', { rentenart: 'hinterbliebene' }),
    employer(),
    false,
  ],
]);
const official = (since: string, art = 'alter') =>
  person({ bezugPension: true, pensionArt: art, pensionSeit: since });
holds('pensionVorDem60', [
  ['a Pension wegen Alters at 32', official('2022-08-01'), employer(), true],
  [
    'wegen Dienstunfähigkeit at 32',
    official('2022-08-01', 'dienstunfaehigkeit'),
    employer(),
    false,
  ],
]);

const pupil = (end: string) =>
  person({ geburtsdatum: '2007-05-17', status: 'schulende', schulendeDatum: end });
holds('schulendeNachBeginn', [
  ['school ends the day after the start', pupil('2026-03-02'), employer(), true],
  ['school ends on the first day', pupil('2026-03-01'), employer(), false],
]);
const seeking = (since: string) => person({ status: 'arbeitslos', arbeitsuchendSeit: since });
holds('arbeitsuchendNachBeginn', [
  ['registered after the start', seeking('2026-03-02'), employer(), true],
  ['registered on the first day', seeking('2026-03-01'), employer(), false],
]);

const child = (more: Answers) => person({ dienstverhaeltnis: 'erstes', ...more });
holds('kinderFreibetragOhneKinder', [
  [
    'half an allowance',
    child({ steuerklasse: '1', kinder: false, kinderfreibetraege: '0,5' }),
    employer(),
    true,
  ],
  [
    'one allowance',
    child({ steuerklasse: '4', kinder: false, kinderfreibetraege: '1' }),
    employer(),
    true,
  ],
  [
    'no allowance',
    child({ steuerklasse: '1', kinder: false, kinderfreibetraege: '0' }),
    employer(),
    false,
  ],
  ['Steuerklasse II', child({ steuerklasse: '2', kinder: false }), employer(), true],
  [
    'with a child',
    child({ steuerklasse: '2', kinder: true, kinderfreibetraege: '1' }),
    employer(),
    false,
  ],
]);
holds('steuerklasse6OhneAnderenArbeitgeber', [
  ['no other employer', person({ dienstverhaeltnis: 'weiteres' }), employer(), true],
  [
    'next to a Pension, which is wage too',
    { ...official('2025-08-01', 'dienstunfaehigkeit'), dienstverhaeltnis: 'weiteres' },
    employer(),
    false,
  ],
  ['the first employment', person({ dienstverhaeltnis: 'erstes' }), employer(), false],
]);

const disabled = (until: string) =>
  employer({ agSchwerbehinderung: 'schwerbehindert', agGdb: '60', agSbGueltigBis: until });
holds('schwerbehinderungAbgelaufen', [
  ['ended the day before', person(), disabled('2026-02-28'), true],
  ['ends on the first day', person(), disabled('2026-03-01'), false],
]);

const apprentice = (until: string) =>
  training({
    agAusbildungEnde: '2029-02-28',
    agBefristet: true,
    agBefristetBis: until,
    agWochenstunden: '40.00',
  });
holds('befristungKuerzerAlsAusbildung', [
  ['the contract ends first', person(), apprentice('2029-02-27'), true],
  ['both end on one day', person(), apprentice('2029-02-28'), false],
]);
holds('befristungLaengerAlsAusbildung', [
  ['the training ends first', person(), apprentice('2029-03-01'), true],
  ['both end on one day', person(), apprentice('2029-02-28'), false],
]);

const twoWeeks = (days: string) =>
  shortTerm({
    agKurzfristigBis: '2026-03-14',
    agBefristetBis: '2026-03-14',
    agKurzfristigArbeitstage: days,
  });
const helper = (more: Answers = {}) => person({ artLautVereinbarung: 'aushilfe', ...more });
holds('arbeitstageAushilfeZuViele', [
  ['15 working days in 14 days', helper(), twoWeeks('15'), true],
  ['14 working days in 14 days', helper(), twoWeeks('14'), false],
]);
const earlier = (...days: string[]) =>
  helper({
    vorbeschJahr: true,
    vorbeschaeftigungen: days.map((vbArbeitstage, i) => ({
      rowId: `r${i + 1}`,
      vbArbeitgeber: 'Beispiel AG',
      vbArt: 'kurzfristig',
      vbVon: '2026-01-05',
      vbBis: '2026-01-09',
      vbArbeitstage,
      vbEntgeltMonat: '400.00',
    })),
  });
holds('arbeitstageVorbeschaeftigungZuViele', [
  ['the second job has 6 working days in 5 days', earlier('5', '6'), twoWeeks('10'), true],
  ['every job fits', earlier('5', '4'), twoWeeks('10'), false],
]);

const work = (agArbeitszeitform: string, agWochenstunden: string) =>
  employer({ agArbeitszeitform, agWochenstunden });
holds('vollzeitWenigStunden', [
  ['34.5 hours', person(), work('vollzeit', '34.50'), true],
  ['35 hours, full time by many collective agreements', person(), work('vollzeit', '35.00'), false],
  ['part time', person(), work('teilzeit', '10.00'), false],
]);
holds('teilzeitVieleStunden', [
  ['40 hours', person(), work('teilzeit', '40.00'), true],
  ['39 hours', person(), work('teilzeit', '39.00'), false],
]);

describe('a paper the other answers speak against', () => {
  const told = (p: Answers, papers: string[]) =>
    checkHints(withBoth(p, employer({ agUnterlagen: papers }), form), form.definition).filter(
      (hint) => hint.id.startsWith('notOffered:'),
    );
  it('names every such paper in one hint', () => {
    const [hint, ...more] = told(person(), ['steuerId', 'rentenbescheid', 'schulbescheinigung']);
    expect(more).toEqual([]);
    expect(hint?.detail.join(' ')).toMatch(/^Angekreuzt: „[^“]*“, „[^“]*“\.$/);
    expect(hint?.detail.join(' ')).toContain('„Rentenbescheid“');
    expect(hint?.detail.join(' ')).toContain('„Schulbescheinigung“');
  });
  it('says nothing about papers that fit', () => {
    expect(told(pension('2050-05-17'), ['steuerId', 'rentenbescheid'])).toEqual([]);
  });
  it('leaves a paper to the hint of the form that names it', () => {
    const waiver = pension('2050-05-17', { geburtsdatum: '1955-05-17', rvVerzicht: 'nein' });
    const q = withBoth(waiver, employer({ agUnterlagen: ['rvVerzicht'] }), form);
    expect(checkHints(q, form.definition).map((h) => h.id)).toContain('verzichtOhneWunsch');
    expect(told(waiver, ['rvVerzicht'])).toEqual([]);
  });
});

it('tells the person of its own contradictions before it signs', () => {
  const q = withBoth(child({ steuerklasse: '2', kinder: false }), employer(), form);
  expect(fillingHints(q, form.definition, 'person').map((h) => h.id)).toContain(
    'kinderFreibetragOhneKinder',
  );
});
