// An interrupted questionnaire (Tobias 2026-11-04: "nach Schließen auch wieder geöffnet werden"):
// the public build is served at an https address by Playwright itself — nothing goes on the
// network — because only the hosted app keeps anything. A page closed with unsaved answers offers
// to continue them; continuing brings the answers back; discarding leaves nothing behind. Under
// file:// the other specs' guards keep proving that nothing is stored.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { APP, protect, TEST_APP } from './app';
import { rememberAccess, webAppFile } from './guards';
import { sealed, type ResumeRecord } from '../../src/logic/resume';
import { APP_STORAGE, storageKey } from '../../src/logic/storageKeys';

const withoutCheck = (record: ResumeRecord): Omit<ResumeRecord, 'check'> => {
  const body: Omit<ResumeRecord, 'check'> & { check?: string } = { ...record };
  delete body.check;
  return body;
};

const ORIGIN = 'https://fragebogen.test';

async function serve(page: Page): Promise<string[]> {
  await rememberAccess(page);
  const html = readFileSync(APP);
  const foreign: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === `${ORIGIN}/` || url === `${ORIGIN}/index.html`) {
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

/** The test folder opened at start points: the Sofortmeldung complete, or with its last signature open. */
const COMPLETE = '?startpunkt=sofortmeldung-vollstaendig';
const TO_SIGN = '?startpunkt=sofortmeldung-zum-unterschreiben';

/** The public app at / and the test folder at /test/ under one origin, as on the web server. */
async function serveBoth(page: Page): Promise<string[]> {
  await rememberAccess(page);
  const pages = new Map([
    [`${ORIGIN}/`, readFileSync(APP)],
    [`${ORIGIN}/index.html`, readFileSync(APP)],
    [`${ORIGIN}/test/`, readFileSync(TEST_APP)],
    [`${ORIGIN}/test/index.html`, readFileSync(TEST_APP)],
    [`${ORIGIN}/test/${COMPLETE}`, readFileSync(TEST_APP)],
    [`${ORIGIN}/test/${TO_SIGN}`, readFileSync(TEST_APP)],
  ]);
  const foreign: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    const body = pages.get(url);
    if (body) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
    const file = webAppFile(url, { [`${ORIGIN}/`]: APP, [`${ORIGIN}/test/`]: TEST_APP });
    if (file) return route.fulfill(file);
    if (!/^(data|blob):/.test(url)) foreign.push(url);
    return route.abort();
  });
  page.on('dialog', (dialog) => void dialog.accept());
  return foreign;
}

const stored = (page: Page) => page.evaluate(() => localStorage.getItem('fragebogen-angefangen'));
const storedInTestFolder = (page: Page) =>
  page.evaluate(
    (key) => localStorage.getItem(key),
    storageKey(APP_STORAGE.resume, '/test/index.html'),
  );
const OFFER = 'Angefangener Fragebogen gefunden';

