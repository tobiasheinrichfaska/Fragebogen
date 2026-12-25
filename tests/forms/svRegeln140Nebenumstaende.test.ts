// Personalfragebogen draft 1.4.0 (audit 2026-12-25): the middle of an Altersteilzeit and the help on a
// main job at rest. The cases with their proposals lie in tests/faelle/personalfragebogen/.
import { fieldsById } from '../../src/logic/form';
import { HINT_TESTS } from '../../src/logic/hints';
import { form } from '../support/svRegeln';

it('finds the middle of an Altersteilzeit in whole months, whatever their lengths', () => {
  const run = (on: string, from: string, until: string) =>
    HINT_TESTS.abMitteDesZeitraums?.run([on, from, until]);
  expect(run('2026-07-01', '2025-01-01', '2027-12-31')?.holds).toBe(true);
  expect(run('2026-06-30', '2025-01-01', '2027-12-31')?.holds).toBe(false);
  expect(run('2026-02-15', '2026-01-01', '2026-03-31')?.holds).toBe(false);
  expect(run('2026-02-16', '2026-01-01', '2026-03-31')?.holds).toBe(true);
  expect(run('2028-01-01', '2025-01-01', '2027-12-31')?.holds).toBe(false);
  expect(run('2026-01-01', '2025-01-01', '2024-12-31')).toBeUndefined();
});

it('says how a main job at rest is entered', () => {
  expect(fieldsById(form.definition).get('weitereJobs')?.help).toMatch(/die ruht .* mit 0 €/);
});
