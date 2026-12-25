// What the net of crafted files measures with: the parts of a wide run, how fast this machine is, and
// the size and time of a file. Shared by manipulierteDateien.test.ts and verbundeneTeile.ts.
import { canonicalHash } from '../../src/logic/hash';
import { BUDGET_MS, Watch, type Problem } from './durchlauf';

export const WIDE = process.env.NETZ === 'weit';
export const [PART = 1, PARTS = 1] = (process.env.NETZ_TEIL ?? '1/1').split('/').map(Number);
/** The cases of this run: all of them, or in a wide run those of this part. */
export const inPart = <T>(cases: readonly T[]): T[] =>
  WIDE ? cases.filter((_, i) => i % PARTS === PART - 1) : [...cases];

/**
 * How much slower this machine is than the one the limits were set on (a fixed piece of work, best of
 * three): a slow CI runner gets more time, a slow app does not.
 */
export const SLOWNESS = (() => {
  const text = JSON.stringify(Array.from({ length: 20_000 }, (_, i) => ({ id: `z${i}`, i })));
  const once = () => {
    const used = process.cpuUsage();
    for (let i = 0; i < 4; i += 1) canonicalHash(JSON.parse(text));
    const { user, system } = process.cpuUsage(used);
    return (user + system) / 1000;
  };
  return Math.min(4, Math.max(1, Math.min(once(), once(), once()) / 200));
})();

/**
 * The files of the normal run are an eighth of the import limit and get half of the time: one that
 * needs more grows faster than its size, or is slow even so. The wide run goes up to the limit.
 */
export const SIZE = WIDE ? 1_900_000 : 250_000;
export const LIMIT_MS = BUDGET_MS * (WIDE ? 1 : 0.5) * SLOWNESS;
export const watch = () => new Watch(LIMIT_MS);
export const lines = (problems: readonly Problem[]) => problems.map((p) => `${p.step}: ${p.what}`);
export const TIMEOUT = 300_000;
