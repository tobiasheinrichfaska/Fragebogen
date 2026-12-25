// A broken private file stops the build without a word of its content (the CI log is public).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { pathToFileURL } from 'node:url';
import { privateIssues, readPrivateJson } from './privateJson';

const NAME = 'config/kanzlei.local.json';
let dir = '';
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'privat-'))));
afterEach(() => rmSync(dir, { recursive: true }));

function written(text: string): URL {
  const path = join(dir, 'x.json');
  writeFileSync(path, text);
  return pathToFileURL(path);
}

it('reads a valid file', () => {
  expect(readPrivateJson(written('{"a": 1}'), NAME)).toEqual({ a: 1 });
});

it('names a broken file without quoting it', () => {
  let thrown: unknown;
  try {
    readPrivateJson(written('{ "kanzleiName": Erfundene Kanzlei }'), NAME);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(Error);
  expect((thrown as Error).message).toBe(`${NAME}: kein gültiges JSON`);
  // Everything a tool prints of an error: message, stack, cause and own properties.
  expect(inspect(thrown)).not.toMatch(/Erfundene|kanzleiName/);
});

it('names schema issues only outside the CI', () => {
  const issues = [{ path: '$.records[0].Erfundenes Feld', message: 'unbekannter Schlüssel' }];
  expect(privateIssues(NAME, issues, false)).toContain('Erfundenes Feld');
  expect(privateIssues(NAME, issues, true)).toBe(
    `${NAME}: 1 Fehler – ein Build am eigenen Rechner nennt sie`,
  );
});
