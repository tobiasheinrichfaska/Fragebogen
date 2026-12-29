import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { HINT_TESTS } from '../../src/logic/hints';
import { assertingHelpers, bareExpects, computedLoops, emptyTests } from './leereTests';
import { isShown, pressed, quotes, shownBy, textsOfCode, textsOfJson } from './zitate';
import { hintProblems, mentions, payProblems, withSignatures } from './hintDoku';
import { claims, FORM_NAMES, listedDrafts, listedPublished, versionsOf } from './fassungen';
import { strictTable } from '../support/strictTable';
import { directoryRows, finder, isRepositoryPath, missing, uncovered } from './verzeichnis';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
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
        .slice(
          guide.indexOf('Die Prüfungen mit ihren'),
          guide.indexOf('## Argumente der Prüfungen'),
        )
        .replace(/\s+/g, ' ');
    })(),
  };

  it.each(Object.entries(sections))('%s', (_file, section) => {
    // The section was found and read (a moved heading must not turn this into an empty check).
    expect(mentions(section, HINT_TESTS).length).toBeGreaterThan(40);
    expect([...hintProblems(section, HINT_TESTS), ...payProblems(section, HINT_TESTS)]).toEqual([]);
  });

  // The prose shows only some of the changes; this list every one. `npm run catalogue` rewrites it.
  it('the guide lists the arguments of every test exactly', async () => {
    const guide = read('docs/ki-anleitung-formulare.md');
    await expect(withSignatures(guide, HINT_TESTS)).toMatchFileSnapshot(
      '../../docs/ki-anleitung-formulare.md',
    );
  });
});

// An example path without a page leads a form author to a link into the void (audit 2026-12-26).
it.each([
  'CLAUDE.md',
  'docs/data-model.html',
  'docs/ki-anleitung-formulare.md',
  'src/logic/model.ts',
])('every example path of a help page in %s has its page', (file) => {
  const text = plain(read(file)).replace(/\s+(?:\* )?/g, ' ');
  const paths = [...text.matchAll(/`explainer(?:Base)?`.{0,120}?(?:e\.g\.|z\. B\.) `([^`]+)`/g)];
  expect(paths.length).toBeGreaterThan(0);
  const pages = tracked.flatMap((name) => /^hilfe\/seiten\/(.+)\.json$/.exec(name)?.[1] ?? []);
  expect(paths.map(([, path = '']) => path).filter((path) => !pages.includes(path))).toEqual([]);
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
    expect(listedDrafts(row('form-drafts/')).sort()).toEqual(all(drafts));
  });

  it('the documents call no version published, draft or newest that is not', () => {
    const claude = read('CLAUDE.md');
    const limits = claude.slice(
      claude.indexOf('## Known Limitations'),
      claude.indexOf('## Status / next step'),
    );
    const others = [
      'README.md',
      'FEATURES_REQUIRED.md',
      'forms/README.md',
      'form-drafts/README.md',
    ];
    const paragraphs = [
      ...rows.map((r) => r.text),
      ...[limits, ...others.map(read)].flatMap((text) => text.split(/\n\n|\n(?=[-|])/)),
    ];
    const found = paragraphs.map((text) => claims(text, published, drafts));
    expect(found.reduce((sum, { read: n }) => sum + n, 0)).toBeGreaterThan(10);
    expect(found.flatMap(({ wrong }) => wrong)).toEqual([]);
  });

  // The usual wordings, each with a version that is not what it is called.
  it.each([
    'Sofortmeldung 9.9.9 is published',
    'Die Sofortmeldung 9.9.9 ist veröffentlicht',
    'Sofortmeldung **9.9.9** in production since 2026',
    'Sofortmeldung 9.9.9 (production, for all)',
    'published as 9.9.9',
    'the published Sofortmeldung 9.9.9',
    'the newest Personalfragebogen 1.0.0',
    'the newest Sofortmeldung (1.0.0)',
    'die neueste Sofortmeldung 1.0.0',
    'Sofortmeldung 1.0.0 (production, newest)',
    'Sofortmeldung 1.0.0 is the newest',
    'Sofortmeldung 1.0.0: newest version',
    'Entwurf Personalfragebogen 9.9.9',
    'Draft Sofortmeldung 9.9.9',
    'Personalfragebogen draft 9.9.9',
    'Personalfragebogen 9.9.9 (draft)',
  ])('notices: %s', (text) => {
    expect(claims(text, published, drafts).wrong).not.toEqual([]);
  });

  it('every README names only files that exist', () => {
    const exists = finder(tracked);
    const files = tracked.filter((path) => /(^|\/)README\.md$/.test(path));
    const named = files.flatMap((file) => {
      const folder = posix.dirname(file);
      const text = read(file);
      const links = [...text.matchAll(/\]\((?!https?:|mailto:|#|start:)([^)#\s]+)/g)].map((m) => ({
        name: posix.join(folder, m[1] ?? ''),
        anywhere: false,
      }));
      const paths = [...text.matchAll(/`([^`\s]+)`/g)]
        .map((m) => ({ name: m[1] ?? '', anywhere: true }))
        .filter(({ name }) => isRepositoryPath(name));
      return [...links, ...paths].map((entry) => ({ file, ...entry }));
    });
    for (const file of ['README.md', 'forms/README.md', 'form-drafts/README.md']) {
      expect(named.filter((n) => n.file === file).length, file).toBeGreaterThan(3);
    }
    expect(
      named
        .filter(({ name, anywhere }) => !exists(name, anywhere))
        .map(({ file, name }) => `${file}: ${name}`),
    ).toEqual([]);
  });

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
  'Zum Startbildschirm hinzufügen': 'the menu of Chrome on Android',
  Dunkel: 'the display settings of Windows and iOS',
  'Bewegung reduzieren': 'the settings of iOS',
  PowerShell: 'Windows',
  'Speichern unter': 'a menu of Acrobat',
  'Tatsächliche Größe': 'the print dialog',
  'An Seite anpassen': 'the print dialog',
  'Keine Probleme gefunden': 'Acrobat',
  'Optionsfeld, aktiviert': 'what a screen reader says',
  'Kind 2': 'the row label of a table and its number',
  // The payroll mapping is a local file (config/export.local.json).
  'Übergabe an DATEV Lohn und Gehalt': 'the title of the local mapping',
  'Monatswerte an DATEV Lohn und Gehalt': 'the title of the local description',
  'Lohnart für das Monatsentgelt': 'an input of the local mapping',
  'Betriebsnummer der Krankenkasse': 'an input of the local mapping',
  'KK-Nr. der Krankenkasse beim Mandanten': 'an input of the local mapping',
  'Stammdaten-Import-Prot.': 'the payroll program',
  'Mitarbeiter nicht gefunden': 'the payroll program',
  'Gültig ab': 'the payroll program',
  Actions: 'a tab of GitHub',
  'Testbereiche aktualisieren': 'a workflow of another repository',
  'Login ausrollen': 'a workflow of another repository',
  Testumgebung: 'the repository of the login page and the test page',
  'Anmeldung erforderlich.': 'the login page of the test zone (repository Testumgebung)',
  'Als Tester registrieren': 'the login page of the test zone (repository Testumgebung)',
  'Diesen Anmeldenamen gibt es schon. Bitte einen anderen wählen.':
    'the login page of the test zone (repository Testumgebung)',
  'Dieser Link ist ungültig, abgelaufen oder schon benutzt. Bitten Sie um einen neuen.':
    'the login page of the test zone (repository Testumgebung)',
  'Danach:': 'a label within the manual tests',
  'Nicht im Testbereich': 'a label within the manual tests',
};

