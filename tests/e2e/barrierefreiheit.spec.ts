// Every kind of screen checked with axe against the machine-checkable rules of WCAG 2.2 A and AA
// (Tobias 2026-12-23): names, roles, labels and contrasts, light and dark. The screen in front of the
// app (access notice) is checked only where the local configuration has a notice. axe finds only part of the
// problems; what a screen reader makes of the app stays MT-136. One engine is enough — axe judges
// the page, not the browser.
import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { lockedTransferFragment, TRANSFER_LOCK } from '../../src/logic/transferLink';
import { APP, expectQuiet, heading, openApp, openTestApp, press, protect, sign } from './app';
import { openTables, tableField } from './tables';
import { ACCESS_NOTICE, rememberAccess, webAppFile } from './guards';
import { linkIntoPart } from '../support/layoutForms';

const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * A day of the calendar shows "3 U" and is named "03.11.2026: Urlaub" (MT-94 checks the names): the
 * full date and mark on purpose. axe's experimental rule compares the short text with the name
 * letter by letter; it stays in force for everything else.
 */
const isDay = (html: string) => /^<button[^>]* class="day[ "]/.test(html);

/** axe over the app's part of the page, in both colour schemes; the test page next to it is shared. */
async function expectAccessible(page: Page, scope: string, screen: string): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const { violations, passes } = await new AxeBuilder({ page })
      .include(scope)
      .withTags(RULES)
      .analyze();
    const found = violations.flatMap((rule) =>
      rule.nodes
        .filter((node) => !(rule.id === 'label-content-name-mismatch' && isDay(node.html)))
        .map((node) => `${rule.id}: ${node.target.join(' ')} – ${node.failureSummary}`),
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
  await app.getByLabel('Was soll der Link öffnen?').selectOption('personalfragebogen');
  const search = app.getByRole('combobox', { name: 'Frage hinzufügen' });
  await search.fill('Urlaubstage');
  await expect(app.locator('.search-list li').first()).toBeVisible();
  await expectAccessible(page, '#root', 'Stammdaten-Link, Frage suchen');
  await search.press('Enter');
  await expect(app.getByRole('button', { name: 'Frage entfernen' })).toBeVisible();
  await expectAccessible(page, '#root', 'Stammdaten-Link, weitere Angabe');
  await expectQuiet(page, found);
});

interface Screen {
  name: string;
  startpunkt: string;
  /** From the start point to the screen that is checked. */
  go?: (app: Locator, page: Page) => Promise<void>;
  /** What only this screen shows, so that no other screen is checked in its place. */
  shows: (app: Locator, page: Page) => Locator;
}

const title = (name: string | RegExp) => (app: Locator) => app.getByRole('heading', { name });

/** The closing screen of the person, who signs. */
async function toSignature(app: Locator): Promise<void> {
  await press(app, 'Weiter zum Abschluss');
}

/** The signed Monatsmeldung opened again, back at the payroll table. */
async function toPayroll(app: Locator): Promise<void> {
  await press(app, 'Unterschrift zurücknehmen');
  for (let i = 0; i < 20 && (await heading(app)) !== PAYROLL; i++) await press(app, 'Zurück');
}
const PAYROLL = 'Was soll für diesen Monat abgerechnet werden?';
const calendarOf = (person: number) => async (app: Locator) => {
  await toPayroll(app);
  await app.locator(`[id="payroll-r${person}/kalender"]`).click();
};