async function startEmployer(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/`);
  await page
    .getByRole('button', { name: /Personalfragebogen: Angaben für die Sofortmeldung/ })
    .click();
  await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  const first = await page.locator('.card h2').first().innerText();
  await page.locator('.question input').first().fill('Beispiel Bau GmbH');
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(page.locator('.card h2').first()).not.toHaveText(first);
}

test('a closed page offers the interrupted questionnaire and continues it', async ({ page }) => {
  const foreign = await serve(page);
  await startEmployer(page);
  await expect.poll(() => stored(page)).not.toBeNull();

  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Angefangener Fragebogen gefunden' }),
  ).toBeVisible();
  await expect(page.locator('main')).toContainText(
    'Personalfragebogen: Angaben für die Sofortmeldung',
  );
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect(page.locator('main')).toContainText(
    'Angefangener Fragebogen aus diesem Browser fortgesetzt.',
  );
  await expect(page.locator('main')).toContainText('begonnen, nicht abgeschlossen');
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(page.locator('main')).toContainText('Beispiel Bau GmbH');
  expect(foreign).toEqual([]);
});

test('an answer given right before the page closes is kept', async ({ page }) => {
  // Regression 2026-11-04 (1 of 48 runs): the save waited 300 ms, a page closed earlier lost the
  // last answer. Now it is written at once on every change.
  await serve(page);
  await page.goto(`${ORIGIN}/`);
  await page
    .getByRole('button', { name: /Personalfragebogen: Angaben für die Sofortmeldung/ })
    .click();
  await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  await page.locator('.question input').first().fill('Sofort Bau GmbH');
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(page.locator('main')).toContainText('Sofort Bau GmbH');
});

// Audit 2026-12-23: the offer stays above every screen; one tap replaced a questionnaire begun
// meanwhile, which nothing had kept.
test('"Fortsetzen" asks before it replaces answers given meanwhile', async ({ page }) => {
  await serve(page);
  await startEmployer(page);
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.reload();
  await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();

  await page
    .getByRole('button', { name: /Personalfragebogen: Angaben für die Sofortmeldung/ })
    .click();
  await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  await page.locator('.question input').first().fill('Neue Firma GmbH');
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  // Nothing keeps it while the offer is open; the offer says so (audit 2026-12-25).
  await expect(
    page.getByText('merkt sich dieser Browser den Fragebogen unten nicht'),
  ).toBeVisible();

  const asked: string[] = [];
  page.removeAllListeners('dialog');
  page.once('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect.poll(() => asked).toEqual([expect.stringContaining('gehen verloren')]);
  await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(page.locator('main')).toContainText('Neue Firma GmbH');

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(page.locator('main')).toContainText('Beispiel Bau GmbH');
  await expect(page.locator('main')).not.toContainText('Neue Firma GmbH');
});

// Audit 2026-12-24: typed in a questionnaire just opened from its file, not yet taken over.
test('"Fortsetzen" asks before it drops input typed in the open question', async ({
  page,
}, testInfo) => {
  await serve(page);
  await startEmployer(page);
  const typed = page.locator('.question input').first();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Zwischenstand speichern' }).click(),
  ]);
  const path = testInfo.outputPath('stand.json');
  await file.saveAs(path);
  await startEmployer(page);
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.reload();
  await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();

  await page.locator('input[type=file]').first().setInputFiles(path);
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  // Going back to an answer changes nothing yet.
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await page
    .getByRole('button', { name: /^ändern/ })
    .first()
    .click();
  await typed.fill('12345');
  const asked: string[] = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect.poll(() => asked).toEqual([expect.stringContaining('gehen verloren')]);
  await expect(typed).toHaveValue('12345');
});

// Audit 2026-12-23: the inbox of the Kanzlei station lives nowhere else either.
test('"Fortsetzen" asks before it leaves a Kanzlei inbox with files read in', async ({
  page,
}, testInfo) => {
  await serve(page);
  await startEmployer(page);
  await page.getByRole('button', { name: /^Unterbrechen/ }).click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Zwischenstand speichern' }).click(),
  ]);
  const interim = testInfo.outputPath('zwischenstand.json');
  await file.saveAs(interim);
  await page.reload();
  await startEmployer(page);
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.reload();
  await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();

  await page.getByRole('button', { name: /^Eingänge zusammenführen/ }).click();
  await page.locator('input[type=file]').first().setInputFiles(interim);
  const inbox = page.locator('ul.inbox > li');
  await expect(inbox).toHaveCount(1);
  const asked: string[] = [];
  page.removeAllListeners('dialog');
  page.once('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect.poll(() => asked).toEqual([expect.stringContaining('gehen verloren')]);
  await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();
  await expect(inbox).toHaveCount(1);

  // Without a file in the inbox nothing is lost, so nothing is asked.
  await inbox.getByRole('button', { name: 'entfernen' }).click();
  await expect(inbox).toHaveCount(0);
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect(page.getByRole('button', { name: 'Weitermachen' })).toBeVisible();
  expect(asked).toHaveLength(1);
});

// Audit 2026-12-25: the link leaves the address bar once a part is begun; discarding that part took
// the browser's copy too, and a reload showed an empty start page.
test('a questionnaire opened by a link is kept after a part begun there was discarded', async ({
  page,
}) => {
  await serve(page);
  await startEmployer(page);
  await page.getByRole('button', { name: /^Unterbrechen/ }).click();
  await page.getByRole('button', { name: 'Link erstellen' }).click();
  await protect(page, 'Ohne Kennwort');
  const link = await page.getByLabel('Link zum Zwischenstand').inputValue();
  await page.getByRole('button', { name: 'Fragebogen verwerfen' }).click();
  await expect.poll(() => stored(page)).toBeNull();

  await page.goto('about:blank');
  await page.goto(link);
  await page.getByRole('button', { name: 'Ich bin: Beschäftigte Person' }).click();
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.getByRole('button', { name: /^Unterbrechen/ }).click();
  await page
    .locator('.roles li')
    .filter({ hasText: 'Beschäftigte Person' })
    .getByRole('button', { name: 'Entwurf verwerfen' })
    .click();
  await expect(page.locator('main')).toContainText('Der Entwurf wurde verworfen.');
  await page.reload();
  await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect(page.locator('main')).toContainText('begonnen, nicht abgeschlossen');
});

test('discarding removes it from the browser; nothing is offered again', async ({ page }) => {
  await serve(page);
  await startEmployer(page);
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.getByRole('button', { name: 'Fragebogen verwerfen' }).click();
  await expect.poll(() => stored(page)).toBeNull();
  await page.reload();
  await expect(page.locator('main')).toContainText('Neuer Fragebogen');
  await expect(page.getByRole('heading', { name: 'Angefangener Fragebogen gefunden' })).toHaveCount(
    0,
  );
});

test('"Löschen" in the offer removes it', async ({ page }) => {
  await serve(page);
  await startEmployer(page);
  await expect.poll(() => stored(page)).not.toBeNull();
  await page.reload();
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(page.locator('main')).toContainText('Der angefangene Fragebogen wurde gelöscht.');
  expect(await stored(page)).toBeNull();
});

test('a record older than 7 days is dropped with a note', async ({ page }) => {
  await serve(page);
  await startEmployer(page);
  await expect.poll(() => stored(page)).not.toBeNull();
  // The same record, saved eight days ago (with its check), is what the reloaded page finds.
  const record = JSON.parse((await stored(page)) ?? '{}') as ResumeRecord;
  const aged = sealed({
    ...withoutCheck(record),
    savedAt: new Date(Date.parse(record.savedAt) - 8 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    'fragebogen-angefangen',
    JSON.stringify(aged),
  ] as const);
  await page.reload();
  await expect(page.locator('main')).toContainText('länger als 7 Tage');
  await expect(page.getByRole('heading', { name: OFFER })).toHaveCount(0);
  expect(await stored(page)).toBeNull();
});

// Found 2026-11-13: the test folder at /test/ shares its origin, and so its localStorage, with the
// public app. It offered the public app's interrupted questionnaire, and "App vollständig
// zurücksetzen" deleted it; a questionnaire begun in the test folder turned up in the public app.
test.describe('the test folder keeps its own browser memory', () => {
  test('it neither offers nor deletes the public app’s interrupted questionnaire', async ({
    page,
  }) => {
    const foreign = await serveBoth(page);
    await startEmployer(page);
    await expect.poll(() => stored(page)).not.toBeNull();

    await page.goto(`${ORIGIN}/test/`);
    await expect(page.locator('.tr-app main')).toContainText('Neuer Fragebogen');
    await expect(page.getByRole('heading', { name: OFFER })).toHaveCount(0);
    // The shared test page (Testumgebung, since 2026-11-15) asks before it resets the app.
    const side = page.locator('.tr-feld');
    await side.locator('[data-aktion="frage"][data-frage="zuruecksetzen"]').click();
    await side.locator('[data-aktion="ja"]').click();
    await expect(side.locator('.tr-frage')).toHaveCount(0);
    await expect(page.locator('.tr-app main')).toBeVisible();
    expect(await stored(page)).not.toBeNull();

    await page.goto(`${ORIGIN}/`);
    await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();
    await expect(page.locator('main')).toContainText(
      'Personalfragebogen: Angaben für die Sofortmeldung',
    );
    expect(foreign).toEqual([]);
  });

  test('a questionnaire begun in the test folder stays there', async ({ page }) => {
    const foreign = await serveBoth(page);
    await page.goto(`${ORIGIN}/test/`);
    const app = page.locator('.tr-app');
    await app
      .getByRole('button', { name: /Personalfragebogen: Angaben für die Sofortmeldung/ })
      .click();
    await app.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
    await app.locator('.question input').first().fill('Test Bau GmbH');
    await app.getByRole('button', { name: 'Weiter', exact: true }).click();
    await expect.poll(() => storedInTestFolder(page)).not.toBeNull();
    expect(await stored(page)).toBeNull();

    await page.goto(`${ORIGIN}/`);
    await expect(page.locator('main')).toContainText('Neuer Fragebogen');
    await expect(page.getByRole('heading', { name: OFFER })).toHaveCount(0);

    await page.goto(`${ORIGIN}/test/`);
    await expect(app.getByRole('heading', { name: OFFER })).toBeVisible();
    expect(foreign).toEqual([]);
  });
});

// Audit 2026-11-18: a master-data link stays in the address bar until the offer of the interrupted
// questionnaire is answered (iOS Safari reloads without asking), and a link the app cannot follow
// leaves it too, so the same link opened again moves the fragment and starts anew.
const LINK = '#stammdaten=1&formular=sofortmeldung&firma=Beispiel+Bau+GmbH';
// Not read inside the page: the link makes it start anew, and an evaluation running at that moment
// fails with the page it ran in (WebKit in the CI, 2026-12-23).
const fragment = (page: Page) => new URL(page.url()).hash;

for (const answer of ['Fortsetzen', 'Löschen'] as const) {
  test(`a master-data link stays in the address bar until the offer is answered (${answer})`, async ({
    page,
  }) => {
    await serve(page);
    await startEmployer(page);
    await expect.poll(() => stored(page)).not.toBeNull();
    await page.goto(`${ORIGIN}/${LINK}`);
    await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();
    expect(fragment(page)).toBe(LINK);
    await page.reload();
    await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();
    expect(fragment(page)).toBe(LINK);
    const asked: string[] = [];
    page.on('dialog', (dialog) => asked.push(dialog.message()));
    await page.getByRole('button', { name: answer, exact: true }).click();
    await expect.poll(() => fragment(page)).toBe('');
    // Nothing was answered in the questionnaire the link opened: „Fortsetzen“ does not ask.
    expect(asked).toHaveLength(answer === 'Löschen' ? 1 : 0);
  });
}

test('a link with an error leaves the address bar, so the same link opened again starts anew', async ({
  page,
}) => {
  await serve(page);
  await page.goto(`${ORIGIN}/`);
  await page.goto(`${ORIGIN}/#stammdaten=2&firma=X`);
  await expect(page.locator('main')).toContainText('Stammdaten-Link:');
  await expect.poll(() => fragment(page)).toBe('');
});

