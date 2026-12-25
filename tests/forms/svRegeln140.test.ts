// Personalfragebogen 1.4.0: two named tests of the SV rules called directly, with values no answer of the
// form reaches in one go. The proposals and hints of 1.4.0 against 1.3.0 are cases of the collection:
// tests/faelle/personalfragebogen/ (krankenversicherung-schluessel, ausbildungsverguetung,
// werkstudentenregel, regelaltersgrenze, altersrente-und-pension, vorruhestandsgeld,
// jahresarbeitsentgeltgrenze, schulbesuch, arbeitslosengeld). Not legal advice.
import { HINT_TESTS } from '../../src/logic/hints';

describe('the JAEG reached by one job or only by several', () => {
  /** Pay here and in the other job; privately insured, 31.12.2026 as given. */
  const run = (fn: string, own: string, other: string, on: string, y2026 = 'unbekannt') =>
    HINT_TESTS[fn]?.run([
      own,
      null,
      [other],
      [],
      [],
      'nein',
      on,
      ['svpflichtig'],
      ['2025-01-01'],
      'keine',
      [],
      [],
      y2026,
    ]);
  const both = (own: string, other: string, on = '2027-01-01', y2026?: string) =>
    ['einzelnUeber', 'nurZusammenUeber'].map(
      (fn) => run(`${fn}MassgeblicherJahresarbeitsentgeltgrenze`, own, other, on, y2026)?.holds,
    );

  it('never holds both ways, and neither below the limit', () => {
    expect(both('3000.00', '3000.00')).toEqual([false, false]);
    expect(both('5000.00', '3000.00')).toEqual([false, true]);
    expect(both('7100.00', '3000.00')).toEqual([true, false]);
    expect(both('3000.00', '7100.00')).toEqual([true, false]);
  });

  it('leaves one job between the limit of § 6 Abs. 8 SGB V and the general one open', () => {
    // 6.800 € a month: 81.600 € a year, between 80.550 € and 84.150 € (2027).
    expect(both('6800.00', '1000.00')).toEqual([true, false]);
    const open = run(
      'einzelnUeberMassgeblicherJahresarbeitsentgeltgrenze',
      '6800.00',
      '1000.00',
      '2027-01-01',
    );
    expect(open?.uncertain).toBe(true);
    expect(open?.detail.join(' ')).toContain('§ 6 Abs. 8 SGB V');
    expect(both('6800.00', '1000.00', '2027-01-01', 'nein')).toEqual([false, true]);
    expect(both('6800.00', '1000.00', '2027-01-01', 'ja')).toEqual([true, false]);
  });

  it('asks for a check in a year without Rechengrößen', () => {
    expect(both('5000.00', '3000.00', '2031-01-01')).toEqual([true, false]);
    const unknown = run(
      'einzelnUeberMassgeblicherJahresarbeitsentgeltgrenze',
      '5000.00',
      '3000.00',
      '2031-01-01',
    );
    expect(unknown?.uncertain).toBe(true);
  });
});

describe('mehrAls26WochenUeber20Stunden', () => {
  const run = (
    spans: [string, string, string | null][],
    start: string,
    end: string | null,
    own: [string | null, string | null] = ['vollzeit', null],
  ) =>
    HINT_TESTS.mehrAls26WochenUeber20Stunden?.run([
      spans.map(([von]) => von),
      spans.map(([, bis]) => bis),
      spans.map(([, , hours]) => hours),
      start,
      end,
      ...own,
    ]);
  const days = (outcome: ReturnType<typeof run>) =>
    Number(/Zusammen (\d+)/.exec(outcome?.detail[0] ?? '')?.[1]);

  it('counts example 3 of the Rundschreiben: 01.07.–30.09. and 01.03.–15.06.', () => {
    const outcome = run(
      [
        ['2025-11-01', '2025-12-31', '18'],
        ['2025-07-01', '2025-09-30', '25'],
      ],
      '2026-03-01',
      '2026-06-15',
      ['teilzeit', '25'],
    );
    expect(days(outcome)).toBe(92 + 107);
    expect(outcome).toMatchObject({ holds: true, uncertain: true });
  });

  it('holds from the 183rd day on, counts overlaps once and only the last year', () => {
    expect(run([['2026-01-01', '2026-06-30', '25']], '2026-07-01', '2026-07-01')?.holds).toBe(
      false,
    );
    expect(run([['2026-01-01', '2026-06-30', '25']], '2026-07-01', '2026-07-02')?.holds).toBe(true);
    const overlapping = run(
      [
        ['2026-01-01', '2026-03-31', '25'],
        ['2026-02-01', '2026-03-31', '30'],
      ],
      '2026-03-01',
      '2026-04-30',
    );
    expect(days(overlapping)).toBe(120);
    expect(days(run([['2025-01-01', '2025-07-31', '25']], '2026-07-31', '2026-07-31'))).toBe(1);
    expect(days(run([['2025-01-01', '2025-08-01', '25']], '2026-07-31', '2026-07-31'))).toBe(2);
  });

  it('says nothing without an end and does not hold for a job of at most 20 hours', () => {
    expect(run([], '2026-07-01', null)).toBeUndefined();
    const long: [string, string, string][] = [['2025-08-01', '2026-06-30', '25']];
    expect(run(long, '2026-07-01', '2026-07-31', ['teilzeit', null])?.holds).toBe(false);
    expect(run(long, '2026-07-01', '2026-07-31', ['vollzeit', '20'])?.holds).toBe(false);
  });
});