describe('texts the documents quote are texts the app shows', () => {
  const newestOnly = new Set(
    ['forms', 'form-drafts'].flatMap((folder) =>
      [...versionsOf(tracked, folder)].map(
        ([id, list]) => `${folder}/${id}/${list.at(-1) ?? ''}.json`,
      ),
    ),
  );
  const shown = shownBy(
    tracked
      .filter((path) => !/\.test\.|^src\/logic\/manualTests/.test(path))
      .flatMap((path) => {
        if (/^(src|testrahmen|deploy\/publish)\/.*\.(ts|tsx|js)$/.test(path)) {
          return textsOfCode(path, read(path));
        }
        // The jobs and steps of the workflow, as GitHub lists them.
        if (path === '.github/workflows/tests.yml') {
          return [...read(path).matchAll(/^\s*(?:- )?name: (.+)$/gm)].map((m) => m[1] ?? '');
        }
        // A label only an old version of a form still carries is gone.
        if (newestOnly.has(path) || /^hilfe\/.*\.json$/.test(path)) return textsOfJson(read(path));
        // The buttons of the test page that open a prepared state are named by the tests themselves.
        if (!/^manual_tests\/.*\.md$/.test(path)) return [];
        return [...read(path).matchAll(/\[([^\]]+)\]\(start:/g)].map((m) => m[1] ?? '');
      }),
  );
  const documents = [
    'FEATURES_REQUIRED.md',
    ...tracked.filter((path) => /^manual_tests\/.*\.md$/.test(path)),
  ];

  it.each(documents)('%s', (file) => {
    const features = file === 'FEATURES_REQUIRED.md';
    const text = read(file);
    const buttons = new Set(quotes(text, pressed).map((q) => `${String(q.line)} ${q.text}`));
    // The README tells how to write a test; its other quotes are about that.
    const wanted = file.endsWith('README.md') ? pressed : () => true;
    const unknown = quotes(text, wanted, features)
      .filter((q) => /\p{L}/u.test(q.text) && !(q.text in NOT_OF_THE_APP))
      .filter(
        (q) => !isShown(q.text, shown, !features && buttons.has(`${String(q.line)} ${q.text}`)),
      )
      .map((q) => `${file}:${String(q.line)} „${q.text}“`);
    expect(unknown).toEqual([]);
  });

  it('the list of texts of other programs holds none the documents no longer quote', () => {
    const quoted = new Set(
      documents.flatMap((file) => quotes(read(file), () => true, true).map((q) => q.text)),
    );
    expect(Object.keys(NOT_OF_THE_APP).filter((text) => !quoted.has(text))).toEqual([]);
  });

  it('reads quotes at all', () => {
    const found = documents.flatMap((file) => quotes(read(file), () => true));
    expect(found.length).toBeGreaterThan(200);
    expect(documents.flatMap((file) => quotes(read(file), pressed)).length).toBeGreaterThan(80);
  });

  it.each(['Weite', 'PDF erstell', 'multiChoice', 'PDF 3 erstellen', 'Zur Übersich'])(
    'does not take „%s“ for a text of the app',
    (text) => {
      expect([isShown(text, shown, true), isShown(text, shown, false)]).toEqual([false, false]);
    },
  );
});