// Audit 2026-12-23: a phone that can share gets no download, only „Teilen“ and „Speichern“ — the
// browser memory was cleared although the person had closed the share sheet and no file existed.
test.describe('on a phone that shares files instead of downloading them', () => {
  /** The share sheet: closed by the person until `window.__shareWorks` is set. */
  const phone = (page: Page) =>
    page.addInitScript(() => {
      const media = window.matchMedia.bind(window);
      window.matchMedia = (query: string) =>
        query === '(pointer: coarse)'
          ? ({ ...media(query), matches: true, media: query } as MediaQueryList)
          : media(query);
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: () =>
          (window as { __shareWorks?: boolean }).__shareWorks
            ? Promise.resolve()
            : Promise.reject(new DOMException('closed', 'AbortError')),
      });
    });
  const banner = (page: Page) => page.locator('.banner-success').filter({ hasText: 'Teilen' });

  test('an interim file nobody took keeps the questionnaire in the browser', async ({ page }) => {
    await phone(page);
    await serve(page);
    await startEmployer(page);
    await page.getByRole('button', { name: /^Unterbrechen/ }).click();
    await page.getByRole('button', { name: 'Zwischenstand speichern' }).click();
    await banner(page).getByRole('button', { name: 'Teilen' }).click();
    expect(await stored(page)).not.toBeNull();
    await page.reload();
    await expect(page.getByRole('heading', { name: OFFER })).toBeVisible();
  });

  test('a PDF nobody took keeps it too; shared or saved, it leaves the browser', async ({
    page,
  }) => {
    await phone(page);
    await serveBoth(page);
    await page.goto(`${ORIGIN}/test/${COMPLETE}`);
    const app = page.locator('.tr-app');
    const makePdf = async () => {
      await app.getByRole('button', { name: 'PDF erstellen' }).click();
      await protect(page, 'Ohne Kennwort', { ifAsked: true });
      await expect(banner(page)).toBeVisible();
    };
    await expect.poll(() => storedInTestFolder(page)).not.toBeNull();
    await makePdf();
    await banner(page).getByRole('button', { name: 'Teilen' }).click();
    expect(await storedInTestFolder(page)).not.toBeNull();

    await page.evaluate(() => ((window as { __shareWorks?: boolean }).__shareWorks = true));
    await banner(page).getByRole('button', { name: 'Teilen' }).click();
    await expect.poll(() => storedInTestFolder(page)).toBeNull();

    await page.goto(`${ORIGIN}/`);
    await page.goto(`${ORIGIN}/test/${COMPLETE}`);
    await expect.poll(() => storedInTestFolder(page)).not.toBeNull();
    await makePdf();
    await Promise.all([
      page.waitForEvent('download'),
      banner(page).getByRole('button', { name: 'Speichern' }).click(),
    ]);
    await expect.poll(() => storedInTestFolder(page)).toBeNull();
  });
});

