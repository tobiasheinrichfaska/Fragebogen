// docs/data-model.html is the reference for the data model: its table of named hint tests is meant to
// be complete, but 26 of them had gone missing (audit 2026-12-25).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HINT_TESTS } from '../../src/logic/hints';

const doc = readFileSync(
  fileURLToPath(new URL('../../docs/data-model.html', import.meta.url)),
  'utf8',
);

describe('docs/data-model.html', () => {
  it('names every hint test', () => {
    const missing = Object.keys(HINT_TESTS).filter((name) => !doc.includes(`<code>${name}</code>`));
    expect(missing).toEqual([]);
  });
});
