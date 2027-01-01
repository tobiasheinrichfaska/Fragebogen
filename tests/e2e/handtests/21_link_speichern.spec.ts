// „Als Link speichern“ on every page (Tobias 2027-01-01: „dass der Fragebogen jederzeit mit einem Link
// gespeichert werden kann“): what is typed goes along, the link opens the part where it goes on, and the
// questionnaire counts as saved. Fictitious data only.
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  answerUntil,
  APP,
  formFields,
  heading,
  openHosted,
  press,
  protect,
  TEST_APP,
} from '../app';

const PERSONAL = formFields('personalfragebogen', false);
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Als Link speichern' });
const saveButton = (app: Locator) => app.getByRole('button', { name: 'Als Link speichern' });

const clipboardWorks = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.resolve() },
    });
  });

/** Presses the button, answers the question if it comes, copies the link and goes back. */
async function saved(page: Page, app: Locator): Promise<string> {
  await saveButton(app).click();
  await protect(page, 'Ohne Kennwort', { ifAsked: true });
  const dialog = dialogOf(page);
  const link = await dialog.getByLabel('Link zum Weitermachen').inputValue();
  await dialog.getByRole('button', { name: 'Kopieren' }).click();
  await expect(dialog).toContainText('Link kopiert.');
  await dialog.getByRole('button', { name: 'Zurück zum Fragebogen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(saveButton(app)).toBeFocused();
  return link;
}

/** Whether closing the page would ask first. */
const wouldAsk = (page: Page) =>
  page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

test('a question saves with what is typed and goes on there on another device', async ({
  page,
  browser,
}) => {
  await clipboardWorks(page);
  const bookmark = '/#stammdaten=1&formular=personalfragebogen&feld.agStundenlohn=15.50&ende=1';
  const { app, quiet } = await openHosted(page, APP, bookmark);
  await press(app, 'Ich bin: Arbeitgeber');
  const firm = 'Wie lautet die Firma des Arbeitgebers?';
  for (let i = 0; i < 6 && (await heading(app)) !== firm; i++) {
    const before = await heading(app);
    await app.locator('.card .nav button.primary').click();
    await expect.poll(() => heading(app)).not.toBe(before);
  }
  const box = app.locator('.question input').first();
  await box.fill('Beispiel Bau GmbH');
  await expect.poll(() => wouldAsk(page)).toBe(true);
  const link = await saved(page, app);
  // Still at the question, saved: nothing is lost by closing the page now.
  expect(await heading(app)).toBe(firm);
  await expect(box).toHaveValue('Beispiel Bau GmbH');
  await expect.poll(() => wouldAsk(page)).toBe(false);
  await box.fill('Beispiel Bau AG');
  await expect.poll(() => wouldAsk(page)).toBe(true);
  // A second link is made of the newer answer, without another question about the password.
  await saveButton(app).click();
  const newer = await dialogOf(page).getByLabel('Link zum Weitermachen').inputValue();
  expect(newer).not.toBe(link);
  await quiet();

  const other = await browser.newPage({ serviceWorkers: 'block' });
  const opened = await openHosted(other, APP, link);
  await expect(opened.app).toContainText('Hier geht es mit Ihrem gespeicherten Stand weiter.');
  await expect(opened.app).toContainText('Sie füllen aus als: Arbeitgeber');
  await expect(opened.app.getByText('Wer füllt jetzt aus?')).toHaveCount(0);
  expect(await heading(opened.app)).not.toBe(firm);
  expect(await heading(opened.app)).not.toBe('Zusammenfassung');
  await press(opened.app, 'Zur Zusammenfassung');
  await expect(
    opened.app.locator('.summary-row').filter({ hasText: 'Beispiel Bau GmbH' }),
  ).toHaveCount(1);
  // The bookmark of the first device still fills what its questions open later.
  await press(opened.app, 'Unterbrechen');
  await press(opened.app, 'Weitermachen');
  await answerUntil(opened.app, PERSONAL, { agEntgeltArt: 'stundenlohn' });
  await expect(opened.app.locator('.summary-row').filter({ hasText: '15,50' })).toHaveCount(1);
  await opened.quiet();
  await other.close();
});

test('the signature page saves too, with a password if wanted', async ({ page }) => {
  await clipboardWorks(page);
  const { app, quiet } = await openHosted(
    page,
    TEST_APP,
    '/?startpunkt=sofortmeldung-zum-unterschreiben',
  );
  await press(app, 'Weiter zum Abschluss');
  await saveButton(app).click();
  await protect(page, 'Mit Kennwort schützen');
  const dialog = dialogOf(page);
  await expect(dialog).toContainText('Eine begonnene Unterschrift geht nicht mit.');
  await expect(dialog.getByLabel('Link zum Weitermachen')).toHaveValue(/#weitergabe=6&/);
  await expect(dialog.getByLabel('Kennwort', { exact: true })).not.toHaveValue('');
  await dialog.getByRole('button', { name: 'ändern' }).click();
  await protect(page, 'Ohne Kennwort');
  await expect(dialog.getByLabel('Link zum Weitermachen')).toHaveValue(/#weitergabe=5&/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await quiet();
});

test('a wrong input stays with its message instead of going into the link', async ({ page }) => {
  const { app, quiet } = await openHosted(
    page,
    TEST_APP,
    '/?startpunkt=personalfragebogen-person-ab-geburtsdatum',
  );
  await app.locator('.question input').first().fill('31.02.1990');
  await saveButton(app).click();
  await expect(app.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await quiet();
});

test('the payroll table saves the person just typed and stays as it is', async ({
  page,
  browser,
}) => {
  await clipboardWorks(page);
  const { app, quiet } = await openHosted(page, APP);
  await press(app, 'Monatsmeldung');
  await press(app, 'Ich bin: Arbeitgeber');
  await answerUntil(
    app,
    formFields('lohnmeldung', false),
    { abrechnungsmonat: '11.2026', agFirma: 'Beispiel Bau GmbH' },
    'lohntabelle',
  );
  const name = app.getByLabel(/Name/).first();
  await name.fill('Musterfrau, Erika');
  const link = await saved(page, app);
  await expect(name).toHaveValue('Musterfrau, Erika');
  await expect.poll(() => wouldAsk(page)).toBe(false);
  await quiet();

  const other = await browser.newPage({ serviceWorkers: 'block' });
  const opened = await openHosted(other, APP, link);
  await press(opened.app, 'Zur Zusammenfassung');
  await expect(opened.app).toContainText('Musterfrau, Erika');
  await opened.quiet();
  await other.close();
});
