// What may be published (data: deploy/publish.json). Pure: no file system, no network.
// Taken over from the private upload tool; a closed file list replaces its list of forbidden paths.

export interface FileRule {
  /** A file name, or a folder ending in `/` that holds only HTML pages. */
  readonly path: string;
  /** Loaded back after the upload and compared byte for byte. */
  readonly readBack: boolean;
}

export interface MarkerSource {
  /** Payroll mapping of the Kanzlei; its mask names must not occur in a published file. */
  readonly file: string;
  readonly label: string;
}

export interface Target {
  readonly build: string;
  readonly outDir: string;
  readonly zone: string;
  readonly host: string;
  /** A test area must answer 401 without login, before and after an upload. */
  readonly protected: boolean;
  readonly markers: readonly MarkerSource[];
}

export interface PublishConfig {
  readonly files: readonly FileRule[];
  /** Without these the app builds neutral and without any warning (no access notice). */
  readonly needs: readonly string[];
  readonly targets: Readonly<Record<string, Target>>;
}

export function targetOf(config: PublishConfig, name: string): Target {
  const target = Object.hasOwn(config.targets, name) ? config.targets[name] : undefined;
  if (!target) throw new Error(`Unbekanntes Ziel „${name}“.`);
  return target;
}

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

const ruleFor = (config: PublishConfig, path: string): FileRule | undefined => {
  if (!path.split('/').every((segment) => SEGMENT.test(segment))) return undefined;
  return config.files.find((rule) =>
    rule.path.endsWith('/')
      ? path.startsWith(rule.path) && path.endsWith('.html')
      : path === rule.path,
  );
};

/** What keeps a build from being published; empty when it is complete and holds nothing else. */
export function buildProblems(config: PublishConfig, paths: readonly string[]): string[] {
  const problems = paths
    .filter((path) => !ruleFor(config, path))
    .map((path) => `Unerwartete Datei im Build: ${path}`);
  for (const rule of config.files) {
    const present = rule.path.endsWith('/')
      ? paths.some((path) => path.startsWith(rule.path))
      : paths.includes(rule.path);
    if (!present) problems.push(`Im Build fehlt: ${rule.path}`);
  }
  return problems;
}

export const readsBack = (config: PublishConfig, path: string): boolean =>
  ruleFor(config, path)?.readBack === true;

/** The mask names of a payroll mapping; `undefined` when the text is not such a mapping. */
export function markersOf(text: string): string[] | undefined {
  try {
    const raw = JSON.parse(text) as unknown;
    if (!Array.isArray(raw)) return undefined;
    return (raw as { records?: { mask?: unknown }[] }[])
      .flatMap((mapping) => mapping.records ?? [])
      .flatMap((record) => (typeof record.mask === 'string' && record.mask ? [record.mask] : []));
  } catch {
    // never pass the parser's message on: it quotes the private file
    return undefined;
  }
}

export function containsMarker(content: Uint8Array, markers: readonly string[]): boolean {
  const buffer = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  return markers.some((marker) => buffer.includes(marker, 0, 'utf8'));
}

/** Upload order in stages: pages and assets first, then the service worker, then the app. */
export function stages<T extends { readonly path: string }>(files: readonly T[]): T[][] {
  const rank = (file: T) => (file.path === 'index.html' ? 2 : file.path === 'sw.js' ? 1 : 0);
  return [0, 1, 2].map((stage) => files.filter((file) => rank(file) === stage));
}

export interface Run {
  /** GITHUB_RUN_ATTEMPT */
  readonly attempt: string | undefined;
  readonly commit: string;
  /** Full ref, e.g. refs/heads/main. */
  readonly ref: string;
}

/**
 * A re-run of an old workflow run builds its old commit; it must not replace what was published
 * since. `head` returns the output of `git ls-remote` for the ref.
 */
export function checkStillCurrent(run: Run, head: (ref: string) => string): void {
  if (run.attempt === undefined || run.attempt === '1') return;
  const lines = run.ref === '' ? [] : head(run.ref).split('\n');
  const current = lines.map((l) => l.trim().split('\t')).find(([, ref]) => ref === run.ref)?.[0];
  if (!current || current !== run.commit) {
    throw new Error('Alter Stand, nicht veröffentlicht. Den Workflow von Hand neu starten.');
  }
}

export const urlPath = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
