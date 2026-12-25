// Runs before every unit test file (vite.config.ts): what would pass without checking anything is
// red. A test without an assertion is caught by `expect.requireAssertions` there, a table without
// rows here: `it.each([])` leaves no test behind and so says nothing.
//
// NETZ=weit also refuses `expect(list.filter(bad)).toEqual([])` where the list was empty from the
// start, as far as the test itself seeks it (slower: it watches the list functions). Not every find is
// a fault; a person decides. (2026-12-25, 88 files run: 7 places, none a fault.)
import { chai, it } from 'vitest';
import { strictTable, type Table } from './strictTable';

const globals = globalThis as unknown as Record<
  'it' | 'test' | 'describe',
  Record<'each' | 'for', Table>
>;

for (const name of ['it', 'test', 'describe'] as const) {
  for (const kind of ['each', 'for'] as const) {
    globals[name][kind] = strictTable(globals[name][kind].bind(globals[name]), (title, run) => {
      it(title, run);
    });
  }
}

if (process.env.NETZ === 'weit') {
  /** Lists a test made from an empty one by filter, flatMap or map; the app's own are its business. */
  const fromNothing = new WeakSet<object>();
  const known = new WeakSet<object>();
  for (const name of ['filter', 'flatMap', 'map'] as const) {
    const original = Array.prototype[name] as (...args: unknown[]) => unknown[];
    Object.defineProperty(Array.prototype, name, {
      configurable: true,
      writable: true,
      value(this: unknown[], ...args: unknown[]) {
        const result = original.apply(this, args);
        // A list that is itself a result stands for the list it was made from.
        const empty = known.has(this)
          ? fromNothing.has(this)
          : // `map` seeks nothing: the empty list itself is the statement.
            this.length === 0 && name !== 'map';
        if (empty) {
          const caller = new Error().stack?.split('\n')[2] ?? '';
          if (caller.includes('.test.ts')) fromNothing.add(result);
        }
        known.add(result);
        return result;
      },
    });
  }
  chai.use((_chai, { overwriteMethod, flag }) => {
    for (const name of ['toEqual', 'toStrictEqual']) {
      overwriteMethod(chai.Assertion.prototype, name, (original: (...args: unknown[]) => void) => {
        return function (this: object, ...args: unknown[]) {
          const actual: unknown = flag(this, 'object');
          const [wanted] = args;
          if (
            Array.isArray(wanted) &&
            wanted.length === 0 &&
            typeof actual === 'object' &&
            actual !== null &&
            fromNothing.has(actual)
          ) {
            throw new Error('Compared with [], but the list was empty before anything was sought.');
          }
          original.apply(this, args);
        };
      });
    }
  });
}
