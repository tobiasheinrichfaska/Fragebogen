import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Plugin } from 'vite';
import { withCsp } from './src/build/csp';
import { readHelpContent, writeHelpPages } from './src/build/helpFiles';
import { writeLinkTestPage } from './src/build/linkTest';
import { writeWebAppFiles } from './src/build/webApp';
import { decoderNotices, withBundledDecoders, WORKER_FILE } from './src/build/pdfDecoders';
import { privateIssues, readPrivateJson } from './src/build/privateJson';
import { escapeReplacementChar } from './src/build/replacementChar';
import { legalLinks, parseAppConfig, type AppConfig } from './src/logic/appConfig';
import { parseExportMappings } from './src/logic/exportMapping';
import { parsePayrollFormat } from './src/logic/payrollFormat';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** The commit the build is made from — the `stand` of a test report; empty outside a git checkout. */
function buildCommit(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** Escapes U+FFFD in every chunk before the single-file step inlines it (see replacementChar.ts). */
function asciiReplacementChar(): Plugin {
  return {
    name: 'ascii-replacement-char',
    enforce: 'pre',
    generateBundle: (_options, bundle) => {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk') chunk.code = escapeReplacementChar(chunk.code);
      }
    },
  };
}

/**
 * Black-and-white and JPEG 2000 scans: the decoders pdf.js would load from an address go into the
 * file, with their licences (src/build/pdfDecoders.ts, audit 2026-12-26).
 */
function pdfPictureDecoders(): Plugin {
  let bundled = false;
  return {
    name: 'pdf-picture-decoders',
    enforce: 'pre',
    transform: (code, id) => {
      // The dev server adds a query to the path.
      const file = id.replaceAll('\\', '/').replace(/\?.*$/, '');
      if (!file.endsWith(`/${WORKER_FILE}`)) return null;
      bundled = true;
      return { code: withBundledDecoders(code), map: null };
    },
    generateBundle: () => {
      if (!bundled) throw new Error(`The build does not contain ${WORKER_FILE}`);
    },
    transformIndexHtml: (html) => {
      const wasm = new URL('./node_modules/pdfjs-dist/wasm', import.meta.url);
      return html.replace('</body>', () => `</body>\n  ${decoderNotices(fileURLToPath(wasm))}`);
    },
  };
}

/** Builds with drafts carry their own name, so they are never mistaken for the app. */
const PREVIEW_TITLES: Readonly<Record<string, string>> = {
  drafts: 'Fragebogen-Vorschau',
  testbereich: 'Fragebogen-Test',
};

function previewTitle(): Plugin {
  let title: string | undefined;
  return {
    name: 'preview-title',
    configResolved: (config) => {
      title = PREVIEW_TITLES[config.mode];
    },
    transformIndexHtml: (html) =>
      title ? html.replace('<title>Fragebogen</title>', `<title>${title}</title>`) : html,
  };
}

/**
 * The Content-Security-Policy with the hashes of what the single-file step inlined — applied to the
 * written file, because that step inlines during generateBundle after the other plugins.
 */
function contentSecurityPolicy(): Plugin {
  let webApp = false;
  let report = false;
  return {
    name: 'content-security-policy',
    apply: 'build',
    configResolved: (resolved) => {
      webApp = HOSTED_MODES.has(resolved.mode);
      // Only the test build sends its test reports to its own address (2026-11-15).
      report = resolved.mode === 'testbereich';
    },
    writeBundle: (options, bundle) => {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.html') || !options.dir) continue;
        const path = join(options.dir, file.fileName);
        writeFileSync(path, withCsp(readFileSync(path, 'utf8'), { webApp, report }));
      }
    },
  };
}

/**
 * The builds that are uploaded: the public app and the test folder. They carry the help pages and
 * are installable web apps (manifest, icons, service worker — Tobias 2026-11-15, „1b“).
 */
const HOSTED_MODES: ReadonlySet<string> = new Set(['production', 'testbereich']);

/** Manifest, icons and service worker next to the uploaded page (src/build/webApp.ts). */
function webAppFiles(config: AppConfig): Plugin {
  let outDir: string | undefined;
  let name = 'Fragebogen';
  return {
    name: 'web-app-files',
    apply: 'build',
    configResolved: (resolved) => {
      outDir = HOSTED_MODES.has(resolved.mode)
        ? resolve(resolved.root, resolved.build.outDir)
        : undefined;
      name = PREVIEW_TITLES[resolved.mode] ?? 'Fragebogen';
    },
    closeBundle: () => {
      if (outDir === undefined) return;
      const html = readFileSync(join(outDir, 'index.html'), 'utf8');
      writeWebAppFiles(outDir, html, { name, accent: config.colors?.accent ?? APP_ACCENT });
    },
  };
}

/** The app's own accent colour (styles.css `--accent`) where the configuration names none. */
const APP_ACCENT = '#1f5fa8';

/**
 * Writes the help pages next to the uploaded app (dist/hilfe/, dist-test/hilfe/) with the Kanzlei's
 * Impressum and Datenschutz from the configuration (Tobias 2026-11-15); docs/hilfe/ stays neutral.
 */
function helpPages(config: AppConfig): Plugin {
  let outDir: string | undefined;
  let linkTest = false;
  return {
    name: 'help-pages',
    apply: 'build',
    configResolved: (resolved) => {
      outDir = HOSTED_MODES.has(resolved.mode)
        ? resolve(resolved.root, resolved.build.outDir)
        : undefined;
      // Only for testers: how long a link may be (Tobias 2026-12-26).
      linkTest = resolved.mode === 'testbereich';
    },
    closeBundle: () => {
      if (outDir === undefined) return;
      const content = readHelpContent(fileURLToPath(new URL('./hilfe', import.meta.url)));
      writeHelpPages(join(outDir, 'hilfe'), content, legalLinks(config));
      if (linkTest) writeLinkTestPage(join(outDir, 'hilfe'));
    },
  };
}

