// Personalfragebogen 1.4.0: agreed pay the proposals leave out, and what they say then (safety net of
// 2026-12-25, tests/netz/svRegulaer.test.ts): regular allowances, benefits in kind and other pay at the
// limits, an unstated employer's share of the bAV and the claim of the agreed hours next to other pay, a
// one-off payment outside the job, unknown working days. "(p)" = "bitte prüfen". Not legal advice.
import { checkHints, HINT_TESTS } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  employer,
  form,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  student,
  werkstudent,
  withBoth,
} from '../support/svRegeln';

const all = (p: Answers, a: Answers) =>
  `${proposals(p, a)} · ${shownValue(assess(p, a, form).uebergang)}`;
/** Everything the proposals say. */
const text = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr, r.uebergang].flatMap((d) => [d?.reason, ...(d?.detail ?? [])]).join('\n');
};
const detail = (p: Answers, a: Answers, id: string) =>
  checkHints(withBoth(p, a, form), form.definition)
    .filter((hint) => hint.id === id)
    .flatMap((hint) => hint.detail)
    .join('\n');

const monatlich = (agMonatsentgelt: string, more: Answers = {}) =>
  employer({ agMonatsentgelt, agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00', ...more });
const zuschlag = (zuArt: string, zuSatz: string): Answers => ({
  agZuschlaege: [{ rowId: 'r1', zuArt, zuSatz }],
});
const sachbezug = (sbArt: string, sbBetrag?: string): Answers => ({
  agSachbezuege: [{ rowId: 'r1', sbArt, ...(sbBetrag === undefined ? {} : { sbBetrag }) }],
});
const vl = (agVwlArbeitgeber: string): Answers => ({ agVwl: true, agVwlArbeitgeber });
const einmalig = (ezBetrag: string, ezMonat: string, ezAnspruch = true): Answers => ({
  agEinmalzahlungen: [{ rowId: 'r1', ezArt: 'weihnachtsgeld', ezBetrag, ezMonat, ezAnspruch }],
});
const beides = (bavWeg: string, bavBeitrag: string, bavZuschuss?: string): Answers => ({
  agBav: 'beides',
  agBavVertraege: [
    { rowId: 'r1', bavWeg, bavBeitrag, ...(bavZuschuss === undefined ? {} : { bavZuschuss }) },
  ],
});
const bis = (agBefristetBis: string): Answers => ({
  agBefristet: true,
  agBefristungsart: 'kalender',
  agBefristetBis,
});
const mini = person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' });

describe('regular allowances at the Minijob limit and at 2.000 €', () => {
  it('are named like benefits in kind and other pay', () => {
    const schicht = zuschlag('schicht', '10 %');
    expect(hints(mini, minijob({ agMonatsentgelt: '580.00', ...schicht }))).toContain(
      'weitereBezuegeImMinijob',
    );
    expect(hints(person(), employer({ agMonatsentgelt: '1900.00', ...schicht }))).toContain(
      'weitereBezuegeImUebergangsbereich',
    );
    expect(hints(mini, minijob())).not.toContain('weitereBezuegeImMinijob');
  });
});

describe('pay that exceeds the JAEG only with what is agreed besides', () => {
  const HINT = 'weitereBezuegeAnJaeg';

  it.each<[string, string, Answers]>([
    ['10 % for shift work', '6400.00', zuschlag('schicht', '10 %')],
    ['the same in words', '6400.00', zuschlag('schicht', '10 Prozent')],
    ['an allowance by the hour', '6400.00', zuschlag('erschwernis', '2 € je Stunde')],
    ['an allowance in words', '6400.00', { agWeitereBezuege: 'Zulage 100 € im Monat' }],
    ['a stated benefit', '6400.00', sachbezug('gutscheine', '100.00')],
    ['a company car without an amount', '6300.00', sachbezug('dienstwagen')],
    [
      'with the share of the VL',
      '6400.00',
      { ...sachbezug('gutscheine', '40.00'), ...vl('40.00') },
    ],
    [
      'with an unstated share of the bAV',
      '6450.00',
      { ...sachbezug('gutscheine', '20.00'), ...beides('direktversicherung', '60.00') },
    ],
  ])('names %s', (_name, pay, more) => {
    expect(hints(person(), monatlich(pay, more))).toContain(HINT);
  });

  it.each<[string, Answers]>([
    ['nothing agreed besides', monatlich('6400.00')],
    ['only the share of the VL, which the proposal names', monatlich('6440.00', vl('26.59'))],
    [
      'only paid overtime (JAE 04.12.2026, Nr. 2.2)',
      monatlich('6400.00', zuschlag('ueberstunden', '25 %')),
    ],
    ['stated amounts that stay below', monatlich('6200.00', sachbezug('essen', '100.00'))],
    ['a share that stays below', monatlich('5800.00', zuschlag('schicht', '10 %'))],
    ['a pay far below the limit', monatlich('4500.00', sachbezug('dienstwagen'))],
    ['a pay above it anyway', monatlich('6600.00', sachbezug('dienstwagen'))],
    ['a Minijob', minijob(sachbezug('dienstwagen'))],
  ])('not for %s', (_name, job) => {
    expect(hints(person(), job)).not.toContain(HINT);
  });

  it('says what it reckons with, by the limit of the start year', () => {
    const job = monatlich('6700.00', {
      agBeschaeftigungsbeginn: '2027-01-01',
      ...zuschlag('schicht', '25 %'),
    });
    expect(detail(person(), job, HINT)).toMatch(
      /^Angegeben sind 6\.700,00 € im Monat; gerechnet mit bis zu 1\.675,00 € .*84\.150,00 €/,
    );
    expect(detail(person(), monatlich('6300.00', sachbezug('dienstwagen')), HINT)).toContain(
      '(nicht jeder Betrag steht fest)',
    );
  });

  it('leaves the keys as they are', () => {
    expect(proposals(person(), monatlich('6400.00', zuschlag('schicht', '10 %')))).toBe(
      '101 · 1111',
    );
  });

  it('stays quiet without the pay', () => {
    const test = HINT_TESTS.ueberJahresarbeitsentgeltgrenzeMitWeiterenBezuegen;
    expect(test?.run((test?.args ?? []).map(() => null))).toBeUndefined();
  });
});

describe("the unstated employer's share of the bAV together with other pay", () => {
  it('and the share of the VL', () => {
    const more = { ...vl('40.00'), ...beides('pensionskasse', '40.00') };
    const job = employer({ agMonatsentgelt: '2000.00', ...more });
    expect(all(person(), job)).toBe('101 · 1111 · 1 (p)');
    expect(text(person(), job)).toMatch(
      /Zuschuss nicht angegeben ist .* und der Arbeitgeberanteil .*erst zusammen führen sie zu „0/,
    );
    expect(all(person(), employer({ agMonatsentgelt: '1950.00', ...more }))).toBe('101 · 1111 · 1');
    // Stated, nothing is left open: 1.960 € + 40 €.
    const stated = { ...vl('40.00'), ...beides('pensionskasse', '40.00', '0.00') };
    expect(all(person(), employer({ agMonatsentgelt: '2000.00', ...stated }))).toBe(
      '101 · 1111 · 1',
    );
  });

  it('at the JAEG', () => {
    const more = { ...vl('26.59'), ...beides('direktversicherung', '40.00') };
    expect(proposals(person(), monatlich('6430.00', more))).toBe('101 · 1111 (p)');
    expect(text(person(), monatlich('6430.00', more))).toContain('erst zusammen führen sie zu „9');
  });
});

describe('the claim of the agreed hours together with other pay', () => {
  const stunden = (agStundenlohn: string, agWochenstunden: string, more: Answers) =>
    minijob({
      agEntgeltArt: 'stundenlohn',
      agMonatsentgelt: null,
      agStundenlohn,
      agErwartetMonat: '500.00',
      agWochenstunden,
      ...more,
    });

  it.each<[string, Answers]>([
    ['10 hours a week at the minimum wage', stunden('13.90', '10.00', vl('40.00'))],
    ['5 hours at 27 €', stunden('27.00', '5.00', vl('40.00'))],
    [
      'a one-off payment of a short job',
      stunden('13.90', '10.00', { ...bis('2026-08-31'), ...einmalig('6.00', '06') }),
    ],
  ])('%s', (_name, job) => {
    expect(all(mini, job)).toBe('109 (p) · 6100 (p) · 0 (p)');
    expect(text(mini, job)).toMatch(
      /Stunden einen Anspruch geben .*erst zusammen führen sie zu „101/,
    );
  });

  it('is told by the hint alone where it passes the limit alone', () => {
    const job = stunden('13.90', '11.00', {});
    expect(all(mini, job)).toBe('109 · 6100 · 0');
    expect(hints(mini, job)).toContain('minijobAnspruchUeberGrenze');
  });

  it('names the others as well where the claim passes the limit alone', () => {
    const more = { ...vl('26.59'), ...beides('direktversicherung', '40.00') };
    const job = employer({ agMonatsentgelt: '2000.00', agWochenstunden: '40.00', ...more });
    expect(hints(person(), job)).toContain('entgeltAnspruchUeberUebergangsbereich');
    expect(text(person(), job)).toMatch(/Nicht mitgerechnet sind der ganze Beitrag .*VermBG/);
  });

  it('asks for a check where it passes the JAEG', () => {
    const job = monatlich('', {
      agEntgeltArt: 'stundenlohn',
      agMonatsentgelt: null,
      agStundenlohn: '40.00',
      agErwartetMonat: '6000.00',
    });
    expect(proposals(person(), job)).toBe('101 · 1111 (p)');
    expect(text(person(), job)).toMatch(/Anspruch auf 6\.933,33 € im Monat, .*„9/);
  });
});

describe('a one-off payment in a month outside the job', () => {
  const HINT = 'einmalzahlungAusserhalb';
  const saison = (more: Answers) =>
    employer({ agMonatsentgelt: '1980.00', ...bis('2026-09-30'), ...more });

  it('is named, because the proposal counts it', () => {
    const job = saison(einmalig('600.00', '12'));
    expect(all(person(), job)).toBe('101 · 1111 · 0');
    expect(hints(person(), job)).toContain(HINT);
    expect(detail(person(), job, HINT)).toBe(
      'Zahlung im Dezember; Beschäftigung vom 01.03.2026 bis zum 30.09.2026.',
    );
    expect(hints(person(), saison(einmalig('600.00', '02')))).toContain(HINT);
  });

  it.each<[string, Answers]>([
    ['the last month', saison(einmalig('600.00', '09'))],
    ['the first month', saison(einmalig('600.00', '03'))],
    ['no entitlement', saison(einmalig('600.00', '12', false))],
    ['no end', employer(einmalig('600.00', '12'))],
    ['a year', employer({ ...bis('2027-02-28'), ...einmalig('600.00', '12') })],
    [
      'the next calendar year',
      employer({
        agBeschaeftigungsbeginn: '2026-11-01',
        ...bis('2027-06-30'),
        ...einmalig('600.00', '06'),
      }),
    ],
  ])('not for %s', (_name, job) => {
    expect(hints(person(), job)).not.toContain(HINT);
  });

  it('also by the end of an internship', () => {
    const job = praktikum({ agPraktikumBis: '2026-08-31', ...einmalig('600.00', '11') });
    expect(hints(student(), job)).toContain(HINT);
  });
});

describe('a fixed term whose working days nobody asked for', () => {
  const HINT = 'arbeitstageNichtBekannt';
  const abruf = { agArbeitszeitmodell: 'abruf', agAbrufWochenstunden: '18.00' };
  const anderes = { agArbeitszeitmodell: 'anderes', agArbeitszeitAnderes: 'nach Bedarf' };

  it.each<[string, Answers]>([
    ['on call', abruf],
    ['another model', anderes],
  ])('%s: names 110', (_name, zeit) => {
    const job = employer({ ...bis('2026-08-31'), ...zeit });
    expect(proposals(person(), job)).toBe('101 · 1111');
    expect(hints(person(), job)).toContain(HINT);
    expect(hints(student(), werkstudent({ ...bis('2026-08-31'), ...zeit }))).toContain(HINT);
    expect(hints(student(), praktikum({ agPraktikumBis: '2026-08-31', ...zeit }))).toContain(
      `${HINT}Praktikum`,
    );
  });

  it.each<[string, Answers, Answers]>([
    ['known days', person(), employer({ ...bis('2026-08-31'), agArbeitstageProWoche: '3' })],
    ['more than a year', person(), employer({ ...bis('2027-08-31'), ...abruf })],
    ['at most three months, named as such', person(), employer({ ...bis('2026-05-31'), ...abruf })],
    ['no end', person(), employer(abruf)],
    [
      'someone berufsmäßig',
      person({ status: 'arbeitslos', leistungArbeitslos: 'keine' }),
      employer({ ...bis('2026-08-31'), ...abruf }),
    ],
  ])('not for %s', (_name, p, job) => {
    expect(hints(p, job)).not.toContain(HINT);
  });
});
