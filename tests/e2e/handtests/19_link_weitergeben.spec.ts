// Every questionnaire goes on as a link, the complete Personalfragebogen too, and the Kanzlei station
// reads links in (Tobias 2026-12-26, after the link test in the test zone).
import { expect, test, type Locator } from '@playwright/test';
import { heading, openHosted, press, requestLink, TEST_APP } from '../app';

const COMPLETE = '/?startpunkt=personalfragebogen-vollstaendig';
const linkBox = (app: Locator) => app.getByLabel('Oder einen Link zur Weitergabe einfügen');
const inbox = (app: Locator) => app.locator('ul.inbox > li');

test('the complete Personalfragebogen goes to the Kanzlei as a link', async ({ page }) => {
  const { app, quiet } = await openHosted(page, TEST_APP, COMPLETE);
  await expect.poll(() => heading(app)).toBe('Wer füllt jetzt aus?');
  await requestLink(app);
  const field = app.getByLabel('Link zur Weitergabe');
  const link = await field.inputValue();
  expect(link.length).toBeGreaterThan(2000);
  await expect(app).toContainText(
    `Der Link ist lang (${link.length.toLocaleString('de-DE')} Zeichen). Sollte ein Mail- oder Nachrichtenprogramm ihn abschneiden, meldet die App das beim Öffnen. Dann bitte die PDF schicken.`,
  );

  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');
  const read = app.getByRole('button', { name: 'Link einlesen' });
  await linkBox(app).fill('Guten Tag, anbei der Fragebogen.');
  await read.click();
  await expect(app.getByRole('alert')).toContainText('Darin steht kein Link zur Weitergabe.');
  await expect(inbox(app)).toHaveCount(0);

  // The whole message, as it is copied from the mail.
  await linkBox(app).fill(`Guten Tag,\n\nhier der Fragebogen:\n${link}\n\nViele Grüße`);
  await expect(app.getByRole('alert')).toHaveCount(0);
  await read.click();
  await expect(inbox(app)).toHaveCount(1);
  await expect(inbox(app)).toContainText('Link 1');
  await expect(linkBox(app)).toHaveValue('');
  await expect(app).toContainText('Vollständig');

  // Once more counts once; a cut-off one is named and changes nothing.
  await linkBox(app).fill(`${link}\n${link.slice(0, -30)}`);
  await read.click();
  const reports = app.locator('details.file-reports .banner');
  await expect(reports).toHaveCount(3);
  await expect(reports.nth(1)).toHaveText('Link 2: Das ist schon eingelesen und zählt einmal.');
  await expect(reports.nth(2)).toContainText(
    'Link 3: Link zur Weitergabe: Der Link ist unvollständig oder beschädigt',
  );
  await expect(inbox(app)).toHaveCount(1);
  await quiet();
});

test('a protected link asks its password in the Kanzlei station', async ({ page }) => {
  const { app, quiet } = await openHosted(page, TEST_APP, COMPLETE);
  const password = (await requestLink(app, 'Mit Kennwort schützen')) ?? '';
  const field = app.getByLabel('Link zur Weitergabe');
  await expect(field).toHaveValue(/#weitergabe=4&/);
  const link = await field.inputValue();
  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');

  await linkBox(app).fill(link);
  await app.getByRole('button', { name: 'Link einlesen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Geschützter Link' });
  await expect(dialog).toContainText(
    '„Link 1“ ist mit einem Kennwort geschützt. Das Kennwort haben Sie getrennt vom Link bekommen',
  );
  await dialog.getByLabel('Kennwort').fill('falsch-falsch');
  await dialog.getByRole('button', { name: 'Öffnen' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Das Kennwort passt nicht zu diesem Link.');
  await dialog.getByLabel('Kennwort').fill(password);
  await dialog.getByRole('button', { name: 'Öffnen' }).click();
  await expect(inbox(app)).toHaveCount(1);

  await linkBox(app).fill(link);
  await app.getByRole('button', { name: 'Link einlesen' }).click();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(app.locator('details.file-reports .banner').last()).toHaveText(
    '„Link 2“ ist mit einem Kennwort geschützt. Ohne das Kennwort lässt sich der Link nicht öffnen.',
  );
  await quiet();
});

test('a phone hands the link to its share sheet', async ({ page }) => {
  await page.addInitScript(() => {
    const shared: ShareData[] = [];
    let refuse = true;
    Object.assign(globalThis, { shared });
    Object.assign(navigator, {
      canShare: () => true,
      share: (data: ShareData) => {
        if (refuse) {
          refuse = false;
          return Promise.reject(new DOMException('no', 'NotAllowedError'));
        }
        shared.push(data);
        return Promise.resolve();
      },
    });
  });
  const { app, quiet } = await openHosted(page, TEST_APP, COMPLETE);
  await requestLink(app);
  const link = await app.getByLabel('Link zur Weitergabe').inputValue();
  const share = app.getByRole('button', { name: 'Link teilen' });
  await share.click();
  await expect(app).toContainText('Teilen hat nicht geklappt. Bitte den Link kopieren.');
  await share.click();
  await expect(app).toContainText('Link weitergegeben.');
  expect(await page.evaluate(() => (globalThis as unknown as { shared: unknown }).shared)).toEqual([
    { url: link, title: expect.stringContaining('Personalfragebogen') },
  ]);
  await quiet();
});

// Review 2026-12-26: the first click read the link and emptied the box, the second read the empty box.
test('a double click on „Link einlesen“ names no error', async ({ page }) => {
  const { app, quiet } = await openHosted(page, TEST_APP, COMPLETE);
  await requestLink(app);
  const link = await app.getByLabel('Link zur Weitergabe').inputValue();
  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');
  await linkBox(app).fill(link);
  await app.getByRole('button', { name: 'Link einlesen' }).dblclick({ delay: 30 });
  await expect(inbox(app)).toHaveCount(1);
  await expect(app.getByRole('alert')).toHaveCount(0);
  await quiet();
});