const SCREENS: readonly Screen[] = [
  {
    name: 'Übersicht',
    startpunkt: 'sofortmeldung-arbeitgeber-abgeschlossen',
    shows: title('Wer füllt jetzt aus?'),
  },
  {
    name: 'Hinweis',
    startpunkt: 'sofortmeldung-arbeitgeber-abgeschlossen',
    go: (app) => press(app, 'Ich bin: Beschäftigte Person'),
    shows: (app) => app.locator('.card input[type=checkbox]'),
  },
  {
    name: 'Zusammenfassung',
    startpunkt: 'sofortmeldung-arbeitgeber-zusammenfassung',
    shows: title('Zusammenfassung'),
  },
  {
    name: 'Datumsfrage',
    startpunkt: 'sofortmeldung-person-ab-geburtsdatum',
    shows: (app) => app.locator('.question input[type=date]'),
  },
  {
    name: 'Fehler am Feld',
    startpunkt: 'sofortmeldung-person-ab-geburtsdatum',
    go: async (app) => {
      await app.locator('.question input').first().fill('31.02.2000');
      await press(app, 'Weiter');
    },
    shows: (app) => app.locator('.question .field-error'),
  },
  {
    name: 'Auswahl',
    startpunkt: 'personalfragebogen-aushilfe-art-offen',
    shows: (app) => app.locator('.question').getByRole('radiogroup'),
  },
  {
    name: 'Lohntabelle mit Lohnarten',
    startpunkt: 'monatsmeldung-november-unterschrieben',
    go: async (app) => {
      await toPayroll(app);
      await app.getByText('Lohnarten (Spalten) ändern oder ergänzen').click();
    },
    shows: (app) => app.locator('.payroll-columns').first(),
  },
  {
    name: 'Kalender mit Stunden',
    startpunkt: 'monatsmeldung-november-unterschrieben',
    go: calendarOf(1),
    shows: (app) => app.locator('.payroll-days'),
  },
  {
    name: 'Kalender zum Antippen',
    startpunkt: 'monatsmeldung-november-unterschrieben',
    go: calendarOf(2),
    shows: (app) => app.locator('.calendar table'),
  },
  {
    name: 'Unterschrift',
    startpunkt: 'sofortmeldung-zum-unterschreiben',
    go: toSignature,
    shows: (app) => app.locator('canvas.signature-pad'),
  },
  {
    name: 'Abgeschlossen',
    startpunkt: 'sofortmeldung-zum-unterschreiben',
    go: async (app, page) => {
      await toSignature(app);
      await app.locator('label.confirm input').check();
      await sign(page);
      await press(app, 'Unterschreiben und abschließen');
    },
    shows: title(/: abgeschlossen$/),
  },
  {
    name: 'Kennwort',
    startpunkt: 'sofortmeldung-arbeitgeber-abgeschlossen',
    go: async (app, page) => {
      await press(app, 'PDF erstellen');
      await page
        .getByRole('dialog', { name: 'Mit Kennwort schützen?' })
        .getByRole('button', { name: 'Mit Kennwort schützen', exact: true })
        .click();
    },
    shows: (_app, page) =>
      page
        .getByRole('dialog', { name: 'Mit Kennwort schützen?' })
        .getByLabel('Kennwort', { exact: true }),
  },
  {
    name: 'Geschützte PDF',
    startpunkt: 'sofortmeldung-arbeitgeber-abgeschlossen',
    go: async (app, page) => {
      const downloaded = page.waitForEvent('download');
      await press(app, 'PDF erstellen');
      await protect(page, 'Mit Kennwort schützen');
      const pdf = await (await downloaded).path();
      await press(app, 'Fragebogen schließen');
      await app
        .locator('input[type=file]')
        .first()
        .setInputFiles({
          name: 'geschuetzt.pdf',
          mimeType: 'application/pdf',
          buffer: readFileSync(pdf),
        });
    },
    shows: (_app, page) => page.getByRole('dialog', { name: 'Geschützte PDF' }),
  },
  {
    name: 'Zusammengeführt',
    startpunkt: 'kanzlei-personalfragebogen-vollstaendig',
    shows: (app) => app.getByRole('button', { name: 'PDF zur Ablage' }),
  },
  {
    name: 'Zwei Fassungen',
    startpunkt: 'kanzlei-zwei-fassungen',
    shows: (app) => app.getByRole('button', { name: 'Diese Fassung gilt' }).first(),
  },
  {
    name: 'Zusammengehörigkeit',
    startpunkt: 'kanzlei-ohne-gemeinsame-id',
    shows: title('Gehören diese Fragebögen zusammen?'),
  },
  {
    name: 'Fehlender Teil in einem anderen Fragebogen',
    startpunkt: 'kanzlei-zweiter-vorname',
    // Which card stands first hangs on the invented numbers of the questionnaires.
    go: (app) => app.locator('.join-offer summary').first().click(),
    shows: (app) =>
      app
        .locator('.join-offer details[open]')
        .getByText(/Familienname verschieden: (Musterfrau \/ Nowak|Nowak \/ Musterfrau)/)
        .first(),
  },
  {
    name: 'Formular ansehen',
    startpunkt: 'kanzlei-personalfragebogen-vollstaendig',
    go: (app) => press(app, 'Formular ansehen'),
    shows: (app) => app.locator('.form-view'),
  },
];

