// Every kind of screen checked with axe against the machine-checkable rules of WCAG 2.2 A and AA
// (Tobias 2026-12-23): names, roles, labels and contrasts, light and dark. axe finds only part of the
// problems; what a screen reader makes of the app stays MT-136. One engine is enough — axe judges
// the page, not the browser.
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectQuiet, openApp, openTestApp, press } from './app';

const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** axe over the app's part of the page, in both colour schemes; the test page next to it is shared. */
async function expectAccessible(page: Page, scope: string, screen: string): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const { violations, passes } = await new AxeBuilder({ page })
      .include(scope)
      .withTags(RULES)
      .analyze();
    const found = violations.flatMap((rule) =>
      rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')} – ${node.failureSummary}`),
    );
    expect(found, `${screen}, ${colorScheme}`).toEqual([]);
    // A scan of nothing would pass too.
    expect(passes.length, `${screen}, ${colorScheme}`).toBeGreaterThan(5);
  }
}

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'axe judges the page, one engine is enough');
});

test('start page, Kanzlei and Stammdaten-Link', async ({ page }) => {
  const { found, app } = await openApp(page);
  await expectAccessible(page, '#root', 'Startseite');
  await press(app, 'Eingänge zusammenführen');
  await expectAccessible(page, '#root', 'Kanzlei');
  await press(app, 'Zur Startseite');
  await press(app, 'Stammdaten-Link erstellen');
  await expectAccessible(page, '#root', 'Stammdaten-Link');
  await expectQuiet(page, found);
});

interface Screen {
  name: string;
  startpunkt: string;
  /** From the start point to the screen that is checked. */
  go?: (app: Locator, page: Page) => Promise<void>;
}

const resume = (app: Locator) => press(app, 'Weitermachen');

const SCREENS: readonly Screen[] = [
  { name: 'Übersicht', startpunkt: 'sofortmeldung-arbeitgeber-abgeschlossen' },
  { name: 'Zusammenfassung', startpunkt: 'sofortmeldung-arbeitgeber-zusammenfassung' },
  { name: 'Datumsfrage', startpunkt: 'sofortmeldung-person-ab-geburtsdatum' },
  {
    name: 'Fehler am Feld',
    startpunkt: 'sofortmeldung-person-ab-geburtsdatum',
    go: async (app) => {
      await app.locator('.question input').first().fill('31.02.2000');
      await press(app, 'Weiter');
      await expect(app.locator('.question .field-error')).toBeVisible();
    },
  },
  { name: 'Auswahl', startpunkt: 'personalfragebogen-aushilfe-art-offen' },
  { name: 'Unterschrift', startpunkt: 'sofortmeldung-zum-unterschreiben' },
  {
    name: 'Kennwort',
    startpunkt: 'sofortmeldung-arbeitgeber-abgeschlossen',
    go: async (app, page) => {
      await press(app, 'PDF erstellen');
      const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
      await dialog.getByRole('button', { name: 'Mit Kennwort schützen', exact: true }).click();
      await expect(dialog.getByLabel('Kennwort', { exact: true })).toBeVisible();
    },
  },
  { name: 'Zusammengeführt', startpunkt: 'kanzlei-personalfragebogen-vollstaendig' },
  { name: 'Monatsmeldung', startpunkt: 'monatsmeldung-november-unterschrieben' },
];

for (const { name, startpunkt, go } of SCREENS) {
  test(name, async ({ page }) => {
    const { found, app } = await openTestApp(page, startpunkt);
    if (await app.getByRole('button', { name: 'Weitermachen' }).count()) {
      if (name !== 'Übersicht') await resume(app);
    }
    await go?.(app, page);
    await expectAccessible(page, '.tr-app', name);
    await expectQuiet(page, found);
  });
}