// Unit tests are also watched as they run: vite.config.ts requires assertions, and
// tests/support/strictTests.ts refuses a table without rows. Read here: what a run does not show,
// and the end to end specs.
describe('tests assert what their title says', () => {
  const sources = tracked
    .filter((path) => /^(tests|src|deploy)\/.*\.tsx?$/.test(path))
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

  it('no end to end test asserts only in a branch or over a list that may be empty', () => {
    const open = found.filter((f) => f.why === 'open');
    // Such unit tests exist and are watched as they run; that some are found shows the reader works.
    expect(open.filter((f) => f.path.endsWith('.test.ts')).length).toBeGreaterThan(20);
    expect(open.filter((f) => f.path.endsWith('.spec.ts')).map(named)).toEqual([]);
  });

  it('every expect(…) is followed by a matcher', () => {
    expect(specs.flatMap(bareExpects).map(named)).toEqual([]);
  });

  it('no tests are made in a loop over a list that may be empty', () => {
    expect(specs.flatMap(computedLoops).map(named)).toEqual([]);
  });

  it.each([
    ['nothing', 'f(1);', 'no assertion'],
    ['no matcher', 'expect(1);', 'no assertion'],
    ['a branch', 'if (a) expect(1).toBe(1);', 'open'],
    ['a ternary', 'a ? expect(1).toBe(1) : f();', 'open'],
    ['a condition', 'a && expect(1).toBe(1);', 'open'],
    ['an optional call', 'a?.f(expect(1).toBe(1));', 'open'],
    ['a catch', 'try { f(); } catch { expect(1).toBe(1); }', 'open'],
    ['a while loop', 'while (a) { expect(1).toBe(1); }', 'open'],
    ['a counted loop', 'for (let i = 0; i < n; i++) { expect(1).toBe(1); }', 'open'],
    ['a loop over keys', 'for (const k in a) { expect(1).toBe(1); }', 'open'],
    ['a list', 'for (const k of a) { expect(1).toBe(1); }', 'open'],
    ['a switch', 'switch (a) { case 1: expect(1).toBe(1); }', 'open'],
    ['a callback', 'a.forEach(() => { expect(1).toBe(1); });', 'open'],
    ['an early return', 'if (a) return; expect(1).toBe(1);', 'open'],
    ['a plain assertion', 'expect(1).toBe(1);', undefined],
    ['a loop over a written list', 'for (const k of [1]) { expect(k).toBe(1); }', undefined],
  ])('reads a test with %s', (_what, body, why) => {
    const source = { path: 'x.test.ts', text: `it('x', () => { ${body} });` };
    expect(emptyTests(source, new Set(), new Set()).map((f) => f.why)).toEqual(why ? [why] : []);
  });
});

describe('the watch over every unit test (tests/support/strictTests.ts)', () => {
  it('is switched on', () => {
    const config = read('vite.config.ts');
    expect(config).toContain('expect: { requireAssertions: true }');
    expect(config).toContain("setupFiles: ['tests/support/strictTests.ts']");
  });

  it('makes a failing test of a table without rows, and only of that', () => {
    const made: (() => void)[] = [];
    const each = strictTable(
      () => () => 'plain',
      (_title, run) => made.push(run),
    );
    expect(each([1])('row %s')).toBe('plain');
    expect(made).toHaveLength(0);
    each([])('row %s');
    expect(made).toHaveLength(1);
    expect(made[0]).toThrow('no rows');
  });
});
