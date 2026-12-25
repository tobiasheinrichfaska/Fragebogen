// Runs vitest a second time, to see what only a run shows.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

function vitest(root: string, args: (out: string) => string[]): unknown {
  const folder = mkdtempSync(join(tmpdir(), 'netz-'));
  const out = join(folder, 'result.json');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('VITEST') && key !== 'NETZ'),
  );
  const run = spawnSync(
    process.execPath,
    [join(root, 'node_modules/vitest/vitest.mjs'), ...args(out)],
    { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  try {
    return JSON.parse(readFileSync(out, 'utf8')) as unknown;
  } catch {
    throw new Error(`vitest wrote no result:\n${run.stderr.slice(-2000)}`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

interface Report {
  numPassedTests: number;
  testResults: {
    name: string;
    assertionResults: {
      fullName: string;
      status: string;
      location?: { line: number };
      failureMessages: string[];
    }[];
  }[];
}

/**
 * The tests of these files (or file:line) that ran to the end without a single assertion. Of the
 * tables computed by a test (`computed`, "file:line") only those where no row asserted anything.
 */
export function runWithoutAssertion(
  root: string,
  filters: readonly string[],
  computed: ReadonlySet<string> = new Set(),
): string[] {
  const report = vitest(root, (out) => [
    'run',
    ...filters,
    '--expect.requireAssertions',
    '--testTimeout=120000',
    '--includeTaskLocation',
    '--reporter=json',
    `--outputFile=${out}`,
  ]) as Report;
  if (report.numPassedTests === 0) throw new Error('no test ran');
  const silent = (t: { failureMessages: string[] }) =>
    t.failureMessages.some((m) => m.includes('expected any number of assertion'));
  // A "file:line" that selects nothing would pass unseen.
  const ran = new Set(
    report.testResults.flatMap((file) =>
      file.assertionResults
        .filter((t) => t.status === 'passed' || t.status === 'failed')
        .map((t) => `${relative(root, file.name)}:${String(t.location?.line ?? 0)}`),
    ),
  );
  const notRun = filters.filter((f) => f.includes(':') && !ran.has(f));
  return notRun
    .map((f) => `${f}: not run`)
    .concat(
      report.testResults.flatMap((file) => {
        const path = relative(root, file.name);
        const at = (t: { location?: { line: number } }) =>
          `${path}:${String(t.location?.line ?? 0)}`;
        const asserted = new Set(
          file.assertionResults.filter((t) => t.status !== 'skipped' && !silent(t)).map(at),
        );
        return file.assertionResults
          .filter((t) => silent(t) && !(computed.has(at(t)) && asserted.has(at(t))))
          .map((t) => `${path}: ${t.fullName}`);
      }),
    );
}

/** Every "file:line" at which a unit test is collected. */
export function listTests(root: string): Set<string> {
  const tests = vitest(root, (out) => [
    'list',
    `--json=${out}`,
    '--includeTaskLocation',
    '--exclude=tests/netz/**',
  ]) as { file: string; location?: { line: number } }[];
  return new Set(tests.map((t) => `${relative(root, t.file)}:${String(t.location?.line ?? 0)}`));
}
