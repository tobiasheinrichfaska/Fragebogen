// Personalfragebogen 1.4.0: texts of questions and hints about earlier jobs, jobs at rest, the
// Versorgungswerk and farms, and the named tests behind the proposals on their own (audit of December
// 2026). What the form proposes for whole questionnaires stands in tests/faelle/personalfragebogen/.
// Fictitious values. Not legal advice.
import { HINT_TESTS } from '../../src/logic/hints';
import { fieldsById } from '../../src/logic/form';
import { form } from '../support/svRegeln';

describe('questions of 1.4.0', () => {
  const field = (id: string) => fieldsById(form.definition).get(id);

  it('asks for the year of the start and for this employer too, never for „anderswo“', () => {
    for (const id of ['vorbeschJahr', 'vorbeschaeftigungen']) {
      const { question = '', help = '' } = field(id) ?? {};
      expect(`${question} ${help}`).not.toMatch(/anderswo|in diesem (Kalender)?[jJ]ahr/);
      expect(field(id)?.carryOver).toBe(false);
    }
    expect(field('vorbeschJahr')?.question).toContain('bei diesem Arbeitgeber');
    expect(field('vorbeschaeftigungen')?.help).toContain('Jahreswechsel');
  });

  it('names unpaid leave in the help of the status', () => {
    expect(field('status')?.help).toContain('unbezahltem Urlaub');
  });

  it('takes an exemption for the Versorgungswerk from no other questionnaire', () => {
    expect(field('versorgungswerk')?.carryOver).toBe(false);
  });

  // GfR 2026 B 2.3.3.2: berufsmäßig is only the time before a betriebliche Berufsbildung.
  it('tells training in a company from training at a school or another school', () => {
    const labels = field('planNachSchule')?.options?.map((o) => o.label);
    expect(labels).toContain(
      'Betriebliche Ausbildung (mit Ausbildungsvertrag) oder duales Studium',
    );
    for (const id of ['kurzfristigNachSchule', 'kurzfristigNachSchuleOffen']) {
      const hint = form.definition.checkHints?.find((h) => h.id === id);
      expect(hint?.message, id).toMatch(/betriebliche[rn]? Ausbildung/);
    }
  });

  it('no longer says that Studienbewerber are not asked about Grundsicherungsgeld', () => {
    const because = field('grundsicherung')?.because;
    expect(because).toBeTruthy();
    expect(because).not.toContain('Studienbewerber');
  });

  it('asks for the spouse of the farmer too, who is no relative', () => {
    expect(field('agFamilieLandwirtschaft')?.question).toContain('verheiratet');
  });
});

// The generated catalogue named the pay limit only, although the test holds above it next to a main job.
it('says in the catalogue that a running main occupation lifts the pay limit', () => {
  const exception = 'neben einer laufenden Hauptbeschäftigung';
  for (const name of [
    'kurzfristigGegebenBisGeringfuegigkeitsgrenze',
    'nichtKurzfristigGegebenBisGeringfuegigkeitsgrenze',
    'kurzfristigBefristetBisDreiMonateBisGeringfuegigkeitsgrenze',
  ]) {
    const test = HINT_TESTS[name];
    if (!test) throw new Error(`no test ${name}`);
    const labels = test.args.map((_type, i) => `Feld ${String(i + 1)}`);
    expect(test.describe(labels)).toContain(exception);
    // Versions that hand over no status keep the plain limit.
    expect(test.describe(labels.slice(0, -(test.optional ?? 0)))).not.toContain(exception);
  }
});

describe('named tests of 1.4.0', () => {
  const base = ['500.00', null, null, null, '2026-03-01'];
  const run = (fn: string, arts: string[], pays: string[], ...more: unknown[]) =>
    HINT_TESTS[fn]?.run([
      ...base,
      arts,
      pays,
      arts.map(() => '2025-01-01'),
      null,
      null,
      null,
      ...more,
    ] as never);

  it('leaves the main job at rest out, unless there are two', () => {
    const arts = ['svpflichtig', 'minijob'];
    expect(run('geringfuegigEntlohnt', arts, ['0.00', '100.00'])).toMatchObject({ holds: false });
    // Whether it really rests, only the person knows: always a check (Tobias 2026-12-25).
    for (const pay of ['0.00', '3000.00']) {
      expect(run('geringfuegigEntlohnt', arts, [pay, '100.00'], true)).toMatchObject({
        holds: true,
        uncertain: true,
      });
    }
    expect(
      run('geringfuegigEntlohnt', ['svpflichtig', ...arts], ['0.00', '900.00', '100.00'], true),
    ).toMatchObject({ holds: false, uncertain: true });
  });

  it('counts the job at rest neither in the Übergangsbereich', () => {
    const above = (leave: boolean | null) =>
      HINT_TESTS.imUebergangsbereich?.run([
        '700.00',
        ...base.slice(1),
        ['svpflichtig'],
        ['3000.00'],
        ['2025-01-01'],
        null,
        null,
        null,
        leave,
      ] as never);
    expect(above(null)).toMatchObject({ holds: false });
    expect(above(true)).toMatchObject({ holds: true, uncertain: true });
  });

  it('tells an exempt other Minijob from none', () => {
    const fn = 'geringfuegigEntlohntNebenBefreitemMinijob';
    expect(run(fn, ['minijob'], ['100.00'], null, ['ja'])).toMatchObject({ holds: true });
    expect(run(fn, ['minijob'], ['100.00'], null, ['nein'])).toMatchObject({ holds: false });
    expect(run(fn, ['minijob'], ['200.00'], null, ['ja'])).toMatchObject({ holds: false });
    expect(run(fn, ['svpflichtig'], ['100.00'], null, ['ja'])).toMatchObject({ holds: false });
    const none = 'geringfuegigEntlohntOhneAnderenMinijob';
    expect(run(none, [], [], null, [])).toMatchObject({ holds: true });
    expect(run(none, ['minijob'], ['100.00'], null, ['ja'])).toMatchObject({ holds: false });
  });
});
