// Guards the publishing: what may go online, the upload itself (offline, fake storage) and the
// separation of secrets in the workflow.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildProblems,
  checkStillCurrent,
  containsMarker,
  markersOf,
  packProblems,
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

  // Audit 2026-12-22 (finding 13): the failure paths were untested.
  it('asks nothing on a first run and refuses a re-run it cannot place', () => {
    const asked: string[] = [];
    const head = (ref: string) => {
      asked.push(ref);
      return '';
    };
    checkStillCurrent({ attempt: undefined, commit: 'a', ref: 'refs/heads/main' }, head);
    checkStillCurrent({ attempt: '1', commit: 'a', ref: 'refs/heads/main' }, head);
    expect(asked).toEqual([]);
    const again = { attempt: '2', commit: 'a', ref: 'refs/heads/main' };
    expect(() => checkStillCurrent(again, () => 'a\trefs/heads/test\n')).toThrow('Alter Stand');
    expect(() => checkStillCurrent(again, () => '')).toThrow('Alter Stand');
    expect(() => checkStillCurrent({ ...again, ref: '' }, head)).toThrow('Alter Stand');
  });
});

// Audit 2026-12-22 (findings 12 and 13): what pack decides, without a file system.
describe('the package check', () => {
  const live = targetOf(config, 'live');
  const test = targetOf(config, 'test');
  const MAPPING = '[{"records":[{"mask":"Erfundene Maske"}]}]';
  const checkout = (present: readonly string[], built: Record<string, string> = {}) => ({
    exists: (path: string) => present.includes(path),
    text: (path: string) => (path === 'config/export.local.json' ? MAPPING : ''),
    built: (path: string) => new TextEncoder().encode(built[path] ?? path),
  });
  const all = ['config/kanzlei.local.json', 'config/export.local.json'];

  it('packs a complete build', () => {
    expect(packProblems(config, live, BUILD, checkout(all))).toEqual([]);
    expect(packProblems(config, test, BUILD, checkout(all))).toEqual([]);
  });

  it('refuses a test build without the payroll mapping it carries', () => {
    expect(test.needs).toContain('config/export.local.json');
    expect(packProblems(config, test, BUILD, checkout(['config/kanzlei.local.json']))).toEqual([
      'Pflichtdatei fehlt (Begleit-Repo nicht geholt?): config/export.local.json',
    ]);
  });

  it('refuses any build without the Kanzlei configuration', () => {
    for (const target of [live, test]) {
      expect(packProblems(config, target, BUILD, checkout(['config/export.local.json']))).toEqual([
        'Pflichtdatei fehlt (Begleit-Repo nicht geholt?): config/kanzlei.local.json',
      ]);
    }
  });

  it('refuses a public build that holds a mask of the payroll mapping', () => {
    const problems = packProblems(
      config,
      live,
      BUILD,
      checkout(all, { 'index.html': 'x Erfundene Maske y' }),
    );
    expect(problems).toEqual(['index.html enthält die Zuordnung zum Lohnprogramm']);
    expect(problems.join(' ')).not.toContain('Erfundene Maske');
  });

  it('refuses a public build when the marker source has no marker', () => {
    const empty = { ...checkout(all), text: () => '[]' };
    expect(packProblems(config, live, BUILD, empty)).toEqual([
      'Markerquelle fehlt oder ist ohne Marker: die Zuordnung zum Lohnprogramm',
    ]);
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

  it('refuses a package changed on the way', () => {
    const sealed = seal(files, key);
    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 1] = (tampered.at(-1) ?? 0) ^ 1;
    expect(() => unseal(tampered, key)).toThrow('verändert');
    expect(() => unseal(sealed.subarray(0, 20), key)).toThrow('verändert');
  });

  it('is not written without a key', () => {
    expect(() => seal(files, '')).toThrow('PAKET_SCHLUESSEL');
  });
});

describe('upload', () => {
  const live = targetOf(config, 'live');
  const test = targetOf(config, 'test');

  it('uploads only what changed, the app and then its service worker last, and deletes nothing', async () => {
    const { env, zone, puts } = fake({
      'icon-192.png': new TextEncoder().encode('icon-192.png'),
      'old.html': new Uint8Array([1]),
    });
    await publish(config, live, HOST, files, 'pw', env);
    expect(puts).not.toContain('icon-192.png');
    expect(puts.slice(-2)).toEqual(['index.html', 'sw.js']);
    expect(zone.has('old.html')).toBe(true);
  });

  // Audit 2026-12-23: a worker installed beside the old app stored that app as its offline copy.
  it('leaves the old service worker online when the app cannot be uploaded', async () => {
    const { env, puts } = fake();
    const failing: Environment = {
      ...env,
      fetch: (url, init) =>
        init?.method === 'PUT' && url.endsWith('/index.html') && !url.includes('/hilfe/')
          ? Promise.resolve(new Response('', { status: 500 }))
          : env.fetch(url, init),
    };
    await expect(publish(config, live, HOST, files, 'pw', failing)).rejects.toThrow();
    expect(puts).not.toContain('sw.js');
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

  it('stops when the storage holds something else than was uploaded', async () => {
    const { env, zone } = fake();
    const upload = env.fetch;
    const broken: Environment = {
      ...env,
      fetch: async (url, init) => {
        const response = await upload(url, init);
        if (init?.method === 'PUT' && url.endsWith('/manifest.json')) {
          zone.set('manifest.json', new Uint8Array([0]));
        }
        return response;
      },
    };
    await expect(publish(config, live, HOST, files, 'pw', broken)).rejects.toThrow(
      'Nicht wie gebaut im Speicher: manifest.json',
    );
  });

  it('stops when the app read back is not the one built', async () => {
    const { env } = fake();
    const served: Environment = {
      ...env,
      fetch: (url, init) =>
        new URL(url).host === HOST && url.endsWith('/index.html')
          ? Promise.resolve(new Response('eine andere Fassung'))
          : env.fetch(url, init),
    };
    await expect(publish(config, live, HOST, files, 'pw', served)).rejects.toThrow(
      'index.html ist nicht wie gebaut: anderer Inhalt',
    );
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

  // Tobias 2026-12-25: „Wir lassen nur weg, was doppelt ist. Ansonsten beschleunigen wir durch die
  // parallelen Rechner.“ The end-to-end tests and the measured unit tests run in parts, side by side.
  describe.each([
    ['e2e', 'e2eteile', 'npm run test:e2e -- --fully-parallel'],
    ['coverage', 'coverageteile', 'npm run test:coverage --'],
  ])('%s in parts', (whole, inParts, command) => {
    it('runs every part once', () => {
      const parts = JSON.parse(/teil: (\[.*\])/.exec(job(inParts))?.[1] ?? '[]') as number[];
      const total = Number(/--shard=\$\{\{ matrix\.teil \}\}\/(\d+)/.exec(job(inParts))?.[1]);
      expect(total).toBeGreaterThan(1);
      expect(parts).toEqual(Array.from({ length: total }, (_, index) => index + 1));
      expect(job(inParts)).toContain(`${command} --shard=`);
      expect(job(inParts)).toContain('fail-fast: false');
      expect(job(inParts)).not.toContain('continue-on-error');
    });

    // The branches require the check „E2E …“ by its name; a skipped one would count as passed.
    it('is green only if every part is green', () => {
      expect(job(whole)).toContain(`needs: ${inParts}\n`);
      expect(job(whole)).toMatch(/^ {4}if: always\(\)/m);
      expect(job(whole)).toContain('- run: test "$ERGEBNIS" = success\n');
      expect(job(whole)).toContain(`ERGEBNIS: \${{ needs.${inParts}.result }}\n`);
    });
  });

  it('keeps the names the branches require', () => {
    expect(job('checks')).toContain('name: Typen, Lint, Format, Unit-Tests\n');
    expect(job('e2e')).toContain('name: E2E in Chromium, Firefox und WebKit\n');
    expect(job('pdfa')).toContain('name: PDF/A-2u mit veraPDF\n');
  });

  it('leaves no test out, neither tested nor measured', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(scripts.test).toBe('vitest run');
    expect(scripts['test:coverage']).toBe('vitest run --coverage --testTimeout=30000');
    expect(workflow).not.toContain('--exclude');
  });

  // Tobias 2026-12-23: a slow measurement and a macOS runner that is long in coming.
  it('leaves the slow jobs to the pull request', () => {
    for (const name of ['coverageteile', 'coverage', 'pdfkit']) {
      expect(job(name)).toMatch(/^ {4}if: (always\(\) && )?github\.event_name != 'push'$/m);
    }
  });

  it('keeps the upload password away from the app code', () => {
    expect(job('package')).not.toContain('BUNNY_STORAGE_PASSWORT');
    expect(job('publish')).not.toContain('DEPLOY_KEY');
    expect(job('publish')).not.toContain('npm ');
  });

  // Audit 2026-12-22 (finding 15): a failing lookup gave an empty script name, and `npm run ""`
  // only lists the scripts and succeeds.
  it('stops the build when the build script cannot be found', () => {
    const step = job('package').slice(job('package').indexOf('name: Bauen'));
    expect(step).toMatch(/^name: Bauen\n\s+shell: bash\n/);
    expect(step).toContain('test -n "$build" ||');
  });

  // Audit 2026-12-22 (finding 18): `node <file>.ts` strips types only from Node 22.18 on.
  it('asks for a Node that runs the TypeScript steps as they are', () => {
    const engines = (JSON.parse(read('package.json')) as { engines: { node: string } }).engines;
    expect(engines.node).toBe('>=22.18');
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
