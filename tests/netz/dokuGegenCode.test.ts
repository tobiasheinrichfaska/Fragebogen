import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { HINT_TESTS } from '../../src/logic/hints';
import { assertingHelpers, emptyTests, tableTests } from './leereTests';
import { listTests, runWithoutAssertion } from './lauf';
import { isShown, pressed, quotes, shownBy } from './zitate';
import { hintProblems, mentions, payProblems } from './hintDoku';
import { claims, FORM_NAMES, listedDrafts, listedPublished, versionsOf } from './fassungen';
import { current, directoryRows, missing, uncovered } from './verzeichnis';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const WIDE = process.env.NETZ === 'weit';
/** Slow to run: their tests that assert in a branch or loop are run with NETZ=weit only. */
const SLOW = new Set([
  'tests/forms/svRegeln140.test.ts',
  'tests/forms/svRegeln140Rangfolge.test.ts',
  'tests/forms/svRegeln140Zeiten.test.ts',
  'tests/testbereich/startPoints.test.ts',
  'tests/forms/exportLocal.test.ts',
  'src/io/qr.test.ts',
  'tests/io/pdf.test.ts',
]);
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

const plain = (html: string) =>
  html
    .replace(/<code>(.*?)<\/code>/g, '`$1`')
    .replace(/<[^>]+>/g, '')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');

describe('hint tests: the documents say what the code takes', () => {
  const dataModel = read('docs/data-model.html');
  const table = dataModel.slice(
    dataModel.lastIndexOf('<tr', dataModel.indexOf('<code>HINT_TESTS</code></td>')),
  );
  const sections = {
    'docs/data-model.html': table
      .slice(0, table.indexOf('</table>'))
      .split('</tr>')
      .map((row) => plain(row.replace(/^[\s\S]*?<td[^>]*>/, '')))
      .join('\n'),
    'docs/ki-anleitung-formulare.md': (() => {
      const guide = read('docs/ki-anleitung-formulare.md');
      return guide
        .slice(guide.indexOf('Die Prüfungen mit ihren'), guide.indexOf('## Regeln, die die App'))
        .replace(/\s+/g, ' ');
    })(),
  };

  it.each(Object.entries(sections))('%s', (_file, section) => {
    // The section was found and read (a moved heading must not turn this into an empty check).
    expect(mentions(section, HINT_TESTS).length).toBeGreaterThan(40);
    expect([...hintProblems(section, HINT_TESTS), ...payProblems(section, HINT_TESTS)]).toEqual([]);
  });
});

const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);

describe('CLAUDE.md, directory table', () => {
  const rows = directoryRows(read('CLAUDE.md'));

  it('names only files and folders that exist', () => {
    expect(rows.length).toBeGreaterThan(200);
    expect(missing(rows, tracked)).toEqual([]);
  });

  it('has a row for every source and test file', () => {
    expect(tracked.length).toBeGreaterThan(300);
    expect(uncovered(rows, tracked)).toEqual([]);
  });
});

describe('versions the documents name', () => {
  const published = versionsOf(tracked, 'forms');
  const drafts = versionsOf(tracked, 'form-drafts');
  const all = (versions: typeof published) =>
    [...versions].flatMap(([id, list]) => list.map((v) => `${id} ${v}`)).sort();
  const rows = directoryRows(read('CLAUDE.md'));
  const row = (name: string) => rows.find((r) => r.subjects[0] === name)?.text ?? '';

  it('the row of forms/ lists exactly the published versions', () => {
    expect(published.size).toBeGreaterThan(3);
    expect([...new Set(listedPublished(row('forms/')))].sort()).toEqual(all(published));
  });

  it('the row of form-drafts/ lists exactly the drafts', () => {
    expect(drafts.size).toBeGreaterThan(3);
    expect(listedDrafts(row('form-drafts/')).sort()).toEqual(all(drafts));
  });

  it.each(['CLAUDE.md', 'README.md', 'forms/README.md', 'form-drafts/README.md'])(
    '%s calls no version published, draft or newest that is not',
    (file) => {
      const paragraphs =
        file === 'CLAUDE.md'
          ? rows.map((r) => r.text)
          : current(`${read(file)}\n## Status / next step`).split(/\n\n|\n(?=[-|])/);
      expect(paragraphs.length).toBeGreaterThan(2);
      expect(paragraphs.flatMap((text) => claims(text, published, drafts))).toEqual([]);
    },
  );

  it.each(['forms/README.md', 'form-drafts/README.md'])(
    '%s names only files that exist',
    (file) => {
      const folder = file.split('/')[0] ?? '';
      const named = [...read(file).matchAll(/`([a-z-]+)\/(\d+\.\d+\.\d+)\.json`/g)];
      for (const [, id = '', version = ''] of named) {
        expect(tracked).toContain(`${folder}/${id}/${version}.json`);
      }
    },
  );

  it('README.md names the app version and every published form', () => {
    const readme = read('README.md');
    const version = (JSON.parse(read('package.json')) as { version: string }).version;
    expect(/App-Version (\d+\.\d+\.\d+)/.exec(readme)?.[1]).toBe(version);
    const used = /Veröffentlicht und genutzt[\s\S]*?\n\n/.exec(readme)?.[0].replace(/\n> /g, ' ');
    // The Sofortmeldung carries another title than its id.
    expect([...published.keys()].filter((id) => !FORM_NAMES[id]?.test(used ?? ''))).toEqual([]);
  });
});

