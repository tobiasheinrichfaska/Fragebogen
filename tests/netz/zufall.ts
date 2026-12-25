// Seeded random numbers and the shrinking of a failing walk (tests/netz/zufallslauf.test.ts).

/** One throw after the other; the same seed always gives the same throws. */
export interface Dice {
  /** A whole number from 0 to `below` - 1. */
  int(below: number): number;
  /** True in about `percent` of 100 throws. */
  chance(percent: number): boolean;
  one<T>(items: readonly T[]): T | undefined;
  /** The items in another order. */
  mixed<T>(items: readonly T[]): T[];
}

/** Seed 0 always throws the first item, "no" and the given order: the simplest choice, for shrinking. */
export function dice(seed: number): Dice {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const simple = seed === 0;
  const int = (below: number) => (simple || below <= 1 ? 0 : Math.floor(next() * below));
  return {
    int,
    chance: (percent) => !simple && next() * 100 < percent,
    one: (items) => items[int(items.length)],
    mixed: (items) => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = simple ? i : int(i + 1);
        [copy[i], copy[j]] = [copy[j] as (typeof copy)[number], copy[i] as (typeof copy)[number]];
      }
      return copy;
    },
  };
}

/**
 * The shortest list still failing: leaves out ever smaller stretches, then puts each item into its
 * simplest form. `fails` runs a list; `budget` bounds the runs.
 */
export function shrink<T>(
  items: readonly T[],
  simplest: (item: T) => T[],
  fails: (items: readonly T[]) => boolean,
  budget = 400,
): T[] {
  let best = [...items];
  let left = budget;
  const holds = (candidate: T[]) => {
    if (left <= 0) return false;
    left -= 1;
    return fails(candidate);
  };
  for (let size = Math.ceil(best.length / 2); size >= 1; size = Math.floor(size / 2)) {
    for (let at = 0; at < best.length;) {
      const shorter = [...best.slice(0, at), ...best.slice(at + size)];
      if (holds(shorter)) best = shorter;
      else at += size;
    }
  }
  best.forEach((_, i) => {
    for (const plain of simplest(best[i] as T)) {
      const candidate = best.map((item, j) => (j === i ? plain : item));
      if (holds(candidate)) {
        best = candidate;
        break;
      }
    }
  });
  for (let at = 0; at < best.length;) {
    const shorter = best.filter((_, i) => i !== at);
    if (holds(shorter)) best = shorter;
    else at += 1;
  }
  return best;
}