for (const { name, startpunkt, go, shows } of SCREENS) {
  test(name, async ({ page }) => {
    const { found, app } = await openTestApp(page, startpunkt);
    await go?.(app, page);
    await expect(shows(app, page)).toBeVisible();
    await expectAccessible(page, '.tr-app', name);
    await expectQuiet(page, found);
  });
}

test('Tabelle und Kalender', async ({ page }) => {
  const { found, app } = await openTables(page, { open: ['monatWerte', 'fragVormonat'] });
  await press(app, 'Weitermachen');
  await expect.poll(() => heading(app)).toBe(tableField('monatWerte').question);
  await press(app, 'Zurück');
  await expect(app.locator('.calendar table').first()).toBeVisible();
  await expectAccessible(page, '.tr-app', 'Kalender');
  await press(app, 'Zurück');
  await expect(app.locator('fieldset.table-row').first()).toBeVisible();
  await expectAccessible(page, '.tr-app', 'Tabelle');
  await expectQuiet(page, found);
});

// The screens only the hosted app has: the public build at an https address, served by Playwright.
const ORIGIN = 'https://fragebogen.test';
async function serveHosted(page: Page): Promise<void> {
  const html = readFileSync(APP);
  await page.route('**/*', (route) => {
    const url = route.request().url().split('#')[0] ?? '';
    if (url === `${ORIGIN}/`) {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    }
    const file = webAppFile(url, { [`${ORIGIN}/`]: APP });
    return file ? route.fulfill(file) : route.abort();
  });
  page.on('dialog', (dialog) => void dialog.accept());
}

test('Zugangshinweis', async ({ page }) => {
  test.skip(ACCESS_NOTICE === undefined, 'no access notice configured (public repo)');
  await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  await expect(page.getByRole('heading', { name: 'Bitte bestätigen' })).toBeVisible();
  await expectAccessible(page, '#root', 'Zugangshinweis');
});

test('Geschützter Link', async ({ page }) => {
  await rememberAccess(page);
  await serveHosted(page);
  // Never opened here, so any bytes will do.
  const link = lockedTransferFragment({
    salt: new Uint8Array(TRANSFER_LOCK.saltBytes),
    iv: new Uint8Array(TRANSFER_LOCK.ivBytes),
    ciphertext: new Uint8Array(64),
  });
  if (!link.ok) throw new Error('link too long');
  await page.goto(`${ORIGIN}/${link.fragment}`);
  await expect(page.getByRole('heading', { name: 'Geschützter Link' })).toBeVisible();
  await expectAccessible(page, '#root', 'Geschützter Link');
});

test('So läuft es ab, vor der ersten Frage', async ({ page }) => {
  await rememberAccess(page);
  await serveHosted(page);
  await page.goto(`${ORIGIN}/${linkIntoPart()}`);
  await expect(page.getByRole('heading', { name: 'So läuft es ab' })).toBeVisible();
  await expectAccessible(page, '#root', 'So läuft es ab');
});

// Hosted: a copy opened from a file offers it only where the build names an address.
test('Als Link speichern', async ({ page }) => {
  await rememberAccess(page);
  await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  const app = page.locator('#root');
  await press(app, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(app, 'Ich bin: Arbeitgeber');
  await press(app, 'Als Link speichern');
  await protect(page, 'Mit Kennwort schützen');
  await expect(
    page.getByRole('dialog', { name: 'Als Link speichern' }).getByLabel('Link zum Weitermachen'),
  ).toBeVisible();
  await expectAccessible(page, '#root', 'Als Link speichern');
});

test('Angefangener Fragebogen', async ({ page }) => {
  await rememberAccess(page);
  await serveHosted(page);
  await page.goto(`${ORIGIN}/`);
  const app = page.locator('#root');
  await press(app, 'Personalfragebogen: Angaben für die Sofortmeldung');
  await press(app, 'Ich bin: Arbeitgeber');
  await app.locator('.question input').first().fill('Beispiel Bau GmbH');
  await press(app, 'Weiter');
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Angefangener Fragebogen gefunden' }),
  ).toBeVisible();
  await expectAccessible(page, '#root', 'Angefangener Fragebogen');
});
