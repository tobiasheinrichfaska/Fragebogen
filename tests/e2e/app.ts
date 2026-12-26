// Shared steps of the end-to-end tests that took over the manual tests (Tobias 2026-11-08: "reduziere
// die Handtests auf die Dinge, die wir nicht mit virtuellen Browsern abbilden können"): the two
// builds, the test build opened at a start point of manual_tests/startpunkte/ (`?startpunkt=<id>`),
// answering questions by their heading, signing, downloads, the text of a PDF and the guards.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, type Locator, type Page } from '@playwright/test';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { guard, webAppFile, type Guard } from './guards';

/** The public build: published forms only. */
export const APP = fileURLToPath(new URL('../../dist/index.html', import.meta.url));
/** The test folder build: the test page next to the app, with every draft. */
export const TEST_APP = fileURLToPath(new URL('../../dist-test/index.html', import.meta.url));

const FORMS_DIR = fileURLToPath(new URL('../../forms/', import.meta.url));
const DRAFTS_DIR = fileURLToPath(new URL('../../form-drafts/', import.meta.url));

export interface Opened {
  found: Guard;
  /** The app's part of the page (in the test build the app sits next to the test page). */
  app: Locator;
}

/** The public build from file://, guarded. */
export async function openApp(page: Page, hash = ''): Promise<Opened> {
  expect(existsSync(APP), 'dist/index.html (npm run build)').toBe(true);
  const found = await guard(page);
  await page.goto(pathToFileURL(APP).href + hash);
  const app = page.locator('#root');
  await expect(app.locator('main')).toBeVisible();
  return { found, app };
}

/**
 * The test build from file://, guarded; with `startpunkt` the prepared questionnaire of that start
 * point is open at once, without it the app shows its start page.
 */
export async function openTestApp(page: Page, startpunkt?: string): Promise<Opened> {
  expect(existsSync(TEST_APP), 'dist-test/index.html (npm run build:test)').toBe(true);
  const found = await guard(page);
  const query = startpunkt === undefined ? '' : `?startpunkt=${encodeURIComponent(startpunkt)}`;
  await page.goto(pathToFileURL(TEST_APP).href + query);
  const app = page.locator('.tr-app');
  // On a phone the test page comes first unless a start point is opened.
  const tab = page.locator('.tr-reiter').getByRole('button', { name: 'App' });
  await expect(app.locator('main')).toBeAttached();
  if (startpunkt === undefined && (await tab.isVisible())) await tab.click();
  await expect(app.locator('main')).toBeVisible();
  return { found, app };
}

/** The address of a hosted build; nothing leaves the device. */
export const ORIGIN = 'https://fragebogen.test';

/**
 * A build at an https address, served by Playwright itself (anything else is refused), with the
 * guards of console and CSP: a link to pass on needs an address another device can open. `to` is
 * a path or a whole link.
 */
export async function openHosted(
  page: Page,
  build: string,
  to = '/',
): Promise<{ app: Locator; quiet: () => Promise<void> }> {
  const html = readFileSync(build);
  const found = await guard(page);
  const foreign: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url().split('#')[0]?.split('?')[0] ?? '';
    if (url === `${ORIGIN}/`) {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    }
    const file = webAppFile(url, { [`${ORIGIN}/`]: build });
    if (file) return route.fulfill(file);
    if (!/^(data|blob):/.test(url)) foreign.push(url);
    return route.abort();
  });
  await page.goto(to.startsWith(ORIGIN) ? to : `${ORIGIN}${to}`);
  const app = page.locator(build === TEST_APP ? '.tr-app' : '#root');
  await expect(app.locator('main')).toBeVisible();
  return {
    app,
    quiet: async () => {
      expect(foreign).toEqual([]);
      expect(found.external.filter((url) => !url.startsWith(`${ORIGIN}/`))).toEqual([]);
      expect(found.errors).toEqual([]);
      expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
    },
  };
}

/** Network, console and CSP only: the test page keeps its results in the browser on purpose. */
export async function expectQuiet(page: Page, found: Guard): Promise<void> {
  expect(found.external).toEqual([]);
  expect(found.errors).toEqual([]);
  expect(await page.evaluate(() => window.__cspViolations ?? [])).toEqual([]);
}

/** `text` as a literal part of a regular expression. */
export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Clicks the first enabled button or label whose text starts with the word(s) `text`: "Weiter"
 * never presses "Weitere Zeile: …" (a table step), "Ja" never "Jahr".
 */