// Audit 2026-12-23: after „Fortsetzen“ no part could be signed once another one was sealed.
test('a continued questionnaire with a sealed part can be completed', async ({ page }) => {
  await serveBoth(page);
  await page.goto(`${ORIGIN}/test/${TO_SIGN}`);
  const app = page.locator('.tr-app');
  await expect.poll(() => storedInTestFolder(page)).not.toBeNull();
  await page.goto(`${ORIGIN}/test/`);
  await app.getByRole('button', { name: 'Fortsetzen' }).click();
  await app.getByRole('button', { name: 'Weitermachen' }).click();
  await app
    .getByRole('button', { name: /^Zur Zusammenfassung/ })
    .first()
    .click();
  await app.getByRole('button', { name: 'Weiter zum Abschluss' }).click();
  await app.locator('label.confirm input').check();
  await app.getByText('Namen tippen').click();
  await app.locator('label.typed-name input').fill('Erika Musterfrau');
  await app.getByRole('button', { name: 'Unterschreiben und abschließen' }).click();
  await expect(app.locator('.card h2').first()).toHaveText('Beschäftigte Person: abgeschlossen');
});

// Audit 2026-12-24: the overview stayed the same screen, so the answer to „Mit Kennwort schützen?“
// given for the questionnaire on it held for the continued one: its link was made without asking.
test('"Fortsetzen" on the overview asks anew about the password', async ({ page }) => {
  await serveBoth(page);
  await page.goto(`${ORIGIN}/test/${TO_SIGN}`);
  await expect.poll(() => storedInTestFolder(page)).not.toBeNull();
  await page.goto(`${ORIGIN}/test/${COMPLETE}`);
  const app = page.locator('.tr-app');
  await expect(app.getByRole('heading', { name: OFFER })).toBeVisible();
  await app.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await protect(page, 'Ohne Kennwort');
  await expect(app.locator('.protection-status')).toHaveText(/^Ohne Kennwort\./);

  await app.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect(app.getByRole('button', { name: 'Weitermachen' })).toBeVisible();
  await expect(app.locator('.protection-status')).toHaveCount(0);
  await app.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await protect(page, 'Ohne Kennwort');
});

