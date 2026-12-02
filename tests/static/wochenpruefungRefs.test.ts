// docs/wochenpruefung.md is the checklist of the weekly scheduled task. It names files, folders and
// identifiers in backticks; a check that points to a renamed or removed thing silently checks
// nothing. Every such reference that is to exist in this repo must resolve (2026-12-02). What
// lives elsewhere (the private repos, git commands, a Docker image) is listed in EXTERNAL; a
// backtick text that is neither resolvable nor listed fails, so a new kind of reference is decided
// on purpose.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const doc = readFileSync(join(ROOT, 'docs', 'wochenpruefung.md'), 'utf8');

/** Named in the checklist, but not part of this repository (or no file at all). */
const EXTERNAL = new Set([
  'aufgaben/wochenpruefung.md', // private repo Pruefvorgaenge
  'tobiasheinrichfaska/Pruefvorgaenge', // GitHub repository
  'Fragebogen-privat', // private companion repo
  'verapdf/cli', // Docker image, named in .github/workflows/tests.yml
  'main', // git branch
]);
/** Identifiers whose definition is looked up in one file, not anywhere in the sources. */
const DEFINED_IN: Readonly<Record<string, string>> = {
  "'2027'": 'src/logic/data/rechengroessen.ts',
};

const references = [...doc.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '');
const unique = [...new Set(references)];

const looksLikePath = (text: string) =>
  /^[\w.@-]+(\/[\w.@-]+)*\/?$/.test(text) && (text.includes('/') || /\.\w+$/.test(text));
const looksLikeIdentifier = (text: string) => /^'?[A-Za-z0-9_]+'?$/.test(text);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (['node_modules', 'dist', 'dist-test', '.git', '.tmp'].includes(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|json|md|yml)$/.test(name) ? [path] : [];
  });
}

const kinds = unique.map((text) => {
  if (EXTERNAL.has(text)) return { text, kind: 'external' as const };
  if (/^(npx|npm) /.test(text)) return { text, kind: 'command' as const };
  if (text.startsWith('git ')) return { text, kind: 'external' as const };
  if (looksLikePath(text)) return { text, kind: 'path' as const };
  if (looksLikeIdentifier(text)) return { text, kind: 'identifier' as const };
  return { text, kind: 'unknown' as const };
});

describe('docs/wochenpruefung.md: what it names exists', () => {
  it('names references of every kind it is checked for', () => {
    expect(kinds.filter((k) => k.kind === 'path').length).toBeGreaterThanOrEqual(10);
    expect(kinds.filter((k) => k.kind === 'identifier').length).toBeGreaterThanOrEqual(3);
  });

  it('has no backtick text that is neither resolvable nor listed as external', () => {
    expect(kinds.filter((k) => k.kind === 'unknown').map((k) => k.text)).toEqual([]);
  });

  it.each(kinds.filter((k) => k.kind === 'path').map((k) => k.text))(
    'path %s exists in the repository',
    (path) => {
      expect(existsSync(join(ROOT, path))).toBe(true);
    },
  );

  it.each(
    kinds
      .filter((k) => k.kind === 'command')
      .flatMap((k) =>
        k.text
          .split(/\s+/)
          .filter((word) => looksLikePath(word) && word.includes('/'))
          .map((word) => [k.text, word] as const),
      ),
  )('command %s: file %s exists', (_command, path) => {
    expect(existsSync(join(ROOT, path))).toBe(true);
  });

  it.each(kinds.filter((k) => k.kind === 'identifier').map((k) => k.text))(
    'identifier %s is defined in the sources',
    (text) => {
      const only = DEFINED_IN[text];
      const files = only
        ? [join(ROOT, only)]
        : ['src', 'tests', 'forms'].flatMap((dir) => sourceFiles(join(ROOT, dir)));
      expect(files.some((file) => readFileSync(file, 'utf8').includes(text))).toBe(true);
    },
  );
});
