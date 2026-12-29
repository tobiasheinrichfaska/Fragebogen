// The whole path with the built single file from file:// (step 10): the employer fills in and seals
// the Sofortmeldung, the person signs with the mouse, the PDF is created and opened again, and the
// Kanzlei reads it in and writes the PDF for the personnel file. Guards: no request leaves the
// device, no CSP violation, no console error, nothing left in the browser's storage.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { markersOf } from '../../deploy/publish/plan';
import {
  APP,
  escape,
  TEST_APP,
  formFields,
  heading,
  protect,
  requestLink,
  sign,
  toOverview,
} from './app';
import { expectClean, guard, rememberAccess, webAppFile } from './guards';

// The app starts the newest published version; its labels drive the steps.
const FORM_FIELDS = formFields('sofortmeldung', false);

// Fictitious data only.
const ANSWERS: Readonly<Record<string, string>> = {
  agFirma: 'Beispiel Bau GmbH',
  agBetriebsnummer: '12345671',
  // Asked from 1.1.0 on; unused while an older version is the newest published one.
  agBranche: 'bau',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agPersonalnummer: '',
  agBeschaeftigungsbeginn: '02.11.2026',
  familienname: 'Musterfrau',
  vorname: 'Erika',
  namensbestandteile: 'Nein',
  geburtsnameWieFamilienname: 'Ja',
  // Typed with a two-digit year (Tobias 2026-11-07: TTMMJJ); the app makes it 17.05.1990.
  geburtsdatum: '170590',
  geborenInDeutschland: 'Ja',
  geburtsort: 'Musterstadt',
  geschlecht: 'weiblich',
  deutscheStaatsangehoerigkeit: 'Ja',
  versicherungsnummer: '65 170590 M 520',
  anschriftAusland: 'Nein',
  strassenname: 'Musterweg',
  hausnummer: '1',
  anschriftZusatz: '',
  postleitzahl: '12345',
  wohnort: 'Musterstadt',
};

// The heading as the app shows it: `{id}` placeholders filled with the earlier answer („…“).
const FIELDS = new Map(
  FORM_FIELDS.map((field) => [
    (field.question ?? field.label).replace(
      / ?\{([a-zA-Z0-9]+)\}/g,
      (match, id: string) => `${match.startsWith(' ') ? ' ' : ''}„${ANSWERS[id] ?? ''}“`,
    ),
    field,
  ]),
);

// Unlike press in app.ts, any text after the words matches ("Weiter" also "Weitere …").
async function press(page: Page, text: string): Promise<void> {
  await page
    .locator('button:not([disabled]), label')
    .filter({ hasText: new RegExp(`^\\s*${escape(text)}`) })
    .first()
    .click();
}

/** Answers every step of the interview with ANSWERS until the summary (or the question stopAt). */
async function answerUntilSummary(page: Page, stopAt?: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const current = await heading(page);
    if (current === 'Zusammenfassung') return;
    if (stopAt !== undefined && FIELDS.get(current)?.id === stopAt) return;
    if (current.startsWith('Datenschutz') || current.startsWith('Hinweis')) {
      await press(page, 'Ich habe den Hinweis gelesen.');
      await press(page, 'Weiter');
      await expect.poll(() => heading(page)).not.toBe(current);
      continue;
    }
    const field = FIELDS.get(current);
    if (!field) throw new Error(`unknown question "${current}"`);
    const value = ANSWERS[field.id] ?? '';
    if (field.type === 'choice') {
      await press(page, field.options?.find((option) => option.id === value)?.label ?? value);
    } else if (field.type === 'boolean') {
      await press(page, value);
    } else {
      await page.locator('.question input, .question textarea').first().fill(value);
      await press(page, 'Weiter');
    }
    await expect.poll(() => heading(page)).not.toBe(current);
  }
  throw new Error('the summary was not reached');
}

// Unlike download in app.ts: the page as scope, and this file's press.
async function download(page: Page, button: string, path: string): Promise<string> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await press(page, button);
      if (button === 'PDF erstellen') await protect(page, 'Ohne Kennwort', { ifAsked: true });
    })(),
  ]);
  await file.saveAs(path);
  return path;
}