// Audit 2026-12-25: the link of another firm opened meanwhile filled what the questionnaire continued
// had left empty.
test('a link of another firm opened meanwhile does not fill the questionnaire continued', async ({
  page,
}) => {
  await serve(page);
  const link = (firm: string, number: string) =>
    `${ORIGIN}/#stammdaten=1&formular=sofortmeldung&firma=${firm}${number}`;
  await page.goto(link('Erste+Bau+GmbH', ''));
  await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  await expect(page.locator('main')).toContainText('Antworten aus Ihrem Link stehen schon da');
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect.poll(() => stored(page)).toContain('Erste Bau GmbH');

  await page.goto(
    `${ORIGIN}/index.html${link('Zweite+Bau+GmbH', '&betriebsnummer=12345671').slice(ORIGIN.length + 1)}`,
  );
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  await expect(page.locator('.banner')).toContainText([
    'Die Stammdaten aus Ihrem Lesezeichen wurden nicht übernommen, weil in diesem Fragebogen schon andere stehen.',
  ]);
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(page.locator('main')).toContainText('Erste Bau GmbH');
  await expect(page.locator('main')).not.toContainText('Zweite Bau GmbH');
  await expect(page.locator('main')).not.toContainText('12345671');

  // The next questionnaire of this visit is filled from the link again.
  await page.getByRole('button', { name: 'Fragebogen verwerfen' }).click();
  await page
    .getByRole('button', { name: /Personalfragebogen: Angaben für die Sofortmeldung/ })
    .click();
  await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(
    page.locator('.summary-row').filter({ hasText: 'Firma des Arbeitgebers' }),
  ).toContainText('Zweite Bau GmbH');
});

