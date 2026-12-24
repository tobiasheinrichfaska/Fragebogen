// Findings of the audit of 2026-12-24 that only show in the running app: a file read slowly never
// replaces what was begun meanwhile, an emptied question can be skipped, a question left untouched
// stays unanswered, messages where they are seen, texts that fit the state, the keyboard focus after
// a button that goes with its entry. Fictitious data only.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  download,
  expectQuiet,
  formFields,
  heading,
  openApp,
  openTestApp,
  press,
  toOverview,
} from '../app';

const SOFORT = 'Personalfragebogen: Angaben für die Sofortmeldung';
const SUMMARY_LINK = 'Zur Zusammenfassung – alle Angaben ansehen und ändern';
const PAUSE_LINK = 'Unterbrechen – zur Übersicht (Angaben bleiben erhalten)';
const FAMILIENNAME = 'Wie lautet Ihr Familienname?';

const box = (app: Locator) => app.locator('.question input').first();
const questionnaire = (app: Locator) => app.locator('.app-header .muted');

/** Starts the Sofortmeldung as the person and confirms the notices up to the family name. */
async function personAtFamilyName(app: Locator): Promise<void> {
  await press(app, SOFORT);
  await app.getByRole('button', { name: 'Ich bin: Beschäftigte Person' }).click();
  for (let i = 0; i < 5; i++) {
    const current = await heading(app);
    if (current === FAMILIENNAME) return;
    await app.locator('.card input[type=checkbox]').check();
    await press(app, 'Weiter');
    await expect.poll(() => heading(app)).not.toBe(current);
  }
  throw new Error('the family name was not asked');
}

/** What has the keyboard focus: its tag and text. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return `${active?.tagName ?? ''} ${active?.textContent ?? ''}`.trim();
  });

/** Every file takes four seconds to read, as a scan does. */
const slowReading = (page: Page) =>
  page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function (this: Blob) {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      return read.call(this);
    };
  });

test('a file read slowly says so and never replaces what was begun meanwhile', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('zwischenstand.json'),
  );
  await press(app, 'Fragebogen schließen');

  const reading = app.getByRole('status').filter({ hasText: 'Wird gelesen …' });
  await expect(reading).toHaveCount(0);
  await app.locator('input[type=file]').setInputFiles(path);
  await expect(reading).toBeVisible();
  await personAtFamilyName(app);
  const begun = await questionnaire(app).textContent();
  await box(app).fill('Beispielname');
  await expect(app.locator('.banner-warning')).toContainText(
    '„zwischenstand.json“ wurde gelesen, aber nicht geöffnet',
  );
  expect(await questionnaire(app).textContent()).toBe(begun);
  await expect(box(app)).toHaveValue('Beispielname');

  // Nothing begun meanwhile: it opens as before.
  await app.getByRole('button', { name: 'Fragebogen verwerfen' }).click();
  await app.locator('input[type=file]').setInputFiles(path);
  await expect.poll(() => heading(app)).toBe('Wer füllt jetzt aus?');
  await expect(app.locator('.roles li').first()).toContainText('Weitermachen');
  await expectQuiet(page, found);
});

test('a file read slowly never replaces the Kanzlei inbox opened meanwhile', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('zwischenstand.json'),
  );
  await press(app, 'Fragebogen schließen');

  await app.locator('input[type=file]').setInputFiles(path);
  await press(app, 'Eingänge zusammenführen');
  await expect(app.locator('.banner-warning')).toContainText(
    '„zwischenstand.json“ wurde gelesen, aber nicht geöffnet',
  );
  await expect(app.getByRole('button', { name: 'Dateien hinzufügen …' })).toBeVisible();
  await expectQuiet(page, found);
});

test('„Vorerst überspringen“ works on an answer just deleted', async ({ page }) => {
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await box(app).fill('Musterfrau');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await press(app, 'Zurück');
  await expect.poll(() => heading(app)).toBe(FAMILIENNAME);
  await box(app).fill('');
  await press(app, 'Vorerst überspringen');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await expect(app.getByRole('group', { name: 'Fehlende Pflichtangaben' })).toContainText(
    'Familienname',
  );
  await expectQuiet(page, found);
});

test('„Vorerst überspringen“ works on a table whose rows were just removed', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'monatsmeldung-november-unterschrieben');
  await press(app, 'Neue Fassung beginnen');
  const table = formFields('lohnmeldung', true).find((field) => field.id === 'monatWerte');
  await app
    .locator('.summary-row')
    .filter({ has: page.locator('dt', { hasText: table?.label ?? '' }) })
    .getByRole('button', { name: 'ändern' })
    .click();
  await expect.poll(() => heading(app)).toBe(table?.question);
  const rows = app.locator('fieldset.table-row');
  while ((await rows.count()) > 0) {
    await rows
      .first()
      .getByRole('button', { name: /entfernen$/ })
      .click();
  }
  await press(app, 'Vorerst überspringen');
  await expect.poll(() => heading(app)).not.toBe(table?.question);
  await expectQuiet(page, found);
});

test('a link that leaves an untouched question does not answer it', async ({ page }, testInfo) => {
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('zwischenstand.json'),
  );
  // Never answered: the employer's name for the person can still be proposed there.
  expect(readFileSync(path, 'utf8')).not.toContain('"familienname":null');
  await expectQuiet(page, found);
});