test('employer, person with a drawn signature, PDF, reopen, Kanzlei — all on this device', async ({
  page,
  browserName,
}, testInfo) => {
  // WebKit writes and reads the PDF several times slower: 1.5 to 3.3 min for the same code
  // (2026-11-05), so the 180 s limit failed under load although nothing was wrong.
  test.slow(browserName === 'webkit', 'PDF written and read again in WebKit');
  const found = await guard(page);
  await page.goto(pathToFileURL(APP).href);
  await expect(page.locator('main')).toContainText('Neuer Fragebogen');

  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Weiter zum Abschluss');
  await press(page, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(page, 'Ohne Unterschrift abschließen');
  await press(page, 'Abschließen');
  await toOverview(page);

  await press(page, 'Ich bin: Beschäftigte Person');
  await answerUntilSummary(page);
  await expect(page.locator('main')).toContainText('17.05.1990');
  await press(page, 'Weiter zum Abschluss');
  await press(page, 'Ich versichere, dass meine Angaben richtig und vollständig sind.');
  await sign(page);
  await press(page, 'Unterschreiben und abschließen');
  await toOverview(page);
  await expect(page.locator('main')).toContainText('Vollständig');

  const pdf = await download(page, 'PDF erstellen', testInfo.outputPath('sofortmeldung.pdf'));
  expect(statSync(pdf).size).toBeGreaterThan(10_000);

  await press(page, 'Fragebogen schließen');
  await page.locator('input[type=file]').first().setInputFiles(pdf);
  await expect(page.locator('main')).toContainText(
    'Geprüft: Alle abgeschlossenen Teile sind unverändert seit ihrem Abschluss.',
  );

  await press(page, 'Fragebogen schließen');
  await press(page, 'Eingänge zusammenführen');
  await page.locator('input[type=file]').first().setInputFiles(pdf);
  await expect(page.locator('main')).toContainText('Vollständig und ohne Widersprüche.');
  const personnelFile = await download(
    page,
    'PDF zur Ablage',
    testInfo.outputPath('personalakte.pdf'),
  );
  expect(statSync(personnelFile).size).toBeGreaterThan(10_000);
  // The Kanzlei's PDF for its files is never protected: PDF/A, no encryption.
  const filed = readFileSync(personnelFile).toString('latin1');
  expect(filed).toMatch(/pdfaid/);
  expect(filed).not.toContain('/Encrypt');

  await expectClean(page, found);
});

test('a PDF passed on with a password asks for it when read in (Tobias 2026-11-06)', async ({
  page,
  browserName,
}, testInfo) => {
  test.slow(browserName === 'webkit', 'PDF written and read again in WebKit');
  const found = await guard(page);
  await page.goto(pathToFileURL(APP).href);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Weiter zum Abschluss');
  await press(page, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(page, 'Ohne Unterschrift abschließen');
  await press(page, 'Abschließen');
  // „Mit Kennwort schützen?“ is asked when the PDF is requested (2026-11-13).
  let password = '';
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await press(page, 'PDF erstellen');
      password = (await protect(page, 'Mit Kennwort schützen')) ?? '';
    })(),
  ]);
  expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  const pdf = testInfo.outputPath('geschuetzt.pdf');
  await file.saveAs(pdf);
  await expect(page.locator('main')).toContainText('mit Kennwort geschützt');
  const raw = readFileSync(pdf).toString('latin1');
  expect(raw).toContain('/Encrypt');
  expect(raw).not.toMatch(/pdfaid/);

  await toOverview(page);
  await press(page, 'Fragebogen schließen');
  await page.locator('input[type=file]').first().setInputFiles(pdf);
  const dialog = page.getByRole('dialog', { name: 'Geschützte PDF' });
  await expect(dialog).toContainText('ist mit einem Kennwort geschützt');
  await dialog.getByLabel('Kennwort').fill('falsch-falsch');
  await press(page, 'Öffnen');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Das Kennwort passt nicht zu dieser PDF. Bitte prüfen Sie es und geben Sie es noch einmal ein.',
  );
  // Typed in capitals and without hyphens: the app still finds the password.
  await dialog.getByLabel('Kennwort').fill(password.replace(/-/g, '').toUpperCase());
  await press(page, 'Öffnen');
  await expect(page.locator('main')).toContainText('Die PDF war mit einem Kennwort geschützt.');
  await expect(page.locator('main')).toContainText(
    'Geprüft: Alle abgeschlossenen Teile sind unverändert seit ihrem Abschluss.',
  );
  await expect(page.locator('main')).not.toContainText(
    'mit einem anderen Programm neu gespeichert',
  );

  // Given up: the file stays unopened, and the reason is shown.
  await press(page, 'Fragebogen schließen');
  await page.locator('input[type=file]').first().setInputFiles(pdf);
  await press(page, 'Abbrechen');
  await expect(page.locator('main')).toContainText(
    '„geschuetzt.pdf“ ist mit einem Kennwort geschützt. Ohne das Kennwort lässt sich die PDF nicht öffnen.',
  );

  // The Kanzlei inbox asks too.
  await press(page, 'Eingänge zusammenführen');
  await page.locator('input[type=file]').first().setInputFiles(pdf);
  await page.getByRole('dialog', { name: 'Geschützte PDF' }).getByLabel('Kennwort').fill(password);
  await press(page, 'Öffnen');
  await expect(page.locator('main')).toContainText('Die PDF war mit einem Kennwort geschützt.');
  await expectClean(page, found);
});