// Kanzlei branding stays out of the public repo: config/kanzlei.local.json (gitignored) wins over
// the neutral example. An invalid file stops the build instead of shipping a broken link.
// Neither error quotes the file: the log of a published build is public (privateJson.ts).
const inCi = Boolean(process.env.CI);
const LOCAL_CONFIG = 'config/kanzlei.local.json';
const localConfig = new URL(LOCAL_CONFIG, import.meta.url);
const kanzleiConfig = parseAppConfig(
  existsSync(localConfig)
    ? readPrivateJson(localConfig, LOCAL_CONFIG)
    : JSON.parse(readFileSync(new URL('./config/kanzlei.example.json', import.meta.url), 'utf8')),
);
if (!kanzleiConfig.ok) {
  throw new Error(privateIssues('Kanzlei configuration', kanzleiConfig.issues, inCi));
}

// Mappings to payroll programs name the programs' fields and stay out of the public repo as well:
// config/export.local.json (gitignored) or none. An invalid file stops the build.
const LOCAL_EXPORT = 'config/export.local.json';
const localExport = new URL(LOCAL_EXPORT, import.meta.url);
const exportMappings = parseExportMappings(
  existsSync(localExport) ? readPrivateJson(localExport, LOCAL_EXPORT) : [],
);
if (!exportMappings.ok) {
  throw new Error(privateIssues(LOCAL_EXPORT, exportMappings.issues, inCi));
}

// The same for the values of a month (Tobias 2026-12-29): config/monatswerte.local.json or none.
const LOCAL_MONTH = 'config/monatswerte.local.json';
const localMonth = new URL(LOCAL_MONTH, import.meta.url);
const payrollFormat = existsSync(localMonth)
  ? parsePayrollFormat(readPrivateJson(localMonth, LOCAL_MONTH))
  : undefined;
if (payrollFormat?.ok === false) {
  throw new Error(privateIssues(LOCAL_MONTH, payrollFormat.issues, inCi));
}

/** The builds with the names of the payroll program: never the public app. */
const PAYROLL_MODES: ReadonlySet<string> = new Set(['kanzlei', 'drafts', 'testbereich']);

export default defineConfig(({ mode }) => ({
  // Relative asset paths so the single file also runs from file://
  base: './',
  plugins: [
    asciiReplacementChar(),
    pdfPictureDecoders(),
    react(),
    viteSingleFile(),
    previewTitle(),
    contentSecurityPolicy(),
    helpPages(kanzleiConfig.config),
    webAppFiles(kanzleiConfig.config),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(buildCommit()),
    __KANZLEI_CONFIG__: JSON.stringify(kanzleiConfig.config),
    // The hosted builds link their manifest and register the service worker (at https only).
    __WEB_APP__: JSON.stringify(HOSTED_MODES.has(mode)),
    // Only the Kanzlei build, the review preview and the test build (behind the login of the
    // test zone) carry the mapping — never the public app.
    __EXPORT_MAPPINGS__: JSON.stringify(PAYROLL_MODES.has(mode) ? exportMappings.mappings : []),
    __PAYROLL_FORMAT__: JSON.stringify(
      (PAYROLL_MODES.has(mode) ? payrollFormat?.format : undefined) ?? null,
    ),
  },
  build: {
    target: 'es2022',
    // The preload polyfill uses fetch(), which fails on file:// — everything is inlined anyway
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 5000,
  },
  // The dev server would bundle the worker before the plugin above sees it.
  optimizeDeps: { exclude: [WORKER_FILE] },
  // Only the test folder build carries the shared test page (Testumgebung, testrahmen/); every
  // other build gets a stand-in, so neither its code nor its styles reach the live app.
  resolve: {
    alias:
      mode === 'testbereich'
        ? []
        : [
            {
              find: './ui/testbereich/testbereich',
              replacement: fileURLToPath(
                new URL('./src/ui/testbereich/ohneTestbereich.ts', import.meta.url),
              ),
            },
          ],
  },
  server: { port: 5178, strictPort: true },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
    // forks again since Vitest 4.1.12 (4.1.8 ran 0 tests there). pdf.js needs it: under vmThreads it
    // fails with "Linked modules must use the same context" (2026-10-30).
    pool: 'forks',
    globals: true,
    // A test that asserts nothing, or a table without rows, is red instead of green unseen.
    expect: { requireAssertions: true },
    setupFiles: ['tests/support/strictTests.ts'],
    // `npm run test:coverage` (the CI; it needs more memory). The UI is left out: it is
    // run mainly by the end-to-end tests, in the built file, where nothing is measured; a few unit
    // tests (tests/static/, tests/io/) render single components or call its helpers.
    // Measured, a test takes several times as long: the script allows 30 instead of 5 seconds.
    coverage: {
      provider: 'v8',
      include: ['src/logic/**/*.ts', 'src/io/**/*.ts', 'src/build/**/*.ts', 'deploy/**/*.ts'],
      exclude: ['**/*.test.ts'],
      reporter: ['text', 'text-summary'],
      // Just below the first measurement in the CI (2026-12-23: 93.46, 88.49, 95.78, 95.68). One part
      // of the tests (`--shard`, the CI since 2026-12-25) measures only its share: the bounds hold
      // for the result put together from all parts (`--merge-reports`).
      thresholds: process.argv.some((argument) => argument.startsWith('--shard'))
        ? {}
        : { statements: 93, branches: 88, functions: 95, lines: 95 },
    },
  },
}));