// Audit 2026-12-25: the employer's own bookmark no longer filled the questionnaire continued, without
// a word — also a part nobody had begun.
test('the own bookmark opened again fills the questionnaire continued', async ({ page }) => {
  await serve(page);
  const link = '#stammdaten=1&formular=sofortmeldung&betriebsnummer=12345671&firma=Erste+Bau+GmbH';
  await page.goto(`${ORIGIN}/${link}`);
  await page.getByRole('button', { name: /^Ich bin: Beschäftigte Person/ }).click();
  await expect.poll(() => stored(page)).not.toBeNull();

  await page.goto(`${ORIGIN}/index.html${link}`);
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  await expect(page.locator('main')).toContainText(
    'Die Antworten aus Ihrem Link stehen schon da und werden nicht mehr gefragt.',
  );
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(
    page.locator('.summary-row').filter({ hasText: 'Firma des Arbeitgebers' }),
  ).toContainText('Erste Bau GmbH');
});

// Audit 2026-12-25: the link has left the address bar, so a reload took its other data away: questions
// opened later stayed empty, and the link for next time lost the keys of other forms and cases.
test('a reload keeps the link’s master data for the questionnaire continued', async ({ page }) => {
  await serve(page);
  await page.goto(
    `${ORIGIN}/#stammdaten=1&formular=personalfragebogen&firma=Erste+Bau+GmbH&lohnsteuerMinijob=pauschal2&spaeter=x`,
  );
  await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  await expect.poll(() => stored(page)).not.toBeNull();

  await page.reload();
  await page.getByRole('button', { name: 'Fortsetzen' }).click();
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  const nextTime = page.getByLabel('Stammdaten-Link');
  await expect(nextTime).toHaveValue(/lohnsteuerMinijob=pauschal2.*spaeter=x/);
  const row = (label: string) => page.locator('.summary-row').filter({ hasText: label });
  await row('Vorgesehene Art der Beschäftigung').getByRole('button', { name: 'ändern' }).click();
  await page.getByRole('radio', { name: /^Minijob/ }).click();
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(row('Art der Lohnsteuer')).toContainText('vorbelegt aus Ihrem Stammdaten-Link');
});

