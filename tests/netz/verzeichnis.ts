// The directory table of CLAUDE.md against the files git tracks.

export interface Row {
  /** Backtick names of the first column: what the row is about. */
  subjects: string[];
  /** Backtick names anywhere in the row. */
  named: string[];
  text: string;
}

export const current = (claude: string) => claude.slice(0, claude.indexOf('## Status / next step'));

export function directoryRows(claude: string): Row[] {
  const from = claude.indexOf('## Project Directory');
  const section = claude.slice(from, claude.indexOf('\n## ', from + 4));
  const names = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
  return section
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\| *(-|File\/Folder)/.test(line))
    .map((line) => ({ subjects: names(line.split('|')[1] ?? ''), named: names(line), text: line }));
}

const escaped = (text: string) => text.replace(/[.+^${}()|[\]\\]/g, '\\$&');
/** `*` within one folder level, `<name>` for any one part. */
const pattern = (name: string) =>
  new RegExp(
    `^${escaped(name.replace(/<[^>]*>/g, '*'))
      .replace(/\*/g, '[^/]*')
      .replace(/\/$/, '/.*')}$`,
  );

const FILE = /\.(ts|tsx|js|mjs|cjs|json|md|html|css|yml|yaml|swift|mts|d\.ts)$/;
const FOLDERS =
  /^(src|tests|docs|deploy|forms|form-drafts|hilfe|config|assets|manual_tests|reports|testrahmen|\.github)\//;
/** A file or folder name; not a bare extension such as `.css`. */
const looksLikePath = (name: string) =>
  /^[\w.@<>*-]+(\/[\w.@<>*-]+)*\/?$/.test(name) &&
  !/^(\.d)?\.(ts|css|js|json|md|html)$/.test(name) &&
  (FILE.test(name) || FOLDERS.test(name));

/** Named, but not in the repository: build outputs, local files, what the build writes. */
const NOT_TRACKED = [
  /^dist(-[a-z]+)?(\/.*)?$/,
  /^(\.tmp|import|import-archiv|node_modules|deploy\/\.local|tests\/fixtures\/sv-vorgaben-lokal)(\/.*)?$/,
  /^config\/([\w*]+\.local\.(json|md)|tests\.local\.md)$/,
  /^(export|kanzlei|monatswerte|tests)\.local\.(json|md)$/,
  /^(manifest\.json|sw\.js|index\.html|\.htaccess|\.htpasswd)$/,
  // Named by the row of deploy/upload.json as what "lived here" before the upload tool.
  /^(deploy\/upload\.ps1|uploadPlan\.ts|testers\.ts)$/,
  // Repositories next to this one.
  /^(zugang|public|private|aufgaben)\/.*$|^testbereiche\.yml$|^scripts\/zweigregel\.mjs$|^Buergerverein-Verwaltung\/.*$/,
];

/** Whether a name in backticks is a path of this repository that has to exist. */
export const isRepositoryPath = (name: string) =>
  looksLikePath(name) && !NOT_TRACKED.some((allowed) => allowed.test(name));

/**
 * Whether a file or folder of that name exists: the path from the root of the repository, `anywhere`
 * also the end of a path.
 */
export function finder(tracked: readonly string[]): (name: string, anywhere: boolean) => boolean {
  const folders = new Set(
    tracked.flatMap((path) => {
      const parts = path.split('/');
      return parts.slice(1).map((_p, i) => `${parts.slice(0, i + 1).join('/')}/`);
    }),
  );
  const all = [...tracked, ...folders];
  return (name, anywhere) => {
    const exact = pattern(name);
    const wanted = anywhere ? new RegExp(`(^|/)${exact.source.slice(1)}`) : exact;
    return all.some((path) => wanted.test(path) || wanted.test(path.replace(/\/$/, '')));
  };
}

/** Named files and folders that are not there. */
export function missing(rows: readonly Row[], tracked: readonly string[]): string[] {
  const exists = finder(tracked);
  return rows.flatMap(({ subjects, named }) =>
    named
      .filter(isRepositoryPath)
      // A description may name a neighbour without its folder.
      .filter((name) => !exists(name, !subjects.includes(name)))
      .map((name) => `${subjects[0] ?? '?'}: ${name}`),
  );
}

const SOURCE =
  /^(src|tests|deploy)\/.*\.(ts|tsx|mts|css|js|mjs|swift)$|^[^/]+\.config(\.alle)?\.ts$/;

/** Source and test files that no row is about or names. */
export function uncovered(rows: readonly Row[], tracked: readonly string[]): string[] {
  const subjects = rows.flatMap((row) => row.subjects).map(pattern);
  // Named in a description: the whole path only.
  const named = new Set(rows.flatMap((row) => row.named));
  // "test next to it": the test of the row's module.
  for (const row of rows) {
    if (!row.text.includes('next to it')) continue;
    for (const name of row.subjects) named.add(name.replace(/\.tsx?$/, '.test.ts'));
  }
  return tracked.filter(
    (path) =>
      SOURCE.test(path) && !named.has(path) && !subjects.some((subject) => subject.test(path)),
  );
}