export async function press(scope: Locator, text: string): Promise<void> {
  await scope
    .locator('button:not([disabled]), label')
    .filter({ hasText: new RegExp(`^\\s*${escape(text)}(?![\\p{L}\\p{N}])`, 'u') })
    .first()
    .click();
}

/**
 * From the done screen to the overview: „Gerät weitergeben – zur Übersicht“ while a part is
 * missing, „Zur Übersicht“ once every needed part is done (Tobias 2026-11-12; MT-20/MT-21 check
 * which one comes first).
 */
export async function toOverview(scope: Locator | Page): Promise<void> {
  await scope
    .getByRole('button', { name: /^(Gerät weitergeben – zur Übersicht|Zur Übersicht)$/ })
    .click();
}

/** The heading of the current step (its own text, without the badge or help next to it). */
export async function heading(scope: Locator | Page): Promise<string> {
  return scope
    .locator('.card h2')
    .first()
    .evaluate((element) => element.childNodes[0]?.textContent?.trim() ?? '');
}

interface FieldInfo {
  id: string;
  type: string;
  label: string;
  question?: string;
  options?: { id: string; label: string }[];
}

const versionKey = (file: string) =>
  file
    .slice(0, -'.json'.length)
    .split('.')
    .map((part) => part.padStart(6, '0'))
    .join('.');

/**
 * The fields of the newest version of a form as the build has it: `drafts` for the test build
 * (a draft is always newer than every published version), else the newest published one.
 */
export function formFields(formId: string, drafts: boolean): FieldInfo[] {
  const files = [FORMS_DIR, ...(drafts ? [DRAFTS_DIR] : [])].flatMap((dir) => {
    const folder = join(dir, formId);
    return existsSync(folder)
      ? readdirSync(folder)
          .filter((file) => file.endsWith('.json'))
          .map((file) => join(folder, file))
      : [];
  });
  const newest = files.sort((a, b) =>
    versionKey(a.split(/[\\/]/).pop() ?? '') < versionKey(b.split(/[\\/]/).pop() ?? '') ? -1 : 1,
  )[files.length - 1];
  if (newest === undefined) throw new Error(`no definition of ${formId}`);
  const form = JSON.parse(readFileSync(newest, 'utf8')) as { sections: { fields: FieldInfo[] }[] };
  return form.sections.flatMap((section) => section.fields);
}

/** Whether the question shown has an answer, e.g. a preselected one: it may be skipped, too (2026-12-26). */
export async function holdsAnswer(app: Locator): Promise<boolean> {
  const chosen = app.locator('.question [aria-checked=true], .question input:checked');
  if ((await chosen.count()) > 0) return true;
  const typed = app.locator('.question input:not([type=checkbox]), .question textarea').first();
  return (await typed.count()) > 0 && (await typed.inputValue()) !== '';
}

/** One question of a page that holds several (`jointPages`). */
export const jointQuestion = (app: Locator, id: string): Locator =>
  app.locator('.joint-question').filter({ has: app.page().locator(`#field-${id}-label`) });

/** Several questions on one page: only what differs from the preselection is touched, then „Weiter“. */
export async function passJointPage(
  app: Locator,
  fields: readonly FieldInfo[],
  answers: Readonly<Record<string, string>>,
): Promise<boolean> {
  if (!(await app.locator('.question.joint').isVisible())) return false;
  const current = await heading(app);
  for (const row of await app.locator('.joint-question').all()) {
    const label = (await row.locator('.master-question').getAttribute('id')) ?? '';
    const field = fields.find((one) => label === `field-${one.id}-label`);
    const value = field && answers[field.id];
    if (!value) continue;
    const text = field.options?.find((option) => option.id === value)?.label ?? value;
    await row.getByText(text, { exact: true }).click();
  }
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).not.toBe(current);
  return true;
}

/**
 * Answers every step with `answers` (by field id) until the summary or the question of `stopAt`.
 * Notices are confirmed with their check box. A choice is answered by its option id, a yes/no
 * question with "Ja"/"Nein", every other field by typing the text and "Weiter"; a field without an
 * answer is skipped ("Vorerst überspringen") or passed with "Weiter". Throws at an unknown step.
 */
