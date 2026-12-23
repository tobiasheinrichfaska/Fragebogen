// Uploads a built app into a bunny.net storage zone: only what changed, the app and then its
// service worker last, nothing is ever deleted, and the result is read back. Network and waiting are
// passed in (offline tests).
import { createHash } from 'node:crypto';
import { buildProblems, readsBack, stages, urlPath } from './plan.ts';
import type { PublishConfig, Target } from './plan.ts';

export interface File {
  readonly path: string;
  readonly content: Uint8Array;
}

export interface Environment {
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly wait: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
}

const STORAGE = 'https://storage.bunnycdn.com';
const PARALLEL = 8;
const ATTEMPTS = 3;

export const sha256 = (content: Uint8Array): string =>
  createHash('sha256').update(content).digest('hex');

async function retry<T>(env: Environment, task: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= ATTEMPTS) throw error;
      await env.wait(2000 * attempt);
    }
  }
}

async function inParallel<T>(items: readonly T[], task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++] as T);
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
}

export async function publish(
  config: PublishConfig,
  target: Target,
  /** Host of the pull zone; a secret of the environment. */
  host: string,
  files: readonly File[],
  password: string,
  env: Environment,
): Promise<void> {
  const problems = buildProblems(
    config,
    files.map((f) => f.path),
  );
  if (password === '') problems.push('BUNNY_STORAGE_PASSWORT fehlt.');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) problems.push('BUNNY_HOST fehlt oder ist keiner.');
  if (problems.length > 0) throw new Error(problems.slice(0, 5).join(' '));

  const storage = `${STORAGE}/${target.zone}/`;
  const auth = { AccessKey: password };

  const requireLogin = async (when: string) => {
    if (!target.protected) return;
    const response = await env.fetch(`https://${host}/`, { redirect: 'manual' });
    const challenge = response.headers.get('WWW-Authenticate') ?? '';
    if (response.status !== 401 || !/^Basic /i.test(challenge)) {
      throw new Error(`Der Testbereich ist ${when} nicht geschützt (HTTP ${response.status}).`);
    }
    env.log(`ohne Anmeldung 401 (${when})`);
  };

  /** Path → checksum of everything the zone holds. */
  const listing = async (): Promise<Map<string, string>> => {
    const found = new Map<string, string>();
    const walk = async (folder: string, depth: number): Promise<void> => {
      if (depth > 10) return;
      const entries = await retry(env, async () => {
        const response = await env.fetch(storage + urlPath(folder), {
          headers: { ...auth, Accept: 'application/json' },
          redirect: 'error',
        });
        if (!response.ok) throw new Error(`Speicher nicht lesbar (HTTP ${response.status}).`);
        return (await response.json()) as {
          ObjectName: string;
          IsDirectory: boolean;
          Checksum?: string | null;
        }[];
      });
      for (const entry of entries) {
        const path = folder + entry.ObjectName;
        if (entry.IsDirectory) await walk(`${path}/`, depth + 1);
        else found.set(path, (entry.Checksum ?? '').toLowerCase());
      }
    };
    await walk('', 0);
    return found;
  };

  const changed = (online: ReadonlyMap<string, string>) =>
    files.filter((file) => online.get(file.path) !== sha256(file.content));

  const put = (file: File) =>
    retry(env, async () => {
      const response = await env.fetch(storage + urlPath(file.path), {
        method: 'PUT',
        headers: {
          ...auth,
          'Content-Type': 'application/octet-stream',
          Checksum: sha256(file.content).toUpperCase(),
        },
        body: file.content as Uint8Array<ArrayBuffer>,
        redirect: 'error',
      });
      if (response.status !== 200 && response.status !== 201) {
        throw new Error(`${file.path}: Hochladen abgelehnt (HTTP ${response.status}).`);
      }
    });

  await requireLogin('vor dem Hochladen');
  const upload = changed(await listing());
  for (const stage of stages(upload)) await inParallel(stage, put);
  env.log(`Hochgeladen: ${upload.length} Dateien, unverändert: ${files.length - upload.length}`);
  await requireLogin('nach dem Hochladen');

  const after = await listing();
  const wrong = changed(after).map((file) => file.path);
  if (wrong.length > 0) {
    throw new Error(`Nicht wie gebaut im Speicher: ${wrong.slice(0, 5).join(', ')}`);
  }
  // A protected file cannot be loaded through the pull zone without login: read it from the storage.
  for (const file of files.filter((f) => readsBack(config, f.path))) {
    let problem = '';
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      if (attempt > 1) await env.wait(5000);
      const response = target.protected
        ? await env.fetch(storage + urlPath(file.path), { headers: auth, redirect: 'error' })
        : await env.fetch(`https://${host}/${urlPath(file.path)}`);
      const content = new Uint8Array(await response.arrayBuffer());
      problem = !response.ok
        ? `HTTP ${response.status}`
        : sha256(content) !== sha256(file.content)
          ? 'anderer Inhalt'
          : '';
      if (problem === '') break;
    }
    if (problem !== '') throw new Error(`${file.path} ist nicht wie gebaut: ${problem}`);
    env.log(`${file.path}: identisch`);
  }

  const wanted = new Set(files.map((f) => f.path));
  for (const path of [...after.keys()].filter((p) => !wanted.has(p)).sort()) {
    env.log(`liegt noch im Speicher, nicht im Build: ${path}`);
  }
}
