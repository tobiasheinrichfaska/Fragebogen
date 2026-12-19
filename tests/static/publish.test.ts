// Guards the publishing: what may go online, the upload itself (offline, fake storage) and the
// separation of secrets in the workflow.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildProblems,
  checkStillCurrent,
  containsMarker,
  markersOf,
  targetOf,
} from '../../deploy/publish/plan.ts';
import type { PublishConfig } from '../../deploy/publish/plan.ts';
import { seal, unseal } from '../../deploy/publish/seal.ts';
import { publish, sha256 } from '../../deploy/publish/upload.ts';
import type { Environment, File } from '../../deploy/publish/upload.ts';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const config = JSON.parse(read('deploy/publish.json')) as PublishConfig;

const HOST = 'zone.example.net';
const BUILD = [
  'index.html',
  'sw.js',
  'manifest.json',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'hilfe/index.html',
  'hilfe/steuer-id/index.html',
];
const files: File[] = BUILD.map((path) => ({ path, content: new TextEncoder().encode(path) }));

/** A storage zone in memory; `status` is what the pull zone answers without login. */
function fake(start: Record<string, Uint8Array> = {}, status = 401) {
  const zone = new Map(Object.entries(start));
  const puts: string[] = [];
  const env: Environment = {
    wait: () => Promise.resolve(),
    log: () => undefined,
    fetch: (url, init) => {
      const { host, pathname } = new URL(url);
      if (host !== 'storage.bunnycdn.com') {
        const content = zone.get(pathname.slice(1));
        if (init?.redirect === 'manual') {
          return Promise.resolve(
            new Response('', { status, headers: { 'WWW-Authenticate': 'Basic realm="x"' } }),
          );
        }
        return Promise.resolve(new Response(content as Uint8Array<ArrayBuffer>));
      }
      const path = pathname.split('/').slice(2).join('/');
      if (init?.method === 'PUT') {
        puts.push(path);
        zone.set(path, init.body as Uint8Array);
        return Promise.resolve(new Response('', { status: 201 }));
      }
      if (path !== '' && !path.endsWith('/')) {
        return Promise.resolve(new Response(zone.get(path) as Uint8Array<ArrayBuffer>));
      }
      const entries = new Map<string, object>();
      for (const [key, content] of zone) {
        if (!key.startsWith(path)) continue;
        const [name = '', ...rest] = key.slice(path.length).split('/');
        entries.set(name, {
          ObjectName: name,
          IsDirectory: rest.length > 0,
          Checksum: rest.length > 0 ? null : sha256(content).toUpperCase(),
        });
      }
      return Promise.resolve(Response.json([...entries.values()]));
    },
  };
  return { env, zone, puts };
}

describe('what may be published', () => {
  it('accepts exactly the known files', () => {
    expect(buildProblems(config, BUILD)).toEqual([]);
  });

  it.each(['config/export.local.json', 'kanzlei.json', 'hilfe/notes.txt', '.env', 'hilfe/.x.html'])(
    'refuses %s',
    (path) => {
      expect(buildProblems(config, [...BUILD, path])).toEqual([
        `Unerwartete Datei im Build: ${path}`,
      ]);
    },
  );

  it('refuses a build without the app or the help pages', () => {
    expect(buildProblems(config, BUILD.slice(1, 7))).toEqual([
      'Im Build fehlt: index.html',
      'Im Build fehlt: hilfe/',
    ]);
  });

  it('finds a mask of the payroll mapping and quotes no private file', () => {
    const markers = markersOf('[{"records":[{"mask":"Erfundene Maske"}]}]') ?? [];
    expect(containsMarker(new TextEncoder().encode('x Erfundene Maske y'), markers)).toBe(true);
    expect(markersOf('{"records": broken')).toBeUndefined();
  });

  it('checks the public build for markers and demands a login only in the test area', () => {
    expect(targetOf(config, 'live').markers).toHaveLength(1);
    expect(targetOf(config, 'live').protected).toBe(false);
    expect(targetOf(config, 'test').protected).toBe(true);
    expect(() => targetOf(config, 'constructor')).toThrow();
  });

  it('refuses a re-run once the branch has moved on', () => {
    const run = { attempt: '2', commit: 'a', ref: 'refs/heads/main' };
    expect(() => checkStillCurrent(run, () => 'b\trefs/heads/main\n')).toThrow();
    expect(() => checkStillCurrent(run, () => 'a\trefs/heads/main\n')).not.toThrow();
  });
});

describe('the package between the two jobs', () => {
  const key = 'k'.repeat(32);

  it('is unreadable without the key and comes back unchanged with it', () => {
    const sealed = seal(files, key);
    expect(sealed.includes('index.html')).toBe(false);
    expect(unseal(sealed, key).map((f) => [f.path, sha256(f.content)])).toEqual(
      files.map((f) => [f.path, sha256(f.content)]),
    );
    expect(() => unseal(sealed, 'x'.repeat(32))).toThrow('passt nicht');
  });

  it('is not written without a key', () => {
    expect(() => seal(files, '')).toThrow('PAKET_SCHLUESSEL');
  });
});

describe('upload', () => {
  const live = targetOf(config, 'live');
  const test = targetOf(config, 'test');

  it('uploads only what changed, the app last, and deletes nothing', async () => {
    const { env, zone, puts } = fake({
      'icon-192.png': new TextEncoder().encode('icon-192.png'),
      'old.html': new Uint8Array([1]),
    });
    await publish(config, live, HOST, files, 'pw', env);
    expect(puts).not.toContain('icon-192.png');
    expect(puts.slice(-2)).toEqual(['sw.js', 'index.html']);
    expect(zone.has('old.html')).toBe(true);
  });

  it('uploads nothing into a test area that answers without login', async () => {
    const { env, puts } = fake({}, 200);
    await expect(publish(config, test, HOST, files, 'pw', env)).rejects.toThrow('nicht geschützt');
    expect(puts).toEqual([]);
  });

  it('uploads nothing without a host', async () => {
    const { env, puts } = fake();
    await expect(publish(config, test, '', files, 'pw', env)).rejects.toThrow('BUNNY_HOST');
    expect(puts).toEqual([]);
  });

  it('uploads nothing without a password', async () => {
    const { env, puts } = fake();
    await expect(publish(config, live, HOST, files, '', env)).rejects.toThrow(
      'BUNNY_STORAGE_PASSWORT',
    );
    expect(puts).toEqual([]);
  });
});

describe('workflow', () => {
  const workflow = read('.github/workflows/tests.yml');
  const job = (name: string) =>
    workflow.split(/^ {2}(?=[a-z0-9]+:$)/m).find((part) => part.startsWith(`${name}:`)) ?? '';

  it('publishes only after every check, never for a pull request', () => {
    expect(job('package')).toContain('needs: [checks, e2e, pdfa]');
    expect(job('package')).toContain("github.event_name != 'pull_request'");
    expect(job('publish')).toContain('needs: package');
  });

  it('keeps the upload password away from the app code', () => {
    expect(job('package')).not.toContain('BUNNY_STORAGE_PASSWORT');
    expect(job('publish')).not.toContain('DEPLOY_KEY');
    expect(job('publish')).not.toContain('npm ');
  });

  it('hands over only the sealed package', () => {
    expect(job('package')).toContain('path: package.bin');
  });

  it('pins the actions of the publishing jobs to a commit', () => {
    const uses = `${job('package')}${job('publish')}`.match(/uses: \S+/g) ?? [];
    expect(uses.length).toBeGreaterThan(5);
    for (const use of uses) expect(use).toMatch(/@[0-9a-f]{40}$/);
  });
});