/** The public build at an https address, served by Playwright itself; anything else is refused. */
const ORIGIN = 'https://fragebogen.test';
async function serveHosted(page: Page): Promise<string[]> {
  await rememberAccess(page);
  const html = readFileSync(APP);
  const foreign: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url().split('#')[0] ?? '';
    if (url === `${ORIGIN}/`) {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    }
    const file = webAppFile(url, { [`${ORIGIN}/`]: APP });
    if (file) return route.fulfill(file);
    if (!/^(data|blob):/.test(url)) foreign.push(url);
    return route.abort();
  });
  page.on('dialog', (dialog) => void dialog.accept());
  return foreign;
}

test('the employer part passes on as a link and opens on another device (Tobias 2026-11-05)', async ({
  page,
  browser,
}) => {
  const foreign = await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Weiter zum Abschluss');
  await press(page, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(page, 'Ohne Unterschrift abschließen');
  await press(page, 'Abschließen');
  await expect(page.getByRole('heading', { name: 'Als Link weitergeben' })).toBeVisible();
  await requestLink(page.locator('main'));
  const link = await page.getByLabel('Link zur Weitergabe').inputValue();
  expect(link).toMatch(/^https:\/\/fragebogen\.test\/#weitergabe=3&pruef=[0-9a-f]{16}&daten=/);

  const other = await browser.newContext();
  const device = await other.newPage();
  const foreignThere = await serveHosted(device);
  await device.goto(link);
  await expect(device.locator('main')).toContainText(
    'Geprüft: Alle abgeschlossenen Teile sind unverändert seit ihrem Abschluss.',
  );
  await expect(device.locator('main')).toContainText('Aus einem Link zur Weitergabe geöffnet.');
  await expect(device.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
  // Nothing done yet: nothing is kept in the browser, and a reload still finds the link (audit
  // 2026-12-25: it led to the plain start page).
  expect(await device.evaluate(() => localStorage.getItem('fragebogen-angefangen'))).toBeNull();
  await device.reload();
  await expect(device.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
  await press(device, 'Ich bin: Beschäftigte Person');
  await expect(device.locator('.card h2').first()).not.toHaveText('Wer füllt jetzt aus?');
  // The answers do not stay in the address bar.
  await expect.poll(() => device.url()).toBe(`${ORIGIN}/`);

  // A cut-off link (opened afresh, as from a mail).
  await device.goto('about:blank');
  await device.goto(link.slice(0, -30));
  await expect(device.locator('main')).toContainText(
    'Link zur Weitergabe: Der Link ist unvollständig oder beschädigt',
  );
  await other.close();
  expect(foreign).toEqual([]);
  expect(foreignThere).toEqual([]);
});

test('an unsealed part passes on as a Zwischenstand link and is continued elsewhere (Tobias 2026-11-26)', async ({
  page,
  browser,
}) => {
  const foreign = await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Unterbrechen – zur Übersicht (Angaben bleiben erhalten)');
  await expect(page.getByRole('button', { name: 'PDF erstellen' })).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Als Link weitergeben' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Zwischenstand als Link' })).toBeVisible();
  await requestLink(page.locator('main'));
  const link = await page.getByLabel('Link zum Zwischenstand').inputValue();
  expect(link).toMatch(/^https:\/\/fragebogen\.test\/#weitergabe=3&pruef=[0-9a-f]{16}&daten=/);

  const other = await browser.newContext();
  const device = await other.newPage();
  const foreignThere = await serveHosted(device);
  await device.goto(link);
  await expect(device.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
  await press(device, 'Weitermachen');
  // Every answer came along: the summary lets the draft be closed on this device.
  await press(device, 'Zur Zusammenfassung – alle Angaben ansehen und ändern');
  await expect(device.getByRole('button', { name: 'Weiter zum Abschluss' })).toBeVisible();
  await other.close();
  expect(foreign).toEqual([]);
  expect(foreignThere).toEqual([]);
});

// Discarding a draft (2026-12-24) changes the questionnaire on the overview: until the new link was
// encrypted, the old one still stood there as „Link zur Weitergabe“, the draft in it.
test('a protected link goes with the discarded draft it carries', async ({ page }) => {
  // serveHosted accepts the question before discarding.
  const foreign = await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Weiter zum Abschluss');
  await press(page, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(page, 'Ohne Unterschrift abschließen');
  await press(page, 'Abschließen');
  await toOverview(page);
  await press(page, 'Neue Fassung beginnen');
  await press(page, 'Unterbrechen – zur Übersicht (Angaben bleiben erhalten)');
  await requestLink(page.locator('main'), 'Mit Kennwort schützen');
  const old = await page.getByLabel('Link zum Zwischenstand').inputValue();
  expect(old).toContain('#weitergabe=4&');
  const shown = await page.evaluate(async () => {
    const discard = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Entwurf verwerfen',
    );
    discard?.click();
    // React has drawn the overview without the draft; the encryption takes much longer.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return {
      discarded: document.body.textContent?.includes('Der Entwurf wurde verworfen.'),
      links: [...document.querySelectorAll('input')].map((input) => input.value),
    };
  });
  expect(shown.discarded).toBe(true);
  expect(shown.links).not.toContain(old);
  await expect(page.getByLabel('Link zur Weitergabe')).toHaveValue(/#weitergabe=4&/);
  expect(await page.getByLabel('Link zur Weitergabe').inputValue()).not.toBe(old);
  expect(foreign).toEqual([]);
});

// Audit 2026-12-23, cycle 9: the protected Zwischenstand link said „Kennwort oben“ with no password
// above it, and „ändern“ was out of reach while nothing was sealed.
test('a protected Zwischenstand link stands under its password, which „ändern“ replaces', async ({
  page,
  browser,
}) => {
  const foreign = await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Unterbrechen – zur Übersicht (Angaben bleiben erhalten)');
  const main = page.locator('main');
  const password = (await requestLink(main, 'Mit Kennwort schützen')) ?? '';
  expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await expect(main).toContainText('Geschützt mit dem Kennwort oben');
  const shown = main.getByLabel('Kennwort', { exact: true });
  await expect(shown).toHaveValue(password);
  const field = main.getByLabel('Link zum Zwischenstand');
  await expect(field).toHaveValue(/#weitergabe=\d&pruef=[0-9a-f]{16}&daten=[A-Za-z0-9_-]+$/);
  const first = await field.inputValue();

  await main.getByRole('button', { name: 'ändern', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
  await dialog.getByRole('button', { name: 'Mit Kennwort schützen', exact: true }).click();
  await dialog.getByRole('button', { name: 'Neues Kennwort' }).click();
  const changed = await dialog.getByLabel('Kennwort', { exact: true }).inputValue();
  expect(changed).not.toBe(password);
  await dialog.getByRole('button', { name: 'Mit diesem Kennwort weiter' }).click();
  await expect(shown).toHaveValue(changed);
  await expect(field).not.toHaveValue(first);
  const link = await field.inputValue();

  const other = await browser.newContext();
  const device = await other.newPage();
  const foreignThere = await serveHosted(device);
  await device.goto(link);
  await expect(device.getByRole('heading', { name: 'Geschützter Link' })).toBeVisible();
  const typed = device.getByLabel('Kennwort', { exact: true });
  await typed.fill(password);
  await press(device, 'Öffnen');
  await expect(device.getByRole('alert')).toHaveText(
    'Das Kennwort passt nicht zu diesem Link. Bitte prüfen Sie es und geben Sie es noch einmal ein.',
  );
  await typed.fill(changed);
  await press(device, 'Öffnen');
  await expect(device.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
  await expect(device.getByRole('button', { name: 'Weitermachen' })).toBeVisible();
  await other.close();
  expect(foreign).toEqual([]);
  expect(foreignThere).toEqual([]);
});

test('a link passed on with a password opens only with it (Tobias 2026-11-06)', async ({
  page,
  browser,
}) => {
  const foreign = await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Weiter zum Abschluss');
  await press(page, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(page, 'Ohne Unterschrift abschließen');
  await press(page, 'Abschließen');
  const password = (await requestLink(page.locator('main'), 'Mit Kennwort schützen')) ?? '';
  expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  const field = page.getByLabel('Link zur Weitergabe');
  await expect(field).toHaveValue(/#weitergabe=4&pruef=[0-9a-f]{16}&daten=[A-Za-z0-9_-]+$/);
  const link = await field.inputValue();

  const other = await browser.newContext();
  const device = await other.newPage();
  const foreignThere = await serveHosted(device);
  await device.goto(link);
  await expect(device.getByRole('heading', { name: 'Geschützter Link' })).toBeVisible();
  const typed = device.getByLabel('Kennwort', { exact: true });
  await typed.fill('falsch-falsch');
  await press(device, 'Öffnen');
  await expect(device.getByRole('alert')).toHaveText(
    'Das Kennwort passt nicht zu diesem Link. Bitte prüfen Sie es und geben Sie es noch einmal ein.',
  );
  // Read out on the phone and typed with a capital letter: still the same password.
  await typed.fill(password.toUpperCase());
  await press(device, 'Öffnen');
  await expect(device.locator('main')).toContainText(
    'Geprüft: Alle abgeschlossenen Teile sind unverändert seit ihrem Abschluss.',
  );
  await expect(device.locator('main')).toContainText(
    'Aus einem geschützten Link zur Weitergabe geöffnet.',
  );
  await expect(device.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
  // The link leaves the address with the first thing done, as without a password.
  expect(device.url()).toBe(link);
  await press(device, 'Ich bin: Beschäftigte Person');
  await expect.poll(() => device.url()).toBe(`${ORIGIN}/`);

  // Set aside without the password: the app starts empty and forgets the link.
  await device.goto('about:blank');
  await device.goto(link);
  await press(device, 'Ohne diesen Link weiter');
  await expect(device.getByRole('heading', { name: 'Geschützter Link' })).toHaveCount(0);
  expect(device.url()).toBe(`${ORIGIN}/`);
  await other.close();
  expect(foreign).toEqual([]);
  expect(foreignThere).toEqual([]);
});

test('the overview offers PDF and link right under the roles (test report 2026-11-06)', async ({
  page,
}) => {
  // "Ich komme nicht mehr an das PDF": the buttons stood below "Gültigkeit und Grenzen".
  const foreign = await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page);
  await press(page, 'Weiter zum Abschluss');
  // Everything the closing covers stands above the confirmation (MT-122, Tobias 2026-11-06).
  const overview = page.getByLabel('Was Sie abschließen');
  await expect(overview).toContainText('Beispiel Bau GmbH');
  const confirmation = page.locator('label.confirm');
  expect((await overview.boundingBox())?.y ?? 1).toBeLessThan(
    (await confirmation.boundingBox())?.y ?? 0,
  );
  await press(page, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(page, 'Ohne Unterschrift abschließen');
  await press(page, 'Abschließen');
  await toOverview(page);
  await expect(page.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
  const pdf = page.getByRole('button', { name: 'PDF erstellen' });
  await expect(pdf).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Als Link weitergeben' })).toBeVisible();
  await requestLink(page.locator('main'));
  await expect(page.getByLabel('Link zur Weitergabe')).toHaveValue(/#weitergabe=3&/);
  const top = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())?.y ?? 0;
  expect(await top(pdf)).toBeLessThan(
    await top(page.getByRole('heading', { name: 'Gültigkeit und Grenzen' })),
  );
  expect(foreign).toEqual([]);
});

test('"Alle Daten auf diesem Gerät löschen" always asks first (test reports 2026-11-01 and 11-06)', async ({
  page,
}) => {
  const found = await guard(page);
  page.removeAllListeners('dialog');
  const asked: string[] = [];
  let agree = false;
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void (agree ? dialog.accept() : dialog.dismiss());
  });
  await page.goto(pathToFileURL(APP).href);
  await press(page, 'Alle Daten auf diesem Gerät löschen');
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatch(/^Alle Daten auf diesem Gerät löschen\?/);
  // "Abbrechen" leaves everything as it was.
  await expect(
    page.getByRole('button', { name: 'Alle Daten auf diesem Gerät löschen' }),
  ).toBeVisible();
  agree = true;
  await Promise.all([
    page.waitForEvent('load'),
    press(page, 'Alle Daten auf diesem Gerät löschen'),
  ]);
  expect(asked).toHaveLength(2);
  await expectClean(page, found);
});

test('a master-data link made on the start page fills the next questionnaire', async ({ page }) => {
  const found = await guard(page);
  await page.goto(pathToFileURL(APP).href);
  await press(page, 'Stammdaten-Link erstellen oder ändern');
  const form = page.locator('.master-link-form');
  // First what the link opens, then only that form's data (Tobias 2026-11-05).
  await expect(form).toContainText('Wählen Sie zuerst, was der Link öffnen soll.');
  await expect(form.locator('#master-firma')).toHaveCount(0);
  await form.locator('#master-opens').selectOption('sofortmeldung');
  await form.locator('#master-firma').fill('Beispiel Bau GmbH');
  await form.locator('#master-betriebsnummer').fill('1234 567X');
  await expect(form).toContainText('Bitte erst die markierten Angaben berichtigen.');
  await form.locator('#master-betriebsnummer').fill('1234 5671');
  const link = form.getByLabel('Stammdaten-Link');
  await expect(link).toHaveValue(
    /#stammdaten=1&formular=sofortmeldung&betriebsnummer=12345671&firma=Beispiel\+Bau\+GmbH$/,
  );
  // The SEPA-Mandat has none of these data: they stay out of its link, and the page says so.
  await form.locator('#master-opens').selectOption('sepa-mandat');
  await expect(form.locator('#master-firma')).toHaveCount(0);
  await expect(form).toContainText('Nicht in diesem Link, weil sie zu anderen Formularen gehören:');
  await expect(link).toHaveValue(/#stammdaten=1&formular=sepa-mandat$/);
  // The start page takes the data of every form.
  await form.locator('#master-opens').selectOption('');
  await expect(link).toHaveValue(
    /#stammdaten=1&betriebsnummer=12345671&firma=Beispiel\+Bau\+GmbH$/,
  );
  await form.locator('#master-opens').selectOption('sofortmeldung');
  await expect(link).toHaveValue(
    /#stammdaten=1&formular=sofortmeldung&betriebsnummer=12345671&firma=Beispiel\+Bau\+GmbH$/,
  );

  // Opened like a bookmark in the same tab: only the fragment moves, and the app starts anew by
  // itself (bug 2026-11-17; this test reloaded by hand before). Only the fragment is used — a build
  // with an app address points the link to the hosted app, which this test must never load.
  const url = await link.inputValue();
  await page.goto(pathToFileURL(APP).href + url.slice(url.indexOf('#')));
  await expect(page.locator('main')).toContainText(
    'Neuer Fragebogen „Personalfragebogen: Angaben für die Sofortmeldung“ aus Ihrem Lesezeichen.',
  );
  await press(page, 'Ich bin: Arbeitgeber');
  await expect(page.locator('main')).toContainText(
    'Die Antworten aus Ihrem Link stehen schon da und werden nicht mehr gefragt.',
  );
  await press(page, 'Zur Zusammenfassung');
  const firm = page.locator('.summary-row').filter({ hasText: 'Firma des Arbeitgebers' });
  await expect(firm).toContainText('Beispiel Bau GmbH');
  await expect(firm).toContainText('vorbelegt aus Ihrem Stammdaten-Link');
  await firm.getByRole('button', { name: 'ändern' }).click();
  await expect(page.locator('.question input').first()).toHaveValue('Beispiel Bau GmbH');
  await expect(page.locator('main')).toContainText('Vorbelegt aus Ihrem Stammdaten-Link');

  await expectClean(page, found);
});

test('the dots of a date show before they are typed (the iPhone keypad has none)', async ({
  page,
}) => {
  // iPhone test reports 2026-11-04: the keypad offers digits and a comma only, and nothing showed
  // that the digits alone are enough.
  const found = await guard(page);
  await page.goto(pathToFileURL(APP).href);
  await press(page, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(page, 'Ich bin: Arbeitgeber');
  await answerUntilSummary(page, 'agBeschaeftigungsbeginn');
  const input = page.locator('.question .masked input');
  const mask = page.locator('.question .mask');
  await input.fill('');
  await expect(mask).toHaveText('TT.MM.JJJJ');
  await input.pressSequentially('0211');
  await expect(input).toHaveValue('02.11');
  await expect(mask).toHaveText('02.11.JJJJ');
  await input.pressSequentially('2026');
  await expect(input).toHaveValue('02.11.2026');
  await expect(mask).toHaveCount(0);
  await input.fill('');
  await input.pressSequentially('2,11,2026');
  await expect(input).toHaveValue('2.11.2026');
  // A two-digit year only where the day cannot be after today (2026-11-07): not the start.
  await input.fill('');
  await input.pressSequentially('021126');
  await press(page, 'Weiter');
  await expect(
    page.getByText('Bitte das Jahr vierstellig eingeben, z. B. 02.11.2026.'),
  ).toBeVisible();
  await input.fill('');
  await input.pressSequentially('2,11,2026');

  // The device's date picker (tests cannot tap the native wheels; they set its value).
  const picker = page.getByLabel('Datum im Kalender wählen');
  await expect(picker).toHaveValue('2026-11-02');
  await picker.fill('2026-11-09');
  await expect(input).toHaveValue('09.11.2026');
  await press(page, 'Weiter');
  await expect.poll(() => heading(page)).not.toBe('An welchem Tag beginnt die Beschäftigung?');
  await expectClean(page, found);
});

test('the Content-Security-Policy refuses a request to the internet', async ({ page }) => {
  await guard(page);
  await page.goto(pathToFileURL(APP).href);
  await expect(page.locator('main')).toContainText('Neuer Fragebogen');
  const outcome = await page.evaluate(() =>
    fetch('https://example.org/').then(
      () => 'sent',
      () => 'refused',
    ),
  );
  expect(outcome).toBe('refused');
  await expect
    .poll(() => page.evaluate(() => window.__cspViolations ?? []))
    .toEqual(expect.arrayContaining([expect.stringContaining('connect-src')]));
});

test('the built file carries the policy and loads nothing from outside', () => {
  const html = readFileSync(APP, 'utf8');
  expect(html).toMatch(/<meta http-equiv="Content-Security-Policy" content="default-src 'none';/);
  expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+rel="stylesheet"/);
});

test('the hosted build carries no test page (test folder build only)', () => {
  const html = readFileSync(APP, 'utf8');
  // "Testbereich" may appear: the start page links to the test folder when configured. Since
  // 2026-11-15 the test page is the shared one of Testumgebung (testrahmen/).
  for (const marker of ['tr-huelle', 'testrahmen:', 'Bericht senden']) {
    expect(html.includes(marker), marker).toBe(false);
  }
});

test('the hosted build carries no mapping to a payroll program (the public app never does)', () => {
  // A mapping names the program's fields (config/export.local.json, gitignored); only the
  // Kanzlei build, the review preview and the test build (behind the login of the test zone) bundle
  // it. The markers come from the local file itself, so this public test names none of them; without
  // the file there is nothing that could leak.
  const local = fileURLToPath(new URL('../../config/export.local.json', import.meta.url));
  test.skip(!existsSync(local), 'needs config/export.local.json');
  const html = readFileSync(APP, 'utf8');
  const markers = (
    JSON.parse(readFileSync(local, 'utf8')) as { records: { mask: string }[] }[]
  ).flatMap((mapping) => mapping.records.map((record) => record.mask));
  expect(markers.length).toBeGreaterThan(0);
  for (const marker of new Set(markers)) expect(html.includes(marker), marker).toBe(false);
});

test('the hosted build carries no description of the monthly values either', () => {
  const local = fileURLToPath(new URL('../../config/monatswerte.local.json', import.meta.url));
  test.skip(!existsSync(local), 'needs config/monatswerte.local.json');
  // What the workflow looks for before it publishes; the test build has every one of them.
  const markers = markersOf(readFileSync(local, 'utf8')) ?? [];
  expect(markers.length).toBeGreaterThan(5);
  const [live, tested] = [APP, TEST_APP].map((file) => readFileSync(file, 'utf8'));
  for (const marker of markers) {
    expect(live?.includes(marker), 'public app').toBe(false);
    expect(tested?.includes(marker), 'test build').toBe(true);
  }
});