export async function answerUntil(
  app: Locator,
  fields: readonly FieldInfo[],
  answers: Readonly<Record<string, string>>,
  stopAt?: string,
): Promise<void> {
  const byHeading = (current: string) =>
    fields.find((field) => {
      const text = (field.question ?? field.label).replace(
        / ?\{([a-zA-Z0-9]+)\}/g,
        (match, id: string) => `${match.startsWith(' ') ? ' ' : ''}„${answers[id] ?? ''}“`,
      );
      return text === current;
    });
  for (let i = 0; i < 120; i++) {
    const current = await heading(app);
    if (current === 'Zusammenfassung') return;
    if (stopAt !== undefined && (await jointQuestion(app, stopAt).count()) > 0) return;
    if (await passJointPage(app, fields, answers)) continue;
    const field = byHeading(current);
    if (stopAt !== undefined && field?.id === stopAt) return;
    if (!field) {
      const box = app.locator('.card input[type=checkbox]');
      if ((await box.count()) === 0) throw new Error(`unknown step "${current}"`);
      await box.first().check();
      await press(app, 'Weiter');
    } else {
      const value = answers[field.id];
      if (value === undefined || value === '') {
        const skip = app.getByRole('button', { name: 'Vorerst überspringen' });
        if ((await skip.isVisible()) && !(await holdsAnswer(app))) await skip.click();
        else await press(app, 'Weiter');
      } else if (field.type === 'choice') {
        await press(app, field.options?.find((option) => option.id === value)?.label ?? value);
      } else if (field.type === 'boolean') {
        await press(app, value);
      } else {
        await app.locator('.question input, .question textarea').first().fill(value);
        await press(app, 'Weiter');
      }
    }
    await expect.poll(() => heading(app)).not.toBe(current);
  }
  throw new Error('the summary was not reached');
}

/** Draws a signature with the mouse into the signature pad. */
export async function sign(page: Page): Promise<void> {
  const pad = page.locator('canvas.signature-pad');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (!box) throw new Error('no signature pad');
  const path: [number, number][] = [
    [0.1, 0.6],
    [0.2, 0.3],
    [0.3, 0.7],
    [0.4, 0.35],
    [0.5, 0.65],
    [0.6, 0.4],
    [0.7, 0.6],
  ];
  for (const [i, [fx, fy]] of path.entries()) {
    const x = box.x + box.width * fx;
    const y = box.y + box.height * fy;
    if (i === 0) {
      await page.mouse.move(x, y);
      await page.mouse.down();
    } else {
      await page.mouse.move(x, y, { steps: 4 });
    }
  }
  await page.mouse.up();
}

/** Clicks `button` in `scope` and saves the download to `path`; returns its suggested name too. */
export async function download(
  page: Page,
  scope: Locator,
  button: string,
  path: string,
): Promise<{ path: string; name: string }> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await press(scope, button);
      // „Mit Kennwort schützen?“ comes once per screen (2026-11-13); a test about the password
      // answers it itself (protect).
      if (button === 'PDF erstellen') await protect(page, 'Ohne Kennwort', { ifAsked: true });
    })(),
  ]);
  await file.saveAs(path);
  return { path, name: file.suggestedFilename() };
}

const PROTECTION = 'Mit Kennwort schützen?';

/**
 * Answers „Mit Kennwort schützen?“; „Mit Kennwort schützen“ returns the proposed password after
 * „Mit diesem Kennwort weiter“. `ifAsked`: only if the question comes (once per screen).
 */
export async function protect(
  page: Page,
  choice: 'Ohne Kennwort' | 'Mit Kennwort schützen',
  options: { ifAsked?: boolean } = {},
): Promise<string | undefined> {
  const dialog = page.getByRole('dialog', { name: PROTECTION });
  if (options.ifAsked) {
    try {
      await dialog.waitFor({ state: 'visible', timeout: 3000 });
    } catch {
      return undefined;
    }
  }
  await dialog.getByRole('button', { name: choice, exact: true }).click();
  if (choice === 'Ohne Kennwort') return undefined;
  const password = await dialog.getByLabel('Kennwort', { exact: true }).inputValue();
  await dialog.getByRole('button', { name: 'Mit diesem Kennwort weiter' }).click();
  return password;
}

/** „Link erstellen“ in „Als Link weitergeben“, answering the question if it comes. */
export async function requestLink(
  scope: Locator,
  choice: 'Ohne Kennwort' | 'Mit Kennwort schützen' = 'Ohne Kennwort',
): Promise<string | undefined> {
  const button = scope.getByRole('button', { name: 'Link erstellen', exact: true });
  if ((await button.count()) === 0) return undefined;
  await button.click();
  return protect(scope.page(), choice);
}

/** The text of every page of a PDF, one string per page. */
export async function pdfPages(path: string, password?: string): Promise<string[]> {
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(readFileSync(path)),
    ...(password === undefined ? {} : { password }),
  }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  return pages;
}
