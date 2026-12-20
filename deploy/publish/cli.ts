// Steps of the publishing jobs in .github/workflows/tests.yml. No dependencies.
//   node deploy/publish/cli.ts target <live|test>            step outputs (build script, folder)
//   node deploy/publish/cli.ts companion <from> <to>         copies the private config files
//   node deploy/publish/cli.ts pack <live|test> <package>    checks the build and seals it (PAKET_SCHLUESSEL)
//   node deploy/publish/cli.ts upload <live|test> <package>  uploads (BUNNY_ZONE, _HOST, password, key)
// Nothing private is ever printed: of a marker only its label.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { buildProblems, checkStillCurrent, containsMarker, markersOf, targetOf } from './plan.ts';
import type { PublishConfig } from './plan.ts';
import { seal, unseal } from './seal.ts';
import { publish } from './upload.ts';

const config = JSON.parse(
  readFileSync(new URL('../publish.json', import.meta.url), 'utf8'),
) as PublishConfig;

/** Every regular file below root, relative with `/`; a symbolic link is refused, never followed. */
function listFiles(root: string, prefix = ''): string[] {
  return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix + entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Verknüpfung statt Datei: ${path}`);
    return entry.isDirectory() ? listFiles(root, `${path}/`) : [path];
  });
}

function copy(from: string, to: string, paths: readonly string[]): void {
  for (const path of paths) {
    mkdirSync(dirname(join(to, path)), { recursive: true });
    copyFileSync(join(from, path), join(to, path));
  }
}

function pack(name: string, file: string): void {
  const target = targetOf(config, name);
  const problems = config.needs
    .filter((need) => !existsSync(need))
    .map((need) => `Pflichtdatei fehlt (Begleit-Repo nicht geholt?): ${need}`);
  const paths = listFiles(target.outDir);
  problems.push(...buildProblems(config, paths));
  for (const source of target.markers) {
    const markers = existsSync(source.file)
      ? markersOf(readFileSync(source.file, 'utf8'))
      : undefined;
    if (!markers || markers.length === 0) {
      problems.push(`Markerquelle fehlt oder ist ohne Marker: ${source.label}`);
      continue;
    }
    for (const path of paths) {
      if (containsMarker(readFileSync(join(target.outDir, path)), markers)) {
        problems.push(`${path} enthält ${source.label}`);
      }
    }
  }
  if (problems.length > 0) throw new Error(`Paket abgelehnt: ${problems.join(' ')}`);
  const files = paths.map((path) => ({ path, content: readFileSync(join(target.outDir, path)) }));
  writeFileSync(file, seal(files, process.env.PAKET_SCHLUESSEL ?? ''));
  console.log(`Paket „${name}“: ${paths.length} Dateien geprüft.`);
}

async function upload(name: string, file: string): Promise<void> {
  const target = targetOf(config, name);
  if (process.env.BUNNY_ZONE !== target.zone) {
    throw new Error(`BUNNY_ZONE passt nicht zum Ziel „${name}“ (erwartet ${target.zone}).`);
  }
  checkStillCurrent(
    {
      attempt: process.env.GITHUB_RUN_ATTEMPT,
      commit: process.env.GITHUB_SHA ?? '',
      ref: process.env.GITHUB_REF ?? '',
    },
    // GitHub sets these; the repository is public, so asking for the head needs no token.
    (ref) =>
      execFileSync(
        'git',
        ['ls-remote', `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`, ref],
        { encoding: 'utf8', timeout: 60_000 },
      ),
  );
  const files = unseal(readFileSync(file), process.env.PAKET_SCHLUESSEL ?? '');
  const host = process.env.BUNNY_HOST ?? '';
  await publish(config, target, host, files, process.env.BUNNY_STORAGE_PASSWORT ?? '', {
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(60_000) }),
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (line) => console.log(line),
  });
}

const [command, first = '', second = ''] = process.argv.slice(2);
try {
  if (command === 'target') {
    const target = targetOf(config, first);
    console.log(`build=${target.build}`);
  } else if (command === 'companion') {
    copy(first, second, listFiles(first));
  } else if (command === 'pack') {
    pack(first, second);
  } else if (command === 'upload') {
    await upload(first, second);
  } else {
    throw new Error(`Unbekannter Aufruf „${command ?? ''}“.`);
  }
} catch (error) {
  console.error(`Veröffentlichen abgebrochen: ${(error as Error).message}`);
  process.exit(1);
}