// Audit 2026-12-25: the same bookmark opened again instead of a reload counted as another firm's once a
// value was changed, without a word, and filled a value the person had taken out.
for (const [what, firm] of [
  ['changed', 'Erste Bau GmbH & Co. KG'],
  ['emptied', ''],
] as const) {
  test(`the own bookmark opened again goes on like a reload: a value ${what}`, async ({ page }) => {
    await serve(page);
    const link =
      '#stammdaten=1&formular=personalfragebogen&firma=Erste+Bau+GmbH&lohnsteuerMinijob=pauschal2';
    await page.goto(`${ORIGIN}/${link}`);
    await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
    const row = (label: string) => page.locator('.summary-row').filter({ hasText: label });
    const box = page.locator('.question input').first();
    // Not asked again (Tobias 2026-12-26): changed from the summary.
    await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
    await row('Firma des Arbeitgebers').getByRole('button', { name: 'ändern' }).click();
    await expect(box).toHaveValue('Erste Bau GmbH');
    await box.fill(firm);
    await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
    await expect(page.locator('main')).not.toContainText('vorbelegt aus Ihrem Stammdaten-Link');
    await expect.poll(() => stored(page)).toContain('pauschal2');

    await page.goto(`${ORIGIN}/index.html${link}`);
    await page.getByRole('button', { name: 'Fortsetzen' }).click();
    await page.getByRole('button', { name: 'Weitermachen' }).click();
    await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
    await expect(page.locator('main')).not.toContainText('vorbelegt aus Ihrem Stammdaten-Link');
    await expect(page.getByLabel('Stammdaten-Link')).toHaveValue(/lohnsteuerMinijob=pauschal2/);
    await row('Vorgesehene Art der Beschäftigung').getByRole('button', { name: 'ändern' }).click();
    await page.getByRole('radio', { name: /^Minijob/ }).click();
    await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
    await expect(row('Art der Lohnsteuer')).toContainText('vorbelegt aus Ihrem Stammdaten-Link');
  });
}

// Audit 2026-12-25: another link that contradicts nothing took the kept one's place without a word, so a
// question opened later stayed empty.
for (const [what, visit] of [
  ['that only opens a form', ''],
  ['of the same firm', '&firma=Erste+Bau+GmbH&betriebsnummer=12345671'],
] as const) {
  test(`a link ${what} leaves the link of the questionnaire continued in place`, async ({
    page,
  }) => {
    await serve(page);
    await page.goto(
      `${ORIGIN}/#stammdaten=1&formular=personalfragebogen&firma=Erste+Bau+GmbH&lohnsteuerMinijob=pauschal2`,
    );
    await page.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
    await expect.poll(() => stored(page)).toContain('pauschal2');

    await page.goto(`${ORIGIN}/index.html#stammdaten=1&formular=sofortmeldung${visit}`);
    await page.getByRole('button', { name: 'Fortsetzen' }).click();
    await page.getByRole('button', { name: 'Weitermachen' }).click();
    await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
    const row = (label: string) => page.locator('.summary-row').filter({ hasText: label });
    if (visit) await expect(row('Firma des Arbeitgebers')).toContainText('Erste Bau GmbH');
    await row('Vorgesehene Art der Beschäftigung').getByRole('button', { name: 'ändern' }).click();
    await page.getByRole('radio', { name: /^Minijob/ }).click();
    await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
    await expect(row('Art der Lohnsteuer')).toContainText('vorbelegt aus Ihrem Stammdaten-Link');
  });
}