/** Quoted, but a text of another program or of no button at all. */
const NOT_OF_THE_APP: Readonly<Record<string, string>> = {
  'kein automatischer Test': 'a note inside FEATURES_REQUIRED',
  'Offline & privacy': 'a heading of FEATURES_REQUIRED',
  Zweigregel: 'the job of the GitHub workflow',
  'Monat Jahr ›': 'the date wheel of iOS',
  Registrieren: 'the login page of the test zone (repository Testumgebung)',
  'Zurück zur App': 'the login page of the test zone (repository Testumgebung)',
  'Zum Home-Bildschirm': 'the share menu of iOS',
  Hinzufügen: 'the share menu of iOS',
  'App installieren': 'the menu of Chrome on Android',
  'Konformität mit PDF/A-2u prüfen': 'Acrobat',
  'Microsoft Print to PDF': 'the printer of Windows',
  'Fassung mit Entwürfen': 'what the manual tests call a build, no text to press',
};

describe('texts the documents quote are texts the app shows', () => {
  const shown = shownBy(
    tracked
      .filter(
        (path) =>
          /^(src|testrahmen|hilfe|forms|form-drafts)\/.*\.(ts|tsx|js|json)$/.test(path) &&
          !/\.test\.|^src\/logic\/manualTests/.test(path),
      )
      .map(read)
      // The buttons of the test page that open a prepared state are named by the tests themselves.
      .concat(
        tracked
          .filter((path) => /^manual_tests\/.*\.md$/.test(path))
          .flatMap((path) =>
            [...read(path).matchAll(/\[([^\]]+)\]\(start:/g)].map((m) => m[1] ?? ''),
          ),
      ),
  );
  const documents = [
    'FEATURES_REQUIRED.md',
    ...tracked.filter((path) => /^manual_tests\/.*\.md$/.test(path)),
  ];

  it.each(documents)('%s', (file) => {
    const wanted = file === 'FEATURES_REQUIRED.md' ? () => true : pressed;
    const unknown = quotes(read(file), wanted, file === 'FEATURES_REQUIRED.md')
      .filter((q) => !(q.text in NOT_OF_THE_APP) && !isShown(q.text, shown))
      .map((q) => `${file}:${String(q.line)} „${q.text}“`);
    expect(unknown).toEqual([]);
  });

  it('reads quotes at all', () => {
    const found = documents.flatMap((file) => quotes(read(file), () => true));
    expect(found.length).toBeGreaterThan(200);
    expect(documents.flatMap((file) => quotes(read(file), pressed)).length).toBeGreaterThan(80);
  });
});

describe('tests assert what their title says', () => {
  const sources = tracked
    .filter(
      (path) => /^(tests|src|deploy)\/.*\.tsx?$/.test(path) && !path.startsWith('tests/netz/'),
    )
    .map((path) => ({ path, text: read(path) }));
  const specs = sources.filter(({ path }) => /\.(test|spec)\.ts$/.test(path));
  const inTests = sources.filter(({ path }) => path.startsWith('tests/') || /\.test\./.test(path));
  const helpers = assertingHelpers(inTests);
  const sure = assertingHelpers(inTests, true);
  const found = specs.flatMap((source) => emptyTests(source, helpers, sure));
  const named = (f: { path: string; line: number; title: string }) =>
    `${f.path}:${String(f.line)} ${f.title}`;

  it('no test is written without an assertion, no table is written empty', () => {
    expect(specs.length).toBeGreaterThan(150);
    expect(found.filter((f) => f.why !== 'open').map((f) => `${named(f)}: ${f.why}`)).toEqual([]);
  });

  // Where an assertion stands in a branch or a loop, only a run shows whether it is reached. The end
  // to end specs need browsers and are not run here.
  it('every unit test that asserts only in a branch or loop does assert when it runs', () => {
    const open = found.filter((f) => f.why === 'open' && f.path.endsWith('.test.ts'));
    expect(open.length).toBeGreaterThan(20);
    const at = (f: { path: string; line: number }) => `${f.path}:${String(f.line)}`;
    const now = open.filter((f) => WIDE || !SLOW.has(f.path));
    expect(
      runWithoutAssertion(ROOT, now.map(at), new Set(open.filter((f) => f.computed).map(at))),
    ).toEqual([]);
  }, 180_000);

  describe.runIf(WIDE)('NETZ=weit: every unit test, run', () => {
    const units = specs.map(({ path }) => path).filter((path) => path.endsWith('.test.ts'));

    it('asserts something', () => {
      const [part = 1, parts = 1] = (process.env.NETZ_TEIL ?? '1/1').split('/').map(Number);
      const files = units.filter((_path, i) => i % parts === part - 1);
      expect(files.length).toBeGreaterThan(0);
      const computed = specs
        .flatMap((source) => emptyTests(source, helpers, sure))
        .filter((f) => f.computed)
        .map((f) => `${f.path}:${String(f.line)}`);
      expect(runWithoutAssertion(ROOT, files, new Set(computed))).toEqual([]);
    }, 900_000);

    it('every table of a table-driven test has rows', () => {
      const listed = listTests(ROOT);
      expect(listed.size).toBeGreaterThan(2000);
      const empty = sources
        .filter(({ path }) => units.includes(path))
        .flatMap((source) =>
          tableTests(source)
            .map((t) => ({ path: source.path, ...t }))
            .filter((t) => !listed.has(`${t.path}:${String(t.line)}`)),
        );
      expect(empty.map(named)).toEqual([]);
    }, 300_000);
  });
});
