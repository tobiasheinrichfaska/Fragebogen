// "Teilen" for a written PDF (Tobias 2026-11-04: on Android the PDF could only be opened). A phone
// is played in every engine: touch as the main input ((pointer: coarse)) and a stand-in for the
// Web Share API that records what it gets. On such a device the app must not download at once,
// must offer "Teilen" and "Speichern", and "Teilen" must hand over the PDF itself. On a computer
// (no stand-in) the PDF downloads at once as before.
import { expect, test, type Page } from '@playwright/test';
import { openTestApp, press, protect, sign } from './app';
import type { Guard } from './guards';

declare global {
  interface Window {
    __shared?: { name: string; type: string; size: number }[];
  }
}

async function phone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const coarse = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query === '(pointer: coarse)'
        ? ({ ...coarse(query), matches: true, media: query } as MediaQueryList)
        : coarse(query);
    window.__shared = [];
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: (data?: ShareData) => (data?.files?.length ?? 0) > 0,
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data?: ShareData) => {
        for (const file of data?.files ?? []) {
          window.__shared?.push({ name: file.name, type: file.type, size: file.size });
        }
      },
    });
  });
}

// The complete Sofortmeldung, opened at once from its start point (2026-11-08: no manual test needed).
async function openComplete(page: Page): Promise<Guard> {
  const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
  await expect(app).toContainText('Vollständig');
  return found;
}

test('on a phone the PDF is shared, not downloaded at once', async ({ page }) => {
  await phone(page);
  const found = await openComplete(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));

  await page.locator('.tr-app').getByRole('button', { name: 'PDF erstellen' }).click();
  await protect(page, 'Ohne Kennwort');
  const banner = page.locator('.tr-app .banner-success').filter({ hasText: 'PDF „' });
  await expect(banner).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Speichern' })).toBeVisible();
  expect(downloads).toBe(0);

  await banner.getByRole('button', { name: 'Teilen' }).click();
  await expect.poll(() => page.evaluate(() => window.__shared ?? [])).toHaveLength(1);
  const [shared] = await page.evaluate(() => window.__shared ?? []);
  expect(shared?.name).toMatch(/\.pdf$/);
  expect(shared?.type).toBe('application/pdf');
  expect(shared?.size).toBeGreaterThan(10_000);
  expect(downloads).toBe(0);

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    banner.getByRole('button', { name: 'Speichern' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe(shared?.name);
  expect(found.external).toEqual([]);
  expect(found.errors).toEqual([]);
});

test('on a computer the PDF downloads at once as before', async ({ page }) => {
  const found = await openComplete(page);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page.locator('.tr-app').getByRole('button', { name: 'PDF erstellen' }).click();
      await protect(page, 'Ohne Kennwort');
    })(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  const banner = page.locator('.tr-app .banner-success').filter({ hasText: 'PDF „' });
  await expect(banner).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Speichern' })).toHaveCount(0);
  expect(found.external).toEqual([]);
  expect(found.errors).toEqual([]);
});

// Audit 2026-12-25: the file name is one long word; it pushed the buttons out of the message.
for (const width of [360, 390]) {
  test(`the message about the PDF and its buttons fit on a phone of ${width} px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 700 });
    await phone(page);
    await openComplete(page);
    const app = page.locator('.tr-app');
    await app.getByRole('button', { name: 'PDF erstellen' }).click();
    await protect(page, 'Mit Kennwort schützen');
    const banner = app.locator('.banner-success').filter({ hasText: 'PDF „' });
    await expect(banner).toBeVisible();
    const right = (box: { x: number; width: number } | null) => (box ? box.x + box.width : NaN);
    const edge = right(await banner.boundingBox());
    expect(edge).toBeLessThanOrEqual(width);
    for (const part of await banner.locator('p, li, button').all()) {
      expect(right(await part.boundingBox())).toBeLessThanOrEqual(edge);
    }
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      banner.getByRole('button', { name: 'Speichern' }).click(),
    ]);
    const path = testInfo.outputPath(file.suggestedFilename());
    await file.saveAs(path);

    // The dialog that asks for the password names the file too.
    await app.getByRole('button', { name: 'Fragebogen schließen' }).click();
    await app.locator('input[type=file]').first().setInputFiles(path);
    const dialog = page.getByRole('dialog', { name: 'Geschützte PDF' });
    await expect(dialog).toContainText(file.suggestedFilename());
    const hidden = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(hidden).toBeLessThanOrEqual(1);
  });
}

// Audit 2026-12-25: closed unshared, the message took the only copy of the PDF with it, and the done
// screen went on saying „Die PDF ist erstellt“.
test('on a phone the done screen asks for the PDF until it was shared or stored', async ({
  page,
}) => {
  await phone(page);
  const { app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await press(app, 'Weiter zum Abschluss');
  await app.locator('label.confirm input').check();
  await sign(page);
  await press(app, 'Unterschreiben und abschließen');
  const make = app.getByRole('button', { name: 'PDF erstellen' });
  await make.click();
  await protect(page, 'Ohne Kennwort');
  const made = app.getByText('Die PDF ist erstellt.');
  await expect(made).toBeVisible();
  await app.getByRole('button', { name: 'Meldung schließen' }).click();
  await expect(made).toHaveCount(0);
  await expect(app).toContainText('Erstellen Sie die PDF, und schicken Sie sie');
  await expect(make).toHaveClass('primary');

  await make.click();
  await expect(made).toBeVisible();
  await Promise.all([
    page.waitForEvent('download'),
    app.locator('.banner').getByRole('button', { name: 'Speichern' }).click(),
  ]);
  await app.getByRole('button', { name: 'Meldung schließen' }).click();
  await expect(app.getByRole('button', { name: 'Speichern', exact: true })).toHaveCount(0);
  await expect(made).toBeVisible();
});