// Audit 2026-12-25: the same for a questionnaire opened from its file; only „Fortsetzen“ was guarded.
test('a link of another firm does not fill a questionnaire opened from its file', async ({
  page,
}, testInfo) => {
  await serve(page);
  await startEmployer(page);
  await page.getByRole('button', { name: /^Unterbrechen/ }).click();
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Zwischenstand speichern' }).click(),
  ]);
  const file = testInfo.outputPath('beispiel.json');
  await saved.saveAs(file);
  await expect.poll(() => stored(page)).toBeNull();

  await page.goto(
    `${ORIGIN}/index.html#stammdaten=1&formular=sofortmeldung&firma=Zweite+Bau+GmbH&betriebsnummer=12345671`,
  );
  await page.getByRole('button', { name: 'Fragebogen schließen' }).click();
  await page.locator('input[type=file]').first().setInputFiles(file);
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  await expect(page.locator('main')).toContainText(
    'Die Stammdaten aus Ihrem Lesezeichen wurden nicht übernommen, weil in diesem Fragebogen schon andere stehen.',
  );
  await page.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(page.locator('main')).toContainText('Beispiel Bau GmbH');
  await expect(page.locator('main')).not.toContainText('Zweite Bau GmbH');
  await expect(page.locator('main')).not.toContainText('12345671');
});

// Audit 2026-12-25: with every question of the moment answered, the link left aside was not mentioned, so
// a question opened later stayed empty without a reason.
test('a link left aside is mentioned also when it could fill nothing at once', async ({
  page,
}, testInfo) => {
  await serve(page);
  await startEmployer(page);
  await page.getByRole('button', { name: /^Unterbrechen/ }).click();
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Zwischenstand speichern' }).click(),
  ]);
  const file = testInfo.outputPath('beispiel.json');
  await saved.saveAs(file);

  await page.goto(`${ORIGIN}/index.html#stammdaten=1&formular=sofortmeldung&firma=Zweite+Bau+GmbH`);
  await page.getByRole('button', { name: 'Fragebogen schließen' }).click();
  await page.locator('input[type=file]').first().setInputFiles(file);
  await page.getByRole('button', { name: 'Weitermachen' }).click();
  await expect(page.locator('main')).toContainText('wurden nicht übernommen');
  // Not in a part the link has nothing for.
  await page.getByRole('button', { name: /^Unterbrechen/ }).click();
  await page.getByRole('button', { name: /^Ich bin: Beschäftigte Person/ }).click();
  await expect(page.getByRole('button', { name: /^Zur Zusammenfassung/ })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('wurden nicht übernommen');
});

// Audit 2026-12-25: the second click closed the message that had just moved up, unread.
test('a double click on „Schließen“ closes one message, not the next one too', async ({ page }) => {
  await serve(page);
  // Before the page starts: WebKit may not hand a value written just before a navigation over.
  await page.addInitScript(() => localStorage.setItem('fragebogen-angefangen', '{"x":1}'));
  await page.goto(`${ORIGIN}/index.html#stammdaten=2&firma=X`);
  const close = page.getByRole('button', { name: 'Meldung schließen' });
  await expect(close).toHaveCount(2);
  await close.first().dblclick();
  await expect(close).toHaveCount(1);
  await expect(page.locator('.banner')).toContainText('Stammdaten-Link:');
});
