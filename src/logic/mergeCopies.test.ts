// Two copies of one sealed version whose seal fits both although an answer differs (audit 2026-12-26):
// a value is bound to its seal by a 64-bit digest only, so a signer working outside the app can prepare
// such a pair. The digests of the two names below are made equal here instead of being searched for.
import {
  beispielRegistry,
  newVersion,
  personSigned,
  withEmployer,
} from '../../tests/support/sample';
import { mergeSources } from './merge';
import type { Questionnaire } from './model';
import { verifyQuestionnaire } from './verify';

const twin = vi.hoisted(() => ({ of: 'Musterfrau', name: 'Zwillingsname' }));
vi.mock('./hash', async (importOriginal) => {
  const real = await importOriginal<typeof import('./hash')>();
  return {
    ...real,
    canonicalHash: (value: unknown) =>
      typeof value === 'object' && value !== null && 'v' in value && value.v === twin.name
        ? real.canonicalHash({ ...value, v: twin.of })
        : real.canonicalHash(value),
  };
});

const registry = beispielRegistry();
const sha = (digit: string) => digit.repeat(64);
const file = (questionnaire: Questionnaire, digit: string) => ({
  questionnaire,
  fileSha256: sha(digit),
});
/** The same file with the other name in every version of the person's part. */
function withTwin(q: Questionnaire): Questionnaire {
  const copy = structuredClone(q);
  for (const part of copy.parts['person'] ?? []) {
    expect(part.data['nachname']).toBe(twin.of);
    part.data['nachname'] = twin.name;
  }
  return copy;
}
const merge = (...sources: ReturnType<typeof file>[]) => {
  const { groups } = mergeSources(sources, { registry });
  const [group] = groups;
  if (!group || groups.length > 1) throw new Error('not one group');
  return group;
};

it('names copies whose answers differ under the same seal, and picks none', () => {
  const signed = personSigned();
  const other = withTwin(signed);
  expect(verifyQuestionnaire(other, { registry })).toEqual(
    verifyQuestionnaire(signed, { registry }),
  );
  for (const order of [
    [file(signed, '1'), file(withEmployer(other), '2')],
    [file(withEmployer(other), '2'), file(signed, '1')],
  ]) {
    const group = merge(...order);
    expect(group.questionnaire).toBeUndefined();
    expect(group.conflicts).toHaveLength(1);
    const [conflict] = group.conflicts;
    expect(conflict).toMatchObject({ code: 'copiesDiffer', role: 'person' });
    expect(conflict?.candidates.map((c) => c.sources)).toEqual(
      expect.arrayContaining([[sha('1')], [sha('2')]]),
    );
    expect(conflict?.comparison.map((row) => [row.fieldId, [...row.values].sort()])).toEqual([
      ['nachname', [twin.of, twin.name]],
    ]);
    expect(group.notes.map((n) => n.code)).not.toContain('duplicateCollapsed');
  }
});

it('names them in an older version of the chain too', () => {
  const both = newVersion();
  const first = structuredClone(both);
  first.parts = { person: (both.parts['person'] ?? []).slice(0, 1) };
  const group = merge(file(both, '1'), file(withTwin(first), '2'));
  expect(group.conflicts.map((c) => c.code)).toEqual(['copiesDiffer']);
});

it('still collapses equal copies with a note', () => {
  const group = merge(file(personSigned(), '1'), file(withEmployer(personSigned()), '2'));
  expect(group.conflicts).toEqual([]);
  expect(group.notes.map((n) => n.code)).toEqual(['duplicateCollapsed']);
});