test('search list: the entry marked with the arrow keys stays in sight', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'personalfragebogen-person-ab-geburtsdatum');
  await box(app).fill('17.05.1990');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Sind Sie in Deutschland geboren?');
  await press(app, 'Nein');
  await expect.poll(() => heading(app)).toBe('In welchem Staat sind Sie geboren?');
  const active = app.locator('.search-list li.active');
  const inSight = () =>
    active.evaluate((entry) => {
      const own = entry.getBoundingClientRect();
      const list = entry.parentElement?.getBoundingClientRect();
      return list !== undefined && own.top >= list.top && own.bottom <= list.bottom;
    });
  await app.getByRole('combobox').focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown');
  await expect.poll(inSight).toBe(true);
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowUp');
  await expect.poll(inSight).toBe(true);
  await expectQuiet(page, found);
});

test('Kanzlei: a file that could not be read is reported in sight', async ({ page }, testInfo) => {
  const { found, app } = await openTestApp(page);
  await press(app, 'Eingänge zusammenführen');
  const broken = testInfo.outputPath('kaputt.pdf');
  writeFileSync(broken, 'keine PDF');
  await app.locator('input[type=file]').first().setInputFiles(broken);
  await expect(app.getByRole('alert').filter({ hasText: 'kaputt.pdf' })).toBeVisible();
  await expectQuiet(page, found);
});

test('„Teilen hat nicht geklappt“ belongs to its file, not to the next message', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const media = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query === '(pointer: coarse)'
        ? ({ ...media(query), matches: true, media: query } as MediaQueryList)
        : media(query);
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: () => Promise.reject(new DOMException('no', 'NotAllowedError')),
    });
  });
  const { found, app } = await openApp(page);
  await press(app, SOFORT);
  await press(app, 'Zwischenstand speichern');
  await app.locator('.banner').getByRole('button', { name: 'Teilen' }).click();
  await expect(app.locator('.banner-success')).toContainText('Teilen hat nicht geklappt');
  await press(app, 'Fragebogen verwerfen');
  await expect(app.locator('.banner-success')).toContainText('Der Fragebogen wurde verworfen.');
  await expect(app.locator('.banner-success')).not.toContainText('Teilen hat nicht geklappt');
  await expectQuiet(page, found);
});

test('completing without a signature, and a done screen while another part is a draft', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsdatum');
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  await press(
    app.locator('.roles li').filter({ hasText: 'Arbeitgeber' }).first(),
    'Abschluss zurücknehmen',
  );
  await press(app, 'Weiter zum Abschluss');
  const signature = 'Das ist eine einfache elektronische Signatur.';
  const card = app.locator('.card');
  await app.getByRole('radio', { name: 'Unterschreiben', exact: true }).click();
  await expect(card).toContainText(signature);
  await expect(card).toContainText('Warum genügt das?');
  await app.getByRole('radio', { name: 'Ohne Unterschrift abschließen' }).click();
  await expect(card).not.toContainText(signature);
  await expect(card).not.toContainText('Warum genügt das?');
  await expect(card).toContainText('Ein Prüfwert zeigt später');
  await app.locator('label.confirm input').check();
  await app.getByRole('button', { name: 'Abschließen', exact: true }).click();

  // The person's part is still a draft: no PDF yet, and nothing tells to pass one on.
  await expect.poll(() => heading(app)).toBe('Arbeitgeber: abgeschlossen');
  await expect(app.getByRole('button', { name: 'PDF erstellen' })).toBeDisabled();
  await expect(card).not.toContainText('die PDF weiter');
  await expect(card).toContainText('Ein Teil ist noch nicht abgeschlossen.');
  await toOverview(app);
  await expect(app.getByRole('button', { name: 'PDF erstellen' })).toBeDisabled();
  await expectQuiet(page, found);
});

test('the focus stays on the card when the pressed button goes: interview', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsdatum');
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  // A voluntary question of the person: skipped, then left empty in the summary.
  await app
    .locator('.summary-row')
    .filter({ has: page.locator('dt', { hasText: 'Versicherungsnummer' }) })
    .getByRole('button', { name: 'ändern' })
    .click();
  await box(app).fill('');
  await press(app, 'Vorerst überspringen');
  await app.getByRole('button', { name: SUMMARY_LINK }).or(app.locator('h2')).first().waitFor();
  if ((await heading(app)) !== 'Zusammenfassung') {
    await app.getByRole('button', { name: SUMMARY_LINK }).click();
  }
  await app.getByRole('button', { name: 'leer lassen' }).press('Enter');
  await expect.poll(() => focused(page)).toBe('H2 Zusammenfassung');
  await expectQuiet(page, found);
});

test('the focus stays on the card when the pressed button goes: Kanzlei', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'kanzlei-zwei-fassungen');
  await app.getByRole('button', { name: 'Diese Fassung gilt' }).first().press('Enter');
  await expect.poll(() => focused(page)).toMatch(/^H2 Personalfragebogen: Angaben .* · /);
  await app.getByRole('button', { name: 'zurücknehmen' }).press('Enter');
  await expect.poll(() => focused(page)).toMatch(/^H2 Personalfragebogen: Angaben .* · /);
  await app.getByRole('button', { name: 'entfernen' }).first().press('Enter');
  await expect.poll(() => focused(page)).toBe('H2 Kanzlei: Eingänge zusammenführen');
  await expectQuiet(page, found);
});
