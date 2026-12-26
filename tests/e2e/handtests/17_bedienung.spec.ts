// Findings of the audit of 2026-12-24 that only show in the running app: a file read slowly never
// replaces what was begun meanwhile, an emptied question can be skipped, a question left untouched
// stays unanswered, messages where they are seen, texts that fit the state, the keyboard focus after
// a button that goes with its entry or a dialog, Enter doing what the button does, a double click that
// answers one question only. Fictitious data only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { lockedTransferFragment, TRANSFER_LOCK } from '../../../src/logic/transferLink';
import {
  answerUntil,
  APP,
  download,
  expectQuiet,
  formFields,
  heading,
  openApp,
  openHosted,
  openTestApp,
  press,
  protect,
  requestLink,
  sign,
  TEST_APP,
  toOverview,
} from '../app';

const SOFORT = 'Personalfragebogen: Angaben für die Sofortmeldung';
const SUMMARY_LINK = 'Zur Zusammenfassung – alle Angaben ansehen und ändern';
const PAUSE_LINK = 'Unterbrechen – zur Übersicht (Angaben bleiben erhalten)';
const FAMILIENNAME = 'Wie lautet Ihr Familienname?';
/** The hand-over to the payroll program needs the local mapping. */
const MAPPING = fileURLToPath(new URL('../../../config/export.local.json', import.meta.url));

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

// Audit 2026-12-25: the message about the closed questionnaire stood in the next one.
test('a takeover read slowly says nothing once its questionnaire was closed', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const source = testInfo.outputPath('andere.json');
  await download(page, app, 'Zwischenstand speichern', source);
  await press(app, 'Fragebogen schließen');

  const status = app.locator('.take-over').getByRole('status');
  for (const next of ['SEPA', undefined]) {
    await press(app, SOFORT);
    await app.locator('input[type=file]').setInputFiles(source);
    await expect(status).toContainText('Wird gelesen …');
    await press(app, 'Fragebogen schließen');
    if (next) {
      await press(app, next);
      // It shows the reading of the other questionnaire's file until that ends.
      await expect(status).toHaveText('');
    } else await page.waitForTimeout(4500);
    await page.waitForTimeout(200);
    await expect(app.getByText('während die Datei gelesen wurde')).toHaveCount(0);
    if (next) await press(app, 'Fragebogen schließen');
  }
  await expectQuiet(page, found);
});

// Audit 2026-12-25: „Die Daten der Datei sind beschädigt.“ stood in the questionnaire begun meanwhile.
test('a damaged file read slowly says nothing in another questionnaire, or which file it is', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openApp(page);
  const broken = testInfo.outputPath('kaputt.json');
  writeFileSync(broken, '{"format":');
  const damaged = app.getByText('Die Daten der Datei sind beschädigt.');

  // For a takeover: on the overview it was chosen on, in its interview, and once it was closed.
  await press(app, SOFORT);
  const chooser = app.locator('.take-over input[type=file]');
  const status = app.locator('.take-over').getByRole('status');
  await chooser.setInputFiles(broken);
  await expect(damaged).toHaveText('Die Daten der Datei sind beschädigt.');
  await chooser.setInputFiles(broken);
  await app.getByRole('button', { name: 'Ich bin: Beschäftigte Person' }).click();
  await expect(damaged).toHaveText('„kaputt.json“: Die Daten der Datei sind beschädigt.');
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  await chooser.setInputFiles(broken);
  await expect(status).toContainText('Wird gelesen …');
  await press(app, 'Fragebogen schließen');
  await press(app, 'SEPA');
  await expect(status).toHaveText('');
  await page.waitForTimeout(200);
  await expect(damaged).toHaveCount(0);

  // From the start page: named once something else was begun.
  await press(app, 'Fragebogen schließen');
  await app.locator('input[type=file]').setInputFiles(broken);
  await press(app, SOFORT);
  await expect(damaged).toHaveText('„kaputt.json“: Die Daten der Datei sind beschädigt.');
  await expectQuiet(page, found);
});

// Audit 2026-12-25: „„p.pdf“: „p.pdf“ ist mit einem Kennwort geschützt …“.
test('a protected PDF not opened is named once, also after something else was begun', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openTestApp(page, 'sofortmeldung-arbeitgeber-abgeschlossen');
  const written = page.waitForEvent('download');
  await press(app, 'PDF erstellen');
  await protect(page, 'Mit Kennwort schützen');
  const file = testInfo.outputPath('geschuetzt.pdf');
  await (await written).saveAs(file);
  await press(app, 'Fragebogen schließen');

  await app.locator('input[type=file]').setInputFiles(file);
  await press(app, SOFORT);
  await press(page.getByRole('dialog', { name: 'Geschützte PDF' }), 'Abbrechen');
  await expect(app.getByText('Ohne das Kennwort lässt sich die PDF nicht öffnen.')).toHaveText(
    '„geschuetzt.pdf“ ist mit einem Kennwort geschützt. Ohne das Kennwort lässt sich die PDF nicht öffnen.',
  );

  // In the report per file of the Kanzlei station, too.
  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');
  await app.locator('input[type=file]').setInputFiles(file);
  await press(page.getByRole('dialog', { name: 'Geschützte PDF' }), 'Abbrechen');
  await expect(app.locator('.file-reports .banner-error')).toHaveText(
    '„geschuetzt.pdf“ ist mit einem Kennwort geschützt. Ohne das Kennwort lässt sich die PDF nicht öffnen.',
  );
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

test('a takeover read slowly survives an interim file saved meanwhile, not a part entered', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await box(app).fill('Beispielname');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const source = testInfo.outputPath('andere.json');
  await download(page, app, 'Zwischenstand speichern', source);
  await press(app, 'Fragebogen schließen');

  // Saving changes no answer, so the file is taken over all the same.
  await press(app, SOFORT);
  const status = app.locator('.take-over').getByRole('status');
  await app.locator('input[type=file]').setInputFiles(source);
  await expect(status).toContainText('Wird gelesen …');
  await download(page, app, 'Zwischenstand speichern', testInfo.outputPath('stand.json'));
  await expect(status).toContainText('Wird gelesen …');
  await expect(status).toHaveText('');
  await expect(app.locator('.banner').first()).toContainText('übernommen. Bitte im Interview');

  // A part entered meanwhile stays as it is, also where entering it changed no answer.
  await app.locator('input[type=file]').setInputFiles(source);
  await expect(status).toContainText('Wird gelesen …');
  await app.getByRole('button', { name: 'Weitermachen' }).first().click();
  await expect(app.locator('.banner-warning')).toContainText(
    'Der Fragebogen wurde geändert, während die Datei gelesen wurde.',
  );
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

test('a required table whose only row is empty is refused like one without rows', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'monatsmeldung-november-unterschrieben');
  await press(app, 'Neue Fassung beginnen');
  const fields = formFields('lohnmeldung', true);
  const openTable = async (id: string) => {
    const table = fields.find((field) => field.id === id);
    await app
      .locator('.summary-row')
      .filter({ has: page.locator('dt', { hasText: table?.label ?? '' }) })
      .getByRole('button', { name: /^(ändern|beantworten)$/ })
      .click();
    await expect.poll(() => heading(app)).toBe(table?.question);
    return table?.question;
  };
  const rows = app.locator('fieldset.table-row');
  const onlyAnEmptyRow = async () => {
    while ((await rows.count()) > 0) {
      await rows
        .first()
        .getByRole('button', { name: /entfernen$/ })
        .click();
    }
    await app.getByRole('button', { name: /hinzufügen$/ }).click();
  };
  // A voluntary table takes its empty row as none.
  const values = await openTable('monatWerte');
  await onlyAnEmptyRow();
  await app.locator('.nav .primary').click();
  await expect.poll(() => heading(app)).not.toBe(values);

  const people = await openTable('mitarbeitende');
  await onlyAnEmptyRow();
  const error = app.locator('.table-cell .field-error');
  await app.locator('.nav .primary').click();
  await expect(error).toHaveText('Bitte ausfüllen oder die Zeile entfernen.');
  await expect(rows.first().locator('input').first()).toBeFocused();
  await rows.first().locator('input').first().press('Enter');
  expect(await heading(app)).toBe(people);
  // The links that leave still pass; the summary names the table as missing.
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app.getByRole('group', { name: 'Fehlende Pflichtangaben' })).toBeVisible();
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
  // Typing on in a list scrolled by hand left its best matches out of sight (audit 2026-12-25).
  await app.getByRole('combobox').fill('a');
  await app.locator('.search-list').evaluate((list) => (list.scrollTop = list.scrollHeight));
  await page.keyboard.type('r');
  await expect(active).toHaveText('Argentinien');
  await expect.poll(inSight).toBe(true);
  await expectQuiet(page, found);
});

// The message asks to choose from the suggestions, but a press on the box showed none (audit 2026-12-25).
test('search list: a press on the box of a refused entry opens the list', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsdatum');
  const answers = { geburtsdatum: '17.05.1990', anschriftAusland: 'Ja' };
  await answerUntil(app, formFields('sofortmeldung', true), answers, 'anschriftStaat');
  const list = app.locator('.search-list');
  const state = app.getByRole('combobox');
  await state.fill('Kongo');
  await expect(list.getByRole('option')).toHaveCount(2);
  // The open list lies over the button.
  await page.keyboard.press('Escape');
  await press(app, 'Weiter');
  await expect(app.locator('.question .field-error')).toContainText('aus den Vorschlägen wählen');
  await expect(list).toHaveCount(0);
  await state.click();
  await expect(list.getByRole('option')).toHaveCount(2);
  // The box keeps the focus: another press opens the list again.
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await state.click();
  await expect(list.getByRole('option')).toHaveCount(2);
  await expectQuiet(page, found);
});

// Audit 2026-12-25: a right click chose the entry under it.
test('search list: a right click chooses no entry', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsdatum');
  const answers = { geburtsdatum: '17.05.1990', anschriftAusland: 'Ja' };
  await answerUntil(app, formFields('sofortmeldung', true), answers, 'anschriftStaat');
  const state = app.getByRole('combobox');
  await state.click();
  const entry = app.locator('.search-list').getByRole('option').nth(3);
  await entry.click({ button: 'right' });
  await expect(entry).toBeVisible();
  await expect(state).toHaveValue('');
  await expect(state).toBeFocused();
  const name = await entry.innerText();
  await entry.click();
  await expect(state).toHaveValue(name);
  await expectQuiet(page, found);
});

// The scrolling list was a tab stop of its own, gone with the focus on it (audit 2026-12-24).
test('search list: Tab leaves the open list for the next control', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'personalfragebogen-person-ab-geburtsdatum');
  await box(app).fill('17.05.1990');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Sind Sie in Deutschland geboren?');
  await press(app, 'Nein');
  await expect.poll(() => heading(app)).toBe('In welchem Staat sind Sie geboren?');
  const list = app.locator('.search-list');
  await app.getByRole('combobox').fill('a');
  await expect(list).toBeVisible();
  expect(await list.evaluate((own) => own.scrollHeight > own.clientHeight)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(list).toHaveCount(0);
  await expect(app.getByRole('button', { name: 'Zurück', exact: true })).toBeFocused();
  // A press beside the entries (the scroll bar, the line „weitere“) leaves the list open.
  await app.getByRole('combobox').focus();
  await list.locator('li.muted').click();
  await expect(app.getByRole('combobox')).toBeFocused();
  await expect(list).toBeVisible();
  await expectQuiet(page, found);
});

test('leaving the Kanzlei station while a file is being read asks first', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openApp(page);
  await press(app, 'Eingänge zusammenführen');
  const broken = testInfo.outputPath('kaputt.pdf');
  writeFileSync(broken, 'keine PDF');
  const asked: string[] = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  await app.locator('input[type=file]').first().setInputFiles(broken);
  await expect(app.getByRole('button', { name: 'Wird gelesen …' })).toBeVisible();
  await press(app, 'Zur Startseite');
  await expect.poll(() => asked).toEqual([expect.stringContaining('gehen verloren')]);
  await expect(app.getByRole('alert').filter({ hasText: 'kaputt.pdf' })).toBeVisible();
  // Read and nothing taken in: nothing to lose.
  await press(app, 'Zur Startseite');
  await expect(app.getByRole('button', { name: 'Dateien hinzufügen …' })).toHaveCount(0);
  expect(asked).toHaveLength(1);
  await expectQuiet(page, found);
});

// Audit 2026-12-25: such a file was said to be read in already and was in no inbox.
test('Kanzlei: a file removed while it is read in again is taken anew', async ({
  page,
}, testInfo) => {
  await slowReading(page);
  const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('eingang.json'),
  );
  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');
  const entry = app.locator('.inbox li').filter({ hasText: 'eingang.json' });
  const reading = app.getByRole('button', { name: 'Wird gelesen …' });
  const files = app.locator('input[type=file]').first();
  await files.setInputFiles(path);
  await expect(entry).toHaveCount(1);
  const broken = testInfo.outputPath('kaputt.pdf');
  writeFileSync(broken, 'keine PDF');
  await files.setInputFiles([broken, path]);
  await expect(reading).toBeVisible();
  await entry.getByRole('button', { name: 'entfernen' }).click();
  await expect(entry).toHaveCount(0);
  await expect(reading).toHaveCount(0);
  await expect(entry).toHaveCount(1);
  const twice = app.locator('.banner').filter({ hasText: 'schon eingelesen' });
  await expect(twice).toHaveCount(0);
  // The same file twice in one go still counts once.
  await files.setInputFiles([path, path]);
  await expect(twice).toHaveCount(2);
  await expect(entry).toHaveCount(1);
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

test('Enter in an empty required question does no more than the locked „Weiter“', async ({
  page,
}, testInfo) => {
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await expect(app.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled();
  await box(app).press('Enter');
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('zwischenstand.json'),
  );
  // Still unanswered, so the employer's name for the person is proposed there later.
  expect(readFileSync(path, 'utf8')).not.toContain('"familienname":null');
  await press(app, 'Weitermachen');
  await expect.poll(() => heading(app)).toBe(FAMILIENNAME);
  await box(app).fill('Musterfrau');
  await box(app).press('Enter');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await expectQuiet(page, found);
});

test('Enter passes a voluntary question left empty and a skipped one', async ({ page }) => {
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await press(app, 'Vorerst überspringen');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await press(app, 'Zurück');
  await expect.poll(() => heading(app)).toBe(FAMILIENNAME);
  await box(app).press('Enter');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await expectQuiet(page, found);
});

test('„Weiter“ on a skipped required question left empty keeps it unanswered', async ({
  page,
}, testInfo) => {
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await press(app, 'Vorerst überspringen');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await press(app, 'Zurück');
  await expect.poll(() => heading(app)).toBe(FAMILIENNAME);
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).not.toBe(FAMILIENNAME);
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('zwischenstand.json'),
  );
  // Still skipped and unanswered, so the employer's name for the person is proposed there later.
  const saved = readFileSync(path, 'utf8');
  expect(saved).toContain('"deferred":["familienname"]');
  expect(saved).not.toContain('"familienname":null');
  await expectQuiet(page, found);
});

test('a refused signature says why where the button is', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await press(app, 'Weiter zum Abschluss');
  const pad = app.locator('canvas.signature-pad');
  await pad.scrollIntoViewIfNeeded();
  const area = await pad.boundingBox();
  if (!area) throw new Error('no signature pad');
  await page.mouse.move(area.x + 50, area.y + 50);
  await page.mouse.down();
  await page.mouse.move(area.x + 55, area.y + 52);
  await page.mouse.up();
  await app.locator('label.confirm input').check();
  await press(app, 'Unterschreiben und abschließen');
  await expect(
    app.getByRole('alert').filter({ hasText: 'Die gezeichnete Unterschrift ist zu kurz.' }),
  ).toBeInViewport({ ratio: 1 });
  await expectQuiet(page, found);
});

// Audit 2026-12-25: „zu kurz“ stayed above the button over a full signature and over „Namen tippen“.
test('the message about a refused signature goes once the signature changes', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await press(app, 'Weiter zum Abschluss');
  await app.locator('label.confirm input').check();
  const pad = app.locator('canvas.signature-pad');
  const message = app.getByRole('alert').filter({ hasText: 'zu kurz' });
  const refuse = async () => {
    await pad.click();
    await press(app, 'Unterschreiben und abschließen');
    await expect(message).toBeVisible();
  };
  await refuse();
  await sign(page);
  await expect(message).toHaveCount(0);

  await press(app, 'Unterschrift löschen');
  await refuse();
  await app.getByText('Namen tippen').click();
  await expect(message).toHaveCount(0);
  await expectQuiet(page, found);
});

test('a refused table leads to the cell that is wrong', async ({ page }) => {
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
  await expect(rows).not.toHaveCount(0);
  for (let i = 0; i < 4; i++) await press(app, 'Weitere Zeile');
  // A missing required cell of the first row, far above the button.
  await rows.first().locator('input').first().fill('');
  await press(app, 'Zurück zur Zusammenfassung');
  const error = app.locator('.table-cell .field-error');
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(rows.first().locator('input').first()).toBeFocused();
  // The list of the cell does not open over the message.
  await expect(app.locator('.search-list')).toHaveCount(0);
  await expectQuiet(page, found);
});

test('Kanzlei: a refused PDF says why at its button', async ({ page }, testInfo) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await app
    .locator('.summary-row')
    .filter({ has: page.locator('dt', { hasText: 'Geburtsdatum' }) })
    .getByRole('button', { name: 'ändern' })
    .click();
  await box(app).fill('17.05.2010');
  await press(app, 'Zurück zur Zusammenfassung');
  await press(app, 'Weiter zum Abschluss');
  await app.getByRole('radio', { name: 'Namen tippen' }).click();
  await app.getByRole('textbox', { name: 'Ihr vollständiger Name' }).fill('Erika Musterfrau');
  await app.locator('label.confirm input').check();
  await press(app, 'Unterschreiben und abschließen');
  await toOverview(app);
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('minderjaehrig.json'),
  );
  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');
  await app.locator('input[type=file]').first().setInputFiles(path);
  const pdf = app.getByRole('button', { name: 'PDF zur Ablage' });
  await pdf.press('Enter');
  const refusal = app
    .getByRole('alert')
    .filter({ hasText: 'Die PDF kann noch nicht erstellt werden' });
  await expect(refusal).toBeInViewport({ ratio: 1 });
  await expect(pdf).toBeFocused();
  await expectQuiet(page, found);
});

// Audit 2026-12-25: on a touch device a file exists only in its message until it is handed over.
test('Kanzlei: the message of a written PDF stays when another file is written', async ({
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
      value: () => Promise.resolve(),
    });
  });
  const { found, app } = await openTestApp(page, 'kanzlei-ohne-gemeinsame-id');
  const cards = app.locator('.card').filter({ hasText: 'PDF zur Ablage' });
  await expect(cards).toHaveCount(2);
  const made = (n: number) => cards.nth(n).locator('.banner').filter({ hasText: 'PDF „' });
  for (const n of [0, 1]) {
    await cards.nth(n).getByRole('button', { name: 'PDF zur Ablage' }).click();
    await expect(made(n)).toHaveCount(1);
  }
  await expect(made(0).getByRole('button', { name: 'Speichern' })).toBeVisible();
  await press(cards.nth(1), 'Daten speichern (JSON)');
  const saved = cards.nth(1).locator('.banner').filter({ hasText: 'Daten der Zusammenführung' });
  await expect(saved).toBeVisible();
  await expect(made(1).getByRole('button', { name: 'Speichern' })).toBeVisible();

  // Written again, it replaces its own message; closed, only that one goes.
  await cards.nth(1).getByRole('button', { name: 'PDF zur Ablage' }).click();
  await expect(cards.nth(1).getByRole('button', { name: 'PDF zur Ablage' })).toBeEnabled();
  await expect(made(1)).toHaveCount(1);
  await saved.getByRole('button', { name: 'Meldung schließen' }).click();
  await expect(saved).toHaveCount(0);
  await expect(made(1)).toHaveCount(1);
  await expect(made(0)).toHaveCount(1);
  await expectQuiet(page, found);
});

test('Kanzlei: the message about the PDF speaks of filing it, not of passing it on', async ({
  page,
  context,
}, testInfo) => {
  const { found, app } = await openTestApp(page, 'kanzlei-sofortmeldung-vollstaendig');
  await press(app, 'PDF zur Ablage');
  const made = app.locator('.banner').filter({ hasText: 'PDF „' });
  await expect(made).toContainText('erstellt: vollständig – zur Ablage.');
  await expect(made).not.toContainText('weiter');
  await expectQuiet(page, found);

  // Only the employer's part: filed as well, the message names what is still open.
  const other = await context.newPage();
  const second = await openTestApp(other, 'sofortmeldung-arbeitgeber-abgeschlossen');
  const { path } = await download(
    other,
    second.app,
    'Zwischenstand speichern',
    testInfo.outputPath('arbeitgeber.json'),
  );
  await press(second.app, 'Fragebogen schließen');
  await press(second.app, 'Eingänge zusammenführen');
  await second.app.locator('input[type=file]').first().setInputFiles(path);
  await press(second.app, 'PDF zur Ablage');
  const partial = second.app.locator('.banner').filter({ hasText: 'PDF „' });
  await expect(partial).toContainText('erstellt – zur Ablage.');
  await expect(partial).toContainText('Noch offen: Ein erforderlicher Teil fehlt noch.');
  await expect(partial).not.toContainText('nächste Station');
  await expectQuiet(other, second.found);
});

test('Kanzlei: the link of a Mandant opens the form of the link the app was opened with', async ({
  page,
}) => {
  const { found, app } = await openApp(
    page,
    '#stammdaten=1&formular=sofortmeldung&firma=Beispiel%20Bau&betriebsnummer=12345671',
  );
  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');
  await app.locator('summary', { hasText: 'Stammdaten-Link' }).click();
  await expect(app.getByLabel('Was soll der Link öffnen?')).toHaveValue('sofortmeldung');
  await expectQuiet(page, found);
});

test('search list: Enter works again in a box with a chosen entry', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'personalfragebogen-person-ab-geburtsdatum');
  await box(app).fill('17.05.1990');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Sind Sie in Deutschland geboren?');
  await press(app, 'Nein');
  const country = 'In welchem Staat sind Sie geboren?';
  await expect.poll(() => heading(app)).toBe(country);
  const list = app.getByRole('combobox');
  await list.fill('land');
  for (let i = 0; i < 5; i++) await list.press('ArrowDown');
  await list.press('Enter');
  const chosen = await list.inputValue();
  expect(chosen).not.toBe('land');
  await app.getByRole('button', { name: 'Weiter', exact: true }).focus();
  await list.focus();
  // The one entry left is marked: Enter takes it, the next one goes on.
  await list.press('Enter');
  await expect(app.getByRole('listbox')).toHaveCount(0);
  await expect(list).toHaveValue(chosen);
  await list.press('Enter');
  await expect.poll(() => heading(app)).not.toBe(country);
  await expectQuiet(page, found);
});

test('the focus is not lost after a dialog, a closed message or an answer taken back', async ({
  page,
}) => {
  // At an address: a build without the local configuration offers no link from a file.
  const { app, quiet } = await openHosted(
    page,
    TEST_APP,
    '/?startpunkt=sofortmeldung-vollstaendig',
  );
  const pdf = app.getByRole('button', { name: 'PDF erstellen' });
  await pdf.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(pdf).toBeFocused();
  // „Link erstellen“ gives way to the link: the heading of its card.
  await app.getByRole('button', { name: 'Link erstellen' }).press('Enter');
  await protect(page, 'Ohne Kennwort');
  await expect.poll(() => focused(page)).toBe('H2 Stand');
  // „ändern“ gives way to the password.
  await app.getByRole('button', { name: 'ändern' }).press('Enter');
  await protect(page, 'Mit Kennwort schützen');
  await expect.poll(() => focused(page)).toBe('H2 Stand');
  await app.getByRole('button', { name: 'Meldung schließen' }).first().press('Enter');
  await expect.poll(() => focused(page)).toMatch(/^H2 /);

  await press(app, 'Fragebogen schließen');
  await press(app, 'Stammdaten-Link');
  await app.getByLabel('Was soll der Link öffnen?').selectOption('personalfragebogen');
  await app.getByRole('radio', { name: 'Nein' }).first().click();
  await app.getByRole('button', { name: 'Aus dem Link nehmen' }).first().press('Enter');
  await expect.poll(() => focused(page)).toMatch(/^P /);
  await quiet();
});

test('the focus is not lost with the offer of an interrupted questionnaire', async ({ page }) => {
  const { app, quiet } = await openHosted(page, APP);
  const offer = app.getByRole('heading', { name: 'Angefangener Fragebogen gefunden' });
  await personAtFamilyName(app);
  await page.goto('about:blank');
  // Over the overview a bookmark link opened: it is the page before and after.
  await page.goto('https://fragebogen.test/#stammdaten=1&formular=sofortmeldung');
  await expect(offer).toBeVisible();
  await expect(page.locator('body')).toBeFocused();
  await app.getByRole('button', { name: 'Fortsetzen' }).press('Enter');
  await expect(offer).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe('H2 Wer füllt jetzt aus?');
  await page.goto('about:blank');
  await page.goto('https://fragebogen.test/');
  await app.getByRole('button', { name: 'Löschen', exact: true }).press('Enter');
  await expect(offer).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe('H2 Neuer Fragebogen');
  await quiet();
});

test('the focus is not lost with the page that asks the password of a link', async ({ page }) => {
  const { app, quiet } = await openHosted(
    page,
    TEST_APP,
    '/?startpunkt=sofortmeldung-vollstaendig',
  );
  const password = await requestLink(app, 'Mit Kennwort schützen');
  const link = await app.getByLabel('Link zur Weitergabe').inputValue();
  // Without the offer to continue the questionnaire here, which would stand above it.
  await page.evaluate(() => localStorage.clear());
  await page.goto('about:blank');
  await page.goto(link);
  await page.getByLabel('Kennwort', { exact: true }).fill(password ?? '');
  await page.keyboard.press('Enter');
  await expect.poll(() => focused(page)).toBe('H2 Wer füllt jetzt aus?');
  await page.goto('about:blank');
  await page.goto(link);
  await page.getByRole('button', { name: 'Ohne diesen Link weiter' }).press('Enter');
  await expect.poll(() => focused(page)).toBe('H2 Neuer Fragebogen');
  await quiet();
});

test('the focus is not lost when a link is read in or days are removed', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'monatsmeldung-november-unterschrieben');
  await press(app, 'Neue Fassung beginnen');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await app
    .locator('.summary-row')
    .filter({ hasText: /^Abrechnungsmonat/ })
    .getByRole('button', { name: 'ändern' })
    .click();
  await box(app).fill('12.2026');
  await press(app, 'Zurück zur Zusammenfassung');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await app
    .locator('.summary-row')
    .filter({ hasText: 'krank (1 Tag)' })
    .getByRole('button', { name: 'ändern' })
    .click();
  const remove = app.getByRole('button', { name: 'Diese Tage entfernen' });
  await app.getByRole('button', { name: 'Weiter', exact: true }).click();
  await remove.press('Enter');
  await expect(remove).toHaveCount(0);
  // The calendar the days went from.
  await expect(app.getByRole('table').first()).toBeFocused();
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  await press(app, 'Fragebogen schließen');

  await press(app, 'Stammdaten-Link');
  await app.locator('#master-paste').fill('#stammdaten=1&formular=sofortmeldung&firma=Beispiel');
  await app.getByRole('button', { name: 'Einlesen' }).press('Enter');
  await expect(app.getByLabel('Was soll der Link öffnen?')).toBeFocused();
  await expectQuiet(page, found);
});

test('„PDF erstellen“ is locked while the PDF is written and keeps the focus', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
  // Pressed again as soon as it says that the PDF is being written.
  await page.evaluate(() => {
    new MutationObserver(() => {
      for (const button of document.querySelectorAll('button')) {
        if (button.textContent !== 'PDF wird erstellt …' || document.body.dataset.again) continue;
        document.body.dataset.again = 'pressed';
        button.click();
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  let downloads = 0;
  page.on('download', () => downloads++);
  await app.getByRole('button', { name: 'PDF erstellen' }).press('Enter');
  const written = page.waitForEvent('download');
  await protect(page, 'Ohne Kennwort');
  await written;
  const pdf = app.getByRole('button', { name: 'PDF erstellen' });
  await expect(pdf).toBeEnabled();
  await expect(pdf).toBeFocused();
  expect(await page.evaluate(() => document.body.dataset.again)).toBe('pressed');
  // Long enough for a second PDF, which took the time of the first.
  await page.waitForTimeout(2000);
  expect(downloads).toBe(1);
  await expectQuiet(page, found);
});

// Named in the question on the birth name.
const ANSWERED = { familienname: 'Musterfrau' };
/** The person's part of the Personalfragebogen, opened at the question of `fieldId`. */
async function personAt(app: Locator, fieldId: string): Promise<void> {
  await press(app, 'Ich bin: Beschäftigte Person');
  await answerUntil(app, formFields('personalfragebogen', false), ANSWERED, fieldId);
}
// Two preselected questions in a row, each on a page of its own.
const RENTE = /^Beziehen Sie eine Rente/;
const PENSION = /^Beziehen Sie, wenn diese Beschäftigung beginnt, eine Pension/;

test('a double click answers one question, never the next one too', async ({ page }) => {
  const { found, app } = await openApp(page, '#stammdaten=1&formular=personalfragebogen');
  await personAt(app, 'bezugRente');
  await expect.poll(() => heading(app)).toMatch(RENTE);
  // The press of a hand, long enough for the next question to be drawn between the clicks.
  await app.getByRole('radio').last().dblclick({ delay: 80 });
  await expect.poll(() => heading(app)).toMatch(PENSION);
  await expect(app.locator('.question')).toContainText('Vorbelegt – bitte prüfen.');
  // „Weiter“ too: the preselected question after it is not accepted unseen.
  await app.getByRole('button', { name: 'Zurück' }).click();
  await expect.poll(() => heading(app)).toMatch(RENTE);
  await app.getByRole('button', { name: 'Weiter', exact: true }).dblclick({ delay: 80 });
  await expect.poll(() => heading(app)).toMatch(PENSION);
  await app.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect.poll(() => heading(app)).not.toMatch(PENSION);
  await expectQuiet(page, found);
});

test('a double click on the page that asks the password of a link opens no questionnaire', async ({
  page,
}) => {
  // Never opened here, so any bytes will do.
  const link = lockedTransferFragment({
    salt: new Uint8Array(TRANSFER_LOCK.saltBytes),
    iv: new Uint8Array(TRANSFER_LOCK.ivBytes),
    ciphertext: new Uint8Array(64),
  });
  if (!link.ok) throw new Error('link too long');
  const { found, app } = await openApp(page, link.fragment);
  await app.getByRole('button', { name: 'Ohne diesen Link weiter' }).dblclick({ delay: 80 });
  await expect.poll(() => heading(app)).toBe('Neuer Fragebogen');
  await page.waitForTimeout(600);
  expect(await heading(app)).toBe('Neuer Fragebogen');
  await press(app, SOFORT);
  await expect.poll(() => heading(app)).toBe('Wer füllt jetzt aus?');
  await expectQuiet(page, found);
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 800, height: 1100 }, hasTouch: true });

  test('a double tap answers one question, never the next one too', async ({ page }) => {
    const { found, app } = await openApp(page, '#stammdaten=1&formular=personalfragebogen');
    await personAt(app, 'bezugRente');
    const button = app.getByRole('radio').last();
    // Tall enough that nothing scrolls: the next question's answers stand at the same place.
    // The page has come to rest, and a tap counts once the question was there for a moment.
    await page.waitForTimeout(500);
    const area = await button.boundingBox();
    if (!area) throw new Error('no answer button');
    const at = [area.x + area.width / 2, area.y + area.height / 2] as const;
    await page.touchscreen.tap(...at);
    await page.touchscreen.tap(...at);
    await expect.poll(() => heading(app)).toMatch(PENSION);
    await page.waitForTimeout(400);
    await app.getByRole('radio', { name: 'Nein' }).tap();
    await expect.poll(() => heading(app)).not.toMatch(PENSION);
    await expectQuiet(page, found);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  test('the outcome of a file action comes into sight', async ({ page }, testInfo) => {
    await slowReading(page);
    const broken = testInfo.outputPath('kaputt.json');
    writeFileSync(broken, '{"x":1}');
    const { found, app } = await openApp(page);
    const open = app.getByRole('button', { name: 'Datei öffnen …' });
    await open.scrollIntoViewIfNeeded();
    await app.locator('input[type=file]').setInputFiles(broken);
    await expect(app.locator('.banner-error')).toBeInViewport({ ratio: 1 });

    // The overview: it says that it reads, then what came of it.
    await press(app, 'Personalfragebogen');
    const takeOver = app.getByRole('button', { name: 'Angaben aus einer anderen Datei' });
    await takeOver.scrollIntoViewIfNeeded();
    await app.locator('input[type=file]').setInputFiles(broken);
    await expect(app.locator('.take-over').getByRole('status')).toContainText('Wird gelesen …');
    await expect(app.locator('.banner-error')).toBeInViewport({ ratio: 1 });
    await expect(app.locator('.take-over').getByRole('status')).toHaveText('');

    // The interim file at the end of a long summary.
    await press(app, 'Ich bin: Arbeitgeber');
    await app.getByRole('button', { name: SUMMARY_LINK }).click();
    await press(app, 'Zwischenstand speichern');
    await expect(
      app.locator('.banner-success').filter({ hasText: 'Zwischenstand' }),
    ).toBeInViewport({ ratio: 1 });
    await expectQuiet(page, found);
  });

  // Audit 2026-12-25: „Zurück“ stood in full width above the others, on a wide screen next to them.
  test('„Zurück“ of the password dialog is on the left, on a phone next to the main action', async ({
    page,
  }) => {
    const { found, app } = await openTestApp(page, 'sofortmeldung-arbeitgeber-abgeschlossen');
    await press(app, 'PDF erstellen');
    const ask = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
    await ask.getByRole('button', { name: 'Mit Kennwort schützen', exact: true }).click();
    const place = async (locator: Locator) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error('not shown');
      return box;
    };
    for (const width of [390, 1000]) {
      await page.setViewportSize({ width, height: 664 });
      const row = await place(ask.locator('.nav'));
      const back = await place(ask.getByRole('button', { name: 'Zurück' }));
      const main = await place(ask.getByRole('button', { name: 'Mit diesem Kennwort weiter' }));
      expect(Math.abs(back.x - row.x), `${width} px`).toBeLessThan(2);
      expect(back.x + back.width, `${width} px`).toBeLessThanOrEqual(main.x);
      // Only the phone promises one row for both (styles.css): the dialog is too narrow for all three.
      if (width === 390) expect(Math.abs(back.y - main.y)).toBeLessThan(2);
    }
    await expectQuiet(page, found);
  });
});

test.describe('on a narrow phone', () => {
  test.use({ viewport: { width: 360, height: 664 }, hasTouch: true });

  // Audit 2026-12-25: the list took the width of its longest entry, and the page moved sideways.
  test('the Stammdaten-Link form is no wider than the screen', async ({ page }) => {
    const { found, app } = await openApp(page);
    await press(app, 'Stammdaten-Link');
    await expect(app.getByLabel('Was soll der Link öffnen?')).toBeVisible();
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    expect(await width()).toBeLessThanOrEqual(360);
    await press(app, 'Zur Startseite');
    await press(app, 'Eingänge zusammenführen');
    await app.locator('summary', { hasText: 'Stammdaten-Link' }).click();
    await expect(app.getByLabel('Was soll der Link öffnen?')).toBeVisible();
    expect(await width()).toBeLessThanOrEqual(360);
    await expectQuiet(page, found);
  });

  // Audit 2026-12-25: „Schwarzarbeitsbekämpfungsgesetz“ in a heading ran off the screen.
  test('a long word in a heading stays in its card', async ({ page }) => {
    const { found, app } = await openApp(page);
    await press(app, SOFORT);
    await press(app, 'Ich bin: Beschäftigte Person');
    await app.locator('.card input[type=checkbox]').check();
    await press(app, 'Weiter');
    const title = app.locator('.card h2').first();
    await expect(title).toContainText('Schwarzarbeitsbekämpfungsgesetz');
    const past = await title.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(past).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    await expectQuiet(page, found);
  });
});

test.describe('on a phone, a refused answer', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  // Audit 2026-12-25: the message stood below ten options, behind the row of buttons.
  test('shows its message, also the second time', async ({ page }) => {
    const { found, app } = await openApp(page);
    await press(app, 'Dienstwagen: Überlassung');
    await press(app, 'Ich bin: Arbeitgeber');
    const answers = {
      agFirma: 'Beispiel Bau GmbH',
      agFamilienname: 'Muster',
      agVorname: 'Erika',
      agPersonalnummer: '',
      agAngabenAb: '01.11.2026',
      agKennzeichen: 'B-AB 123',
      agFahrzeug: 'Beispiel Kombi',
      agErstzulassung: '01.10.2026',
      agListenpreis: '40000',
      agSonderausstattung: '0',
      agAntrieb: 'verbrenner',
      agUeberlassenAb: '01.11.2026',
      agUeberlassenBis: '',
      agPrivatnutzung: 'Ja',
      agErsteTaetigkeitsstaette: 'keine',
    };
    await answerUntil(app, formFields('dienstwagen', false), answers, 'agSonderfaelle');
    const options = app.locator('.question input[type=checkbox]');
    const message = app.locator('.field-error');
    const inSight = async () => {
      await expect(message).toBeInViewport({ ratio: 1 });
      const text = await message.boundingBox();
      const buttons = await app.locator('.interview .nav').boundingBox();
      expect((text?.y ?? 0) + (text?.height ?? 0)).toBeLessThanOrEqual(buttons?.y ?? 0);
    };
    await options.last().click();
    await expect(options.last()).toBeChecked();
    await options.first().click();
    await inSight();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await options.first().click();
    await inSight();
    await expectQuiet(page, found);
  });
});

test.describe('on a phone, a refused table cell', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  // Audit 2026-12-25: a cell of twelve months is higher than the screen; centred, it hid its name
  // above and its message behind the row of buttons.
  test('shows its name and its message, however high it is', async ({ page }) => {
    const { found, app } = await openTestApp(
      page,
      'personalfragebogen-teilzeit-berufskennziffer-offen',
    );
    await app.getByRole('button', { name: SUMMARY_LINK }).click();
    await app
      .locator('.summary-row')
      .filter({ has: page.locator('dt', { hasText: 'Einmalzahlungen' }) })
      .getByRole('button', { name: 'ändern' })
      .click();
    await press(app, 'Einmalzahlung hinzufügen');
    await app.getByRole('radio', { name: 'Weihnachtsgeld' }).click();
    await app.locator('.table-row input').first().fill('1000');
    const cell = app.locator('.table-cell').filter({ hasText: 'Monat der Zahlung' });
    for (let i = 0; i < 2; i++) {
      await app.locator('.interview .nav .primary').click();
      await expect(cell.locator('.field-error')).toBeInViewport({ ratio: 1 });
      await expect(cell.locator('.cell-label')).toBeInViewport({ ratio: 1 });
      const message = await cell.locator('.field-error').boundingBox();
      const buttons = await app.locator('.interview .nav').boundingBox();
      expect((message?.y ?? 0) + (message?.height ?? 0)).toBeLessThanOrEqual(buttons?.y ?? 0);
      await expect(cell.getByRole('radio', { name: 'Januar' })).toBeFocused();
    }
    // The message goes with the answer: the option that moves up is not chosen by a double click.
    const month = cell.getByRole('radio', { name: 'März' });
    const at = await month.boundingBox();
    // Longer than the double click of „Weiter“ is waited for.
    await page.waitForTimeout(600);
    await month.dblclick({ position: { x: 20, y: (at?.height ?? 0) - 4 } });
    await expect(cell.locator('.field-error')).toHaveCount(0);
    await expect(month).toBeChecked();
    await expectQuiet(page, found);
  });
});

test('Kanzlei: what a file led to goes once its questionnaire changed', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'kanzlei-zwei-fassungen');
  await app.getByRole('button', { name: 'Diese Fassung gilt' }).first().click();
  await press(app, 'Daten speichern (JSON)');
  const saved = app.locator('.banner').filter({ hasText: 'Daten der Zusammenführung gespeichert' });
  await expect(saved).toBeVisible();
  await app.getByRole('button', { name: 'zurücknehmen' }).click();
  await expect(app.getByRole('button', { name: 'Diese Fassung gilt' }).first()).toBeVisible();
  await expect(saved).toHaveCount(0);
  await expectQuiet(page, found);
});

test('a link to a form without master data says nothing about its data', async ({ page }) => {
  const { found, app } = await openApp(page, '#stammdaten=1&formular=steuerfreigabe');
  const banner = app.locator('.banner-info').filter({ hasText: 'aus Ihrem Lesezeichen' });
  await expect(banner.locator('p').first()).toHaveText(
    /^Neuer Fragebogen „[^“]+“ aus Ihrem Lesezeichen\.$/,
  );
  await press(app, 'Fragebogen schließen');
  await press(app, 'Stammdaten-Link');
  await app.getByLabel('Was soll der Link öffnen?').selectOption('steuerfreigabe');
  await expect(app.locator('.master-link-form')).toContainText(
    /Geöffnet beginnt er einen neuen Fragebogen „[^“]+“\.$/,
  );
  await expectQuiet(page, found);
});

// Audit 2026-12-25: the link leaves the form out, so this app could not open its own link; copying it
// took the questionnaire out of the browser.
test('no link for a questionnaire whose form version only its file describes', async ({
  page,
}, testInfo) => {
  const { app } = await openTestApp(page, 'eigenbeleg-vorgangsart-offen');
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('entwurf.json'),
  );
  const { app: live, quiet } = await openHosted(page, APP);
  await live.locator('input[type=file]').setInputFiles(path);
  await expect.poll(() => heading(live)).toBe('Wer füllt jetzt aus?');
  await expect(live.locator('main')).toContainText(
    'Als Link geht dieser Fragebogen nicht: Diese App enthält seine Formularfassung nicht',
  );
  await expect(live.getByRole('button', { name: 'Link erstellen' })).toHaveCount(0);
  await quiet();
});

test('a link without data for its form says nothing about them', async ({ page }) => {
  const { found, app } = await openApp(
    page,
    '#stammdaten=1&formular=sofortmeldung&mandantennummer=10023',
  );
  const banner = app.locator('.banner-info').filter({ hasText: 'aus Ihrem Lesezeichen' });
  await expect(banner.locator('p').first()).toHaveText(
    /^Neuer Fragebogen „[^“]+“ aus Ihrem Lesezeichen\.$/,
  );
  await expectQuiet(page, found);
});

// Audit 2026-12-25: the clipboard answered after the role was entered, and the questionnaire of the
// overview was put back: a page without any card.
test('a clipboard that answers late leaves the part entered meanwhile', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            setTimeout(() => {
              resolve();
              document.documentElement.dataset.copied = 'yes';
            }, 1000);
          }),
      },
    });
  });
  const { app, quiet } = await openHosted(page, APP);
  await press(app, SOFORT);
  await requestLink(app);
  await app.getByRole('button', { name: 'Kopieren' }).click();
  await app.getByRole('button', { name: 'Ich bin: Beschäftigte Person' }).click();
  const first = await heading(app);
  await expect(page.locator('html[data-copied]')).toHaveCount(1);
  await page.waitForTimeout(200);
  await expect(app.locator('.card')).toHaveCount(1);
  expect(await heading(app)).toBe(first);
  await quiet();
});

test('texts about the data of a link follow their number', async ({ page }) => {
  // One more datum than the employer's part takes: the Mandantennummer belongs to other forms.
  const { found, app } = await openApp(
    page,
    '#stammdaten=1&firma=Beispiel+Bau+GmbH&betriebsnummer=12345671&mandantennummer=10023',
  );
  await press(app, SOFORT);
  await press(app, 'Ich bin: Arbeitgeber');
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await expect(app.locator('.card')).toContainText(
    'Eine weitere Angabe aus Ihrem bisherigen Link bleibt erhalten.',
  );
  await app.getByRole('button', { name: 'Fragebogen verwerfen' }).click();

  await press(app, 'Stammdaten-Link');
  const form = app.locator('.master-link-form');
  const read = async (fragment: string) => {
    await form.locator('#master-paste').fill(`https://example.org/${fragment}`);
    await press(form, 'Einlesen');
  };
  await read('#stammdaten=1&formular=sofortmeldung&betriebsnummer=12345671');
  await expect(form).toContainText('Link eingelesen: 1 Angabe. Sie können sie jetzt ändern.');
  await read('#stammdaten=1&formular=sepa-mandat');
  await expect(form).toContainText('Link eingelesen: Er enthält keine Stammdaten.');
  await expectQuiet(page, found);
});

test('a Stammdaten-Link does not hide that another station’s answer changed', async ({
  page,
}, testInfo) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-unterschrieben');
  // The employer's draft takes the name over, then the person signs another one.
  await press(app, 'Ich bin: Arbeitgeber');
  await app.getByRole('button', { name: PAUSE_LINK }).click();
  await press(app, 'Neue Fassung beginnen');
  const name = formFields('sofortmeldung', true).find((field) => field.id === 'familienname');
  await app
    .locator('.summary-row')
    .filter({ has: page.locator('dt', { hasText: name?.label ?? '' }) })
    .first()
    .getByRole('button', { name: 'ändern' })
    .click();
  await expect.poll(() => heading(app)).toBe(FAMILIENNAME);
  await box(app).fill('Neumann');
  await press(app, 'Zurück zur Zusammenfassung');
  await press(app, 'Weiter zum Abschluss');
  await press(app, 'Namen tippen');
  await app.locator('.typed-name input').fill('Erika Neumann');
  await app.locator('label.confirm input').check();
  await press(app, 'Unterschreiben und abschließen');
  await toOverview(app);
  const { path } = await download(
    page,
    app,
    'Zwischenstand speichern',
    testInfo.outputPath('zwischenstand.json'),
  );
  await expectQuiet(page, found);

  await page.goto('about:blank');
  const next = await openApp(page, '#stammdaten=1&firma=Beispiel+Bau+GmbH&betriebsnummer=12345671');
  await next.app.locator('input[type=file]').setInputFiles(path);
  await press(next.app, 'Weitermachen');
  const banner = next.app.locator('.banner');
  await expect(banner).toContainText(
    'Die Antworten aus Ihrem Link stehen schon da und werden nicht mehr gefragt.',
  );
  await expect(banner).toContainText('ist jetzt „Neumann“.');
  await expectQuiet(page, next.found);
});

test('the focus follows the password question and stays after a wrong password', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
  await app.getByRole('button', { name: 'PDF erstellen' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
  await expect(dialog.getByRole('button', { name: 'Ohne Kennwort' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Mit Kennwort schützen' }).press('Enter');
  await expect(dialog.getByLabel('Kennwort', { exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: 'Zurück' }).press('Enter');
  await expect(dialog.getByRole('button', { name: 'Ohne Kennwort' })).toBeFocused();
  await expectQuiet(page, found);

  // Never opened, so any bytes will do.
  const link = lockedTransferFragment({
    salt: new Uint8Array(TRANSFER_LOCK.saltBytes),
    iv: new Uint8Array(TRANSFER_LOCK.ivBytes),
    ciphertext: new Uint8Array(64),
  });
  if (!link.ok) throw new Error('link too long');
  await page.goto('about:blank');
  const locked = await openApp(page, link.fragment);
  await locked.app.getByLabel('Kennwort').fill('falsch');
  const open = locked.app.getByRole('button', { name: 'Öffnen' });
  await open.press('Enter');
  await expect(locked.app.getByRole('alert')).toContainText('Das Kennwort passt nicht');
  await expect(open).toBeFocused();
  await expectQuiet(page, locked.found);
});

// Audit 2026-12-26: the dialog puts the focus on „Ohne Kennwort“, and the second press fell on it: the
// PDF was written without a password, and nobody had seen the question.
test('a second or held Enter does not answer the password question unseen', async ({ page }) => {
  const { app, quiet } = await openHosted(
    page,
    TEST_APP,
    '/?startpunkt=sofortmeldung-vollstaendig',
  );
  let downloads = 0;
  page.on('download', () => downloads++);
  const pdf = app.getByRole('button', { name: 'PDF erstellen' });
  const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
  const without = dialog.getByRole('button', { name: 'Ohne Kennwort' });
  /** Held as long as a slow finger does: the repeats begin after half a second. */
  const hold = async () => {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(500);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.down('Enter');
      await page.waitForTimeout(40);
    }
    await page.keyboard.up('Enter');
  };

  await pdf.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(180);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await expect(without).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pdf).toBeFocused();
  await hold();
  await expect(without).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await app.getByRole('button', { name: 'Link erstellen' }).focus();
  await hold();
  await expect(without).toBeFocused();
  // Back from the password: „Ohne Kennwort“ takes the focus again.
  await dialog.getByRole('button', { name: 'Mit Kennwort schützen' }).press('Enter');
  await dialog.getByRole('button', { name: 'Zurück' }).focus();
  await hold();
  await expect(without).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(downloads).toBe(0);

  // Read and answered with the keyboard; the button that opened the dialog gets the focus back and
  // is not pressed again.
  await pdf.focus();
  await page.keyboard.press('Enter');
  await expect(without).toBeFocused();
  await page.waitForTimeout(500);
  await hold();
  await expect(app.locator('.banner-success').filter({ hasText: 'PDF „' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(downloads).toBe(1);
  await quiet();
});

test('hand-over to the payroll program: the entry of the box found again, one sheet, the focus', async ({
  page,
}) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  const { found, app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
  const exp = app.locator('.export');
  // An entry of a list just chosen or prefilled is what its list shows, not „Kein Eintrag passt.“
  const boxes = exp.getByRole('combobox');
  for (let i = 0; i < (await boxes.count()); i++) {
    await boxes.nth(i).focus();
    if ((await boxes.nth(i).inputValue()) === '') await exp.getByRole('option').first().click();
    await boxes.nth(i).blur();
    const text = await boxes.nth(i).inputValue();
    await boxes.nth(i).focus();
    expect((await exp.getByRole('option').first().textContent()) === text, `box ${i + 1}`).toBe(
      true,
    );
    await boxes.nth(i).blur();
  }

  let downloads = 0;
  page.on('download', () => downloads++);
  const sheet = exp.getByRole('button', { name: 'Erfassungsblatt als PDF' });
  await sheet.dblclick();
  await expect.poll(() => downloads).toBe(1);
  await expect(sheet).toBeEnabled();
  // Long enough for a second one.
  await page.waitForTimeout(2000);
  expect(downloads).toBe(1);

  await exp.locator('.export-numbers input').first().fill('10001');
  await exp.locator('.export-numbers input').last().fill('43');
  await exp.getByRole('radio', { name: 'neu anlegen' }).check();
  const file = exp.getByRole('button', { name: 'Importdatei herunterladen' });
  await expect(file).toBeEnabled();
  await file.press('Enter');
  const question = exp.getByRole('alertdialog', { name: 'Sicherheitsfrage' });
  await expect(question.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  // Read first: a second press right after the first does not answer it (audit 2026-12-26).
  await page.keyboard.press('Enter');
  await expect(question).toBeVisible();
  await page.waitForTimeout(500);
  await question.getByRole('button', { name: 'Abbrechen' }).press('Enter');
  await expect(question).toHaveCount(0);
  await expect(file).toBeFocused();
  await expectQuiet(page, found);
});

test('a sheet of one page is not „1 Seiten“', async ({ page }) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  const { found, app } = await openTestApp(page, 'kanzlei-sofortmeldung-personalnummer');
  await app.locator('.export').getByRole('button', { name: 'Erfassungsblatt als PDF' }).click();
  await expect(app.locator('.banner').filter({ hasText: 'Erfassungsblatt „' })).toContainText(
    'erstellt (1 Seite) – zur Ablage in der Personalakte.',
  );
  await expectQuiet(page, found);
});

test('the message about a written sheet goes once an input it was written with changed', async ({
  page,
}) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  const { found, app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
  const exp = app.locator('.export');
  const number = exp.locator('.export-numbers input').last();
  const message = exp.locator('.banner').filter({ hasText: 'Erfassungsblatt „' });
  await number.fill('77');
  await exp.getByRole('button', { name: 'Erfassungsblatt als PDF' }).click();
  await expect(message).toContainText('MA77');
  // Only looking keeps it.
  await exp.getByRole('button', { name: 'Erfassungsblatt ansehen' }).click();
  await expect(message).toBeVisible();
  await number.fill('78');
  await expect(message).toHaveCount(0);
  await expectQuiet(page, found);
});

// Audit 2026-12-25: a decision taken back or questionnaires joined emptied the boxes, and every file
// read in took the message with „Teilen“ away.
test('the entries of the hand-over outlive decisions, the message a file of someone else', async ({
  page,
}, testInfo) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  const { found, app } = await openTestApp(page, 'kanzlei-zwei-fassungen');
  const number = app.locator('.export-numbers input').last();
  const create = app.getByRole('radio', { name: 'neu anlegen' });
  const chooseVersion = () =>
    app.getByRole('button', { name: 'Diese Fassung gilt' }).first().click();
  await chooseVersion();
  await number.fill('77');
  await create.check();
  await app.getByRole('button', { name: 'zurücknehmen' }).click();
  await expect(number).toHaveCount(0);
  await chooseVersion();
  await expect(number).toHaveValue('77');
  await expect(create).toBeChecked();

  await app.getByRole('button', { name: 'Erfassungsblatt als PDF' }).click();
  const message = app.locator('.export .banner').filter({ hasText: 'Erfassungsblatt „' });
  await expect(message).toContainText('MA77');
  const broken = testInfo.outputPath('kaputt.json');
  writeFileSync(broken, '{"x":1}');
  await app.locator('input[type=file]').first().setInputFiles(broken);
  await expect(app.getByRole('alert').filter({ hasText: 'kaputt.json' })).toBeVisible();
  await expect(message).toBeVisible();
  await expectQuiet(page, found);
});

test('the entries of the hand-over stay when two questionnaires are joined', async ({ page }) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  const { found, app } = await openTestApp(page, 'kanzlei-ohne-gemeinsame-id');
  const numbers = app.locator('.export-numbers');
  await expect(numbers).toHaveCount(2);
  // The one whose id the joined questionnaire does not take over.
  const ids = (await app.locator('.card:has(.export) h2').allTextContents()).map((title) =>
    title.slice(-8),
  );
  const later = (ids[0] ?? '') > (ids[1] ?? '') ? 0 : 1;
  await numbers.nth(later).locator('input').last().fill('77');
  await app.getByRole('button', { name: 'Zusammenführen' }).click();
  await expect(numbers).toHaveCount(1);
  await expect(numbers.locator('input').last()).toHaveValue('77');

  // Joined by mistake: the other one is as empty as before (audit 2026-12-25).
  const existing = app.getByRole('radio', { name: 'vorhandenen Mitarbeiter ergänzen' });
  await existing.check();
  await app.getByRole('button', { name: 'zurücknehmen' }).click();
  await expect(numbers).toHaveCount(2);
  await expect(numbers.nth(later).locator('input').last()).toHaveValue('77');
  await expect(
    numbers
      .nth(1 - later)
      .locator('input')
      .last(),
  ).toHaveValue('');
  await expect(existing.nth(0)).not.toBeChecked();
  await expect(existing.nth(1)).not.toBeChecked();
  await expectQuiet(page, found);
});

/** Whether the browser would ask before this page is closed or loaded again. */
const asksBeforeClosing = (page: Page) =>
  page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

/** Opens the table "Werte für den Abrechnungsmonat" from the summary. */
async function changeValues(app: Locator): Promise<void> {
  await app
    .locator('.summary-row')
    .filter({ hasText: 'Werte für den Abrechnungsmonat' })
    .getByRole('button', { name: 'ändern' })
    .click();
  await expect(app.getByRole('button', { name: /^Weitere Zeile/ })).toBeVisible();
}

async function addValue(app: Locator): Promise<void> {
  await app.getByRole('button', { name: /^Weitere Zeile/ }).click();
  await app.locator('.table-row').last().locator('input').first().fill('Muster, Mia');
}

test('table rows nobody took over yet count as unsaved, an untouched table does not', async ({
  page,
}, testInfo) => {
  const { found, app } = await openTestApp(page, 'monatsmeldung-november-unterschrieben');
  await press(app, 'Neue Fassung beginnen');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await download(page, app, 'Zwischenstand speichern', testInfo.outputPath('stand.json'));
  await changeValues(app);
  expect(await asksBeforeClosing(page)).toBe(false);
  await addValue(app);
  await expect.poll(() => asksBeforeClosing(page)).toBe(true);
  await expectQuiet(page, found);
});

test('the typed text of a question counts as unsaved until it is as it was', async ({
  page,
}, testInfo) => {
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await download(page, app, 'Zwischenstand speichern', testInfo.outputPath('stand.json'));
  await app
    .getByRole('group', { name: 'Fehlende Pflichtangaben' })
    .getByRole('button', { name: 'beantworten' })
    .first()
    .click();
  await expect.poll(() => heading(app)).toBe(FAMILIENNAME);
  expect(await asksBeforeClosing(page)).toBe(false);
  await box(app).fill('Muster');
  await expect.poll(() => asksBeforeClosing(page)).toBe(true);
  await box(app).fill('');
  await expect.poll(() => asksBeforeClosing(page)).toBe(false);
  await expectQuiet(page, found);
});

/** Counts and refuses every question from now on, instead of the guard, which accepts them. */
function refuseQuestions(page: Page): string[] {
  const asked: string[] = [];
  page.removeAllListeners('dialog');
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  return asked;
}

/** The copy button of a link works although the browser grants no clipboard here. */
const clipboardWorks = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.resolve() },
    });
  });

test('Stammdaten-Link: what was typed is asked for until the link is copied', async ({ page }) => {
  await clipboardWorks(page);
  const { found, app } = await openApp(page);
  await press(app, 'Stammdaten-Link erstellen oder ändern');
  const form = app.locator('div.master-link-form');
  await form.locator('#master-opens').selectOption('personalfragebogen');
  // Choosing the form is no input worth a question.
  expect(await asksBeforeClosing(page)).toBe(false);
  await form.locator('#master-firma').fill('Beispiel Gastro GmbH');
  await expect.poll(() => asksBeforeClosing(page)).toBe(true);
  const asked = refuseQuestions(page);
  const home = app.getByRole('button', { name: 'Zur Startseite' });
  await home.click();
  expect(asked).toEqual([
    'Ihre Eingaben zum Stammdaten-Link gehen verloren; der Link ist so noch nicht kopiert. Zur Startseite?',
  ]);
  await expect(form.locator('#master-firma')).toHaveValue('Beispiel Gastro GmbH');
  // As it was: nothing to lose.
  await form.locator('#master-firma').fill('');
  await expect.poll(() => asksBeforeClosing(page)).toBe(false);

  await form.locator('#master-firma').fill('Beispiel Gastro GmbH');
  await form.getByRole('button', { name: 'Kopieren' }).click();
  await expect(form).toContainText('Link kopiert.');
  await expect.poll(() => asksBeforeClosing(page)).toBe(false);
  // Changed since: the copied link is another one.
  await form.locator('#master-firma').fill('Beispiel Hotel GmbH');
  await expect.poll(() => asksBeforeClosing(page)).toBe(true);
  // Copied by hand, as the page asks when the browser refuses the button.
  await form.getByLabel('Stammdaten-Link').focus();
  await page.keyboard.press('ControlOrMeta+C');
  await expect.poll(() => asksBeforeClosing(page)).toBe(false);
  await home.click();
  await expect(app.getByRole('button', { name: /^Stammdaten-Link erstellen/ })).toBeVisible();
  expect(asked).toHaveLength(1);
  await expectQuiet(page, found);
});

test('Stammdaten-Link: entries the copied link leaves out are still asked for', async ({
  page,
}) => {
  await clipboardWorks(page);
  const { found, app } = await openApp(page);
  await press(app, 'Stammdaten-Link erstellen oder ändern');
  const form = app.locator('div.master-link-form');
  const opens = form.locator('#master-opens');
  await opens.selectOption('personalfragebogen');
  await form.locator('#master-firma').fill('Beispiel Gastro GmbH');
  await form.locator('#master-betriebsstaette').fill('Filiale Nord');
  await opens.selectOption('sofortmeldung');
  await expect(form).toContainText('Nicht in diesem Link, weil sie zu anderen Formularen gehören:');
  await form.getByRole('button', { name: 'Kopieren' }).click();
  await expect(form).toContainText('Link kopiert.');
  expect(await asksBeforeClosing(page)).toBe(true);
  // Copied for its own form too, every entry is in a link.
  await opens.selectOption('personalfragebogen');
  await form.getByRole('button', { name: 'Kopieren' }).click();
  await expect.poll(() => asksBeforeClosing(page)).toBe(false);
  await opens.selectOption('sofortmeldung');
  expect(await asksBeforeClosing(page)).toBe(false);
  await expectQuiet(page, found);
});

test('Stammdaten-Link: a link read in replaces typed entries only when agreed', async ({
  page,
}) => {
  const { found, app } = await openApp(page);
  await press(app, 'Stammdaten-Link erstellen oder ändern');
  const form = app.locator('div.master-link-form');
  const paste = form.locator('#master-paste');
  const firm = form.locator('#master-firma');
  const link = '#stammdaten=1&formular=personalfragebogen&betriebsstaette=Filiale';
  await form.locator('#master-opens').selectOption('personalfragebogen');
  await firm.fill('Beispiel Gastro GmbH');
  const asked = refuseQuestions(page);
  await paste.fill(link);
  await press(form, 'Einlesen');
  expect(asked).toEqual([
    'Ihre Eingaben zum Stammdaten-Link gehen verloren; der Link ist so noch nicht kopiert. Den eingefügten Link einlesen?',
  ]);
  await expect(firm).toHaveValue('Beispiel Gastro GmbH');
  await expect(paste).toHaveValue(link);
  // Nothing typed: nothing to ask.
  await firm.fill('');
  await press(form, 'Einlesen');
  await expect(form).toContainText('Link eingelesen: 1 Angabe.');
  await expect(form.locator('#master-betriebsstaette')).toHaveValue('Filiale');
  expect(asked).toHaveLength(1);
  await expectQuiet(page, found);
});

test('Stammdaten-Link in the Kanzlei station: leaving asks for typed input too', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page);
  await press(app, 'Eingänge zusammenführen');
  await app.locator('details.master-link-form > summary').click();
  const form = app.locator('div.master-link-form');
  await form.locator('#master-opens').selectOption('personalfragebogen');
  await form.locator('#master-firma').fill('Beispiel Gastro GmbH');
  await expect.poll(() => asksBeforeClosing(page)).toBe(true);
  const asked = refuseQuestions(page);
  await app.getByRole('button', { name: 'Zur Startseite' }).click();
  expect(asked).toEqual([
    'Ihre Eingaben zum Stammdaten-Link gehen verloren; der Link ist so noch nicht kopiert. Zur Startseite?',
  ]);
  await expect(form.locator('#master-firma')).toHaveValue('Beispiel Gastro GmbH');
  await expectQuiet(page, found);
});

test('the warning about an answer goes when the answer is deleted and skipped', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsname');
  const fields = formFields('sofortmeldung', true);
  await answerUntil(
    app,
    fields,
    { familienname: 'Musterfrau', geburtsdatum: '17.05.1990' },
    'versicherungsnummer',
  );
  const NUMBER = await heading(app);
  await box(app).fill('65170839J003');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).not.toBe(NUMBER);
  const warning = app.locator('.banner-warning', {
    hasText: 'Die Versicherungsnummer passt nicht ganz',
  });
  await expect(warning).toBeVisible();
  await press(app, 'Zurück');
  await expect.poll(() => heading(app)).toBe(NUMBER);
  await box(app).fill('');
  await press(app, 'Vorerst überspringen');
  await expect.poll(() => heading(app)).not.toBe(NUMBER);
  await expect(warning).toHaveCount(0);
  await expectQuiet(page, found);
});

const savedMessage = (app: Locator) =>
  app.locator('.banner-success').filter({ hasText: 'Zwischenstand gespeichert' });

test('„Zwischenstand gespeichert“ goes once a table differs from the file', async ({
  page,
}, testInfo) => {
  const { found, app } = await openTestApp(page, 'monatsmeldung-november-unterschrieben');
  await press(app, 'Neue Fassung beginnen');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await download(page, app, 'Zwischenstand speichern', testInfo.outputPath('stand.json'));
  await changeValues(app);
  // Only looking keeps it.
  await expect(savedMessage(app)).toBeVisible();
  await addValue(app);
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(savedMessage(app)).toHaveCount(0);
  await expectQuiet(page, found);
});

test('„Zwischenstand gespeichert“ goes once a notice is confirmed after it', async ({
  page,
}, testInfo) => {
  const { found, app } = await openApp(page);
  await press(app, SOFORT);
  await app.getByRole('button', { name: 'Ich bin: Beschäftigte Person' }).click();
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await download(page, app, 'Zwischenstand speichern', testInfo.outputPath('stand.json'));
  await app.getByRole('button', { name: 'ansehen und bestätigen' }).first().click();
  await expect(savedMessage(app)).toBeVisible();
  await app.locator('.card input[type=checkbox]').check();
  await expect(savedMessage(app)).toHaveCount(0);
  await expectQuiet(page, found);
});

/** A page that has just come drops a second click anyway; these pages have been there a while. */
const LONG_ENOUGH = 600;

test('a double click on „entfernen“ takes one row and leaves the next one as it is', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'monatsmeldung-november-unterschrieben');
  await press(app, 'Neue Fassung beginnen');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await app
    .locator('.summary-row')
    .filter({ hasText: 'Musterfrau' })
    .first()
    .getByRole('button', { name: 'ändern' })
    .click();
  // The pay of the next person stands where the button was.
  const pay = app
    .locator('.table-row')
    .filter({ hasText: 'Beispiel, Max' })
    .locator('[role=radio][aria-checked=true]');
  const before = await pay.allInnerTexts();
  await page.waitForTimeout(LONG_ENOUGH);
  await app.getByRole('button', { name: / 1 entfernen$/ }).dblclick({ delay: 80 });
  await expect(app.locator('.table-row')).toHaveCount(1);
  expect(await pay.allInnerTexts()).toEqual(before);
  await expectQuiet(page, found);
});

// Audit 2026-12-25: the first press chose the entry and closed the list, the second click hit the
// button below it.
test('a double click on an entry of the search list never removes the row below the list', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page);
  await press(app, 'Monatsmeldung');
  await press(app, 'Ich bin: Arbeitgeber');
  const wageTypes = Array.from({ length: 9 }, (_, i) => `${3000 + i * 100} Lohnart ${i + 1}`);
  await answerUntil(
    app,
    formFields('lohnmeldung', true),
    { lohnarten: wageTypes.join('\n') },
    'monatWerte',
  );
  await app.getByRole('button', { name: /hinzufügen$/ }).click();
  const row = app.locator('.table-row').first();
  await row.locator('input').first().fill('Musterfrau, Erika');
  await row.getByRole('button', { name: / 1 entfernen$/ }).scrollIntoViewIfNeeded();
  await row.getByRole('combobox').nth(1).click();
  const remove = await row.getByRole('button', { name: / 1 entfernen$/ }).boundingBox();
  if (!remove) throw new Error('no button to remove the row');
  const x = remove.x + remove.width / 2;
  const y = remove.y + remove.height / 2;
  const entry = await page.evaluate(
    ([left, top]) => document.elementFromPoint(left, top)?.closest('li')?.textContent ?? '',
    [x, y] as const,
  );
  expect(wageTypes).toContain(entry);
  await page.waitForTimeout(LONG_ENOUGH);
  await page.mouse.dblclick(x, y, { delay: 80 });
  await expect(row.getByRole('combobox').nth(1)).toHaveValue(entry);
  await expect(row.locator('input').first()).toHaveValue('Musterfrau, Erika');
  await expect(app.locator('.table-row')).toHaveCount(1);
  await expectQuiet(page, found);
});

test('a double click on „entfernen“ leaves the other files in the inbox', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'kanzlei-zwei-fassungen');
  const files = app.locator('.inbox li');
  await expect(files).toHaveCount(2);
  await page.waitForTimeout(LONG_ENOUGH);
  await files.first().getByRole('button', { name: 'entfernen' }).dblclick({ delay: 80 });
  await expect(files).toHaveCount(1);
  await page.waitForTimeout(LONG_ENOUGH);
  await expect(files).toHaveCount(1);
  // A click of its own counts at once.
  await files.first().getByRole('button', { name: 'entfernen' }).click();
  await expect(files).toHaveCount(0);
  await expectQuiet(page, found);
});

test('a double click on „leer lassen“ leaves one skipped question empty', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsname');
  for (let i = 0; i < 40; i++) {
    const at = await heading(app);
    if (at === 'Zusammenfassung') break;
    const skip = app.getByRole('button', { name: 'Vorerst überspringen' });
    await (
      (await skip.isVisible()) ? skip : app.getByRole('button', { name: 'Weiter', exact: true })
    ).click();
    await expect.poll(() => heading(app)).not.toBe(at);
  }
  const skipped = app.getByRole('group', { name: 'Übersprungene Fragen' }).locator('li > span');
  const before = await skipped.allInnerTexts();
  expect(before.length).toBeGreaterThan(1);
  await page.waitForTimeout(LONG_ENOUGH);
  await app.getByRole('button', { name: 'leer lassen' }).first().dblclick({ delay: 80 });
  await page.waitForTimeout(LONG_ENOUGH);
  expect(await skipped.allInnerTexts()).toEqual(before.slice(1));
  await expectQuiet(page, found);
});

test('a double click on „PDF erstellen“ never answers „Mit Kennwort schützen?“ unseen', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
  let downloads = 0;
  let met = 0;
  page.on('download', () => (downloads += 1));
  const create = app.getByRole('button', { name: 'PDF erstellen' });
  const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
  // Where each button of the dialog stands.
  await create.click();
  const places = await dialog
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()));
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  expect(places).toHaveLength(3);
  for (const place of places as DOMRect[]) {
    // Scrolled until the button lies at the height of that answer, in any part they share.
    await create.evaluate((button, height) => {
      const top = () => button.getBoundingClientRect().top - height;
      for (let at = button.parentElement; at; at = at.parentElement) at.scrollTop += top();
    }, place.top);
    const area = await create.boundingBox();
    if (!area) throw new Error('no button');
    const left = Math.max(area.x, place.left);
    const right = Math.min(area.x + area.width, place.right);
    if (right - left < 10 || Math.abs(area.y - place.top) > 5) continue;
    await page.mouse.dblclick((left + right) / 2, area.y + area.height / 2, { delay: 80 });
    await page.waitForTimeout(LONG_ENOUGH);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Ohne Kennwort' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog).toHaveCount(0);
    met += 1;
  }
  expect(met).toBeGreaterThan(0);
  expect(downloads).toBe(0);
  await expectQuiet(page, found);
});

// Audit 2026-12-25: „ändern“ after the PDF said „Mit Kennwort geschützt (PDF und Link)“ next to „Die
// PDF ist erstellt. Geben Sie sie weiter“, though that file had no password or an earlier one.
test('a password chosen after the PDF asks for a new PDF', async ({ page }) => {
  // At an https address: only there the overview offers the link without the local configuration.
  const { app, quiet } = await openHosted(
    page,
    TEST_APP,
    '/?startpunkt=sofortmeldung-zum-unterschreiben',
  );
  await press(app, 'Weiter zum Abschluss');
  await app.locator('label.confirm input').check();
  await app.getByText('Namen tippen').click();
  await app.locator('label.typed-name input').fill('Erika Musterfrau');
  await press(app, 'Unterschreiben und abschließen');

  const pdfButton = app.locator('.nav').getByRole('button', { name: 'PDF erstellen' });
  const made = app.getByText('Die PDF ist erstellt.');
  const message = app.locator('.banner-success').filter({ hasText: 'PDF „' });
  const lacks = app.getByText('Die schon erstellte PDF hat dieses Kennwort nicht.');
  const written = page.waitForEvent('download');
  await pdfButton.click();
  await protect(page, 'Ohne Kennwort');
  await written;
  await expect(made).toBeVisible();
  await expect(message).toBeVisible();

  const change = app.locator('.protection-status').getByRole('button', { name: 'ändern' });
  await change.click();
  await protect(page, 'Mit Kennwort schützen');
  await expect(lacks).toBeVisible();
  await expect(made).toHaveCount(0);
  await expect(message).toHaveCount(0);
  await expect(app.locator('.nav button.primary')).toHaveText('PDF erstellen');

  const again = page.waitForEvent('download');
  await pdfButton.click();
  await again;
  await expect(made).toBeVisible();
  await expect(message).toContainText('mit Kennwort geschützt');
  await expect(lacks).toHaveCount(0);

  // The overview: another password for the same PDF, then none.
  await toOverview(app);
  await expect(message).toBeVisible();
  await requestLink(app, 'Mit Kennwort schützen');
  await expect(lacks).toBeVisible();
  await expect(message).toHaveCount(0);
  await change.click();
  await protect(page, 'Ohne Kennwort');
  await expect(
    app.getByText('Die schon erstellte PDF öffnet sich weiter nur mit ihrem bisherigen Kennwort.'),
  ).toBeVisible();
  await quiet();
});

// Audit 2026-12-25: the first entry was marked in an empty box too, so Enter answered with „a“.
test('search list: Enter passes an empty box, the arrow keys begin at the first entry', async ({
  page,
}) => {
  const { found, app } = await openApp(page);
  await personAtFamilyName(app);
  await answerUntil(
    app,
    formFields('sofortmeldung', false),
    { namensbestandteile: 'Ja' },
    'vorsatzwort',
  );
  const question = 'Wie lautet das Vorsatzwort Ihres Namens?';
  await expect.poll(() => heading(app)).toBe(question);
  const list = app.getByRole('combobox');
  const marked = app.locator('.search-list li.active');
  const first = app.locator('.search-list li').first();
  await list.focus();
  await expect(first).toBeVisible();
  await expect(marked).toHaveCount(0);
  await list.press('Enter');
  await expect.poll(() => heading(app)).toBe('Wie lautet der Namenszusatz?');
  await press(app, 'Zurück');
  await expect.poll(() => heading(app)).toBe(question);
  await expect(list).toHaveValue('');

  await list.focus();
  await list.press('ArrowDown');
  await expect(marked).toHaveText((await first.textContent()) ?? '');
  await list.pressSequentially('von');
  await expect(marked).toHaveText('von');
  await list.press('Escape');
  await expect(first).toHaveCount(0);
  await list.press('ArrowDown');
  await expect(marked).toHaveText('von');
  await list.press('Enter');
  await expect(list).toHaveValue('von');
  await expectQuiet(page, found);
});

// Audit 2026-12-25: the offer goes and the overview below moves up under the second click, which
// began a part nobody had chosen.
test('a double click on „Fortsetzen“ above the overview begins no part', async ({ page }) => {
  const { app, quiet } = await openHosted(page, APP);
  const offer = app.getByRole('heading', { name: 'Angefangener Fragebogen gefunden' });
  await personAtFamilyName(app);
  // Where in the button the second click meets what moved up depends on the fonts.
  for (const [x, y] of [
    [0.2, 0.85],
    [0.5, 0.8],
    [0.8, 0.85],
  ] as const) {
    await page.goto('about:blank');
    await page.goto('https://fragebogen.test/#stammdaten=1&formular=sofortmeldung');
    await expect(offer).toBeVisible();
    const area = await app.getByRole('button', { name: 'Fortsetzen' }).boundingBox();
    if (!area) throw new Error('no button');
    await page.mouse.dblclick(area.x + area.width * x, area.y + area.height * y, { delay: 30 });
    await expect(offer).toHaveCount(0);
    await page.waitForTimeout(LONG_ENOUGH);
    expect(await heading(app)).toBe('Wer füllt jetzt aus?');
  }
  await quiet();
});

// Audit 2026-12-25: the message above the cards moved „Angaben aus einer anderen Datei übernehmen …“
// under the second tap, which opened the file dialog; where nothing moved it saved once more.
test.describe('on a phone, a double tap on „Zwischenstand speichern“', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  for (const start of [
    'sofortmeldung-arbeitgeber-zusammenfassung',
    'sofortmeldung-arbeitgeber-abgeschlossen',
  ]) {
    test(`saves once and opens no file dialog: ${start}`, async ({ page }) => {
      const { found, app } = await openTestApp(page, start);
      let downloads = 0;
      let choosers = 0;
      page.on('download', () => (downloads += 1));
      page.on('filechooser', () => (choosers += 1));
      const save = app.getByRole('button', { name: 'Zwischenstand speichern' });
      for (const [round, y] of [0.2, 0.5, 0.85].entries()) {
        await save.scrollIntoViewIfNeeded();
        await page.waitForTimeout(LONG_ENOUGH);
        const area = await save.boundingBox();
        if (!area) throw new Error('no button');
        const at = [area.x + area.width / 2, area.y + area.height * y] as const;
        await page.touchscreen.tap(...at);
        await page.touchscreen.tap(...at);
        await expect(app.locator('.banner-success')).toContainText('Zwischenstand gespeichert');
        await page.waitForTimeout(LONG_ENOUGH);
        expect({ downloads, choosers }).toEqual({ downloads: round + 1, choosers: 0 });
      }
      await expectQuiet(page, found);
    });
  }
});

/** Fills the numbers of the hand-over and asks for the import file; the safety question it opens. */
async function askForImportFile(app: Locator): Promise<Locator> {
  const exp = app.locator('.export');
  await exp.locator('.export-numbers input').first().fill('10001');
  await exp.locator('.export-numbers input').last().fill('43');
  await exp.getByRole('radio', { name: 'neu anlegen' }).check();
  await exp.getByRole('button', { name: 'Importdatei herunterladen' }).click();
  const question = exp.getByRole('alertdialog', { name: 'Sicherheitsfrage' });
  await expect(question).toBeVisible();
  return question;
}

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  // Audit 2026-12-25: „Diplom/Magister/Master/Staatsexamen“ made every answer wider than the screen.
  test('no answer is wider than its card', async ({ page }) => {
    const { found, app } = await openTestApp(page, 'personalfragebogen-person-ab-geburtsdatum');
    await app.getByRole('button', { name: SUMMARY_LINK }).click();
    await app
      .locator('.summary-row')
      .filter({ hasText: 'beruflicher Abschluss' })
      .getByRole('button', { name: 'ändern' })
      .click();
    const longest = app.getByRole('radio', { name: 'Diplom/Magister/Master/Staatsexamen' });
    await expect(longest).toBeVisible();
    const card = await app.locator('.card').first().boundingBox();
    const answer = await longest.boundingBox();
    if (!card || !answer) throw new Error('no answer');
    expect(answer.x + answer.width).toBeLessThanOrEqual(card.x + card.width);
    await expectQuiet(page, found);
  });

  // Audit 2026-12-25: help texts, the confirmation before signing and the name of a table row ran out
  // of the card.
  const sticksOut = (app: Locator) =>
    app.locator('.card').evaluateAll((cards) =>
      cards.flatMap((card) => {
        const right = card.getBoundingClientRect().right;
        // The texts themselves: a word may run out of a box that fits.
        const words = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
        const past: string[] = [];
        for (let node = words.nextNode(); node; node = words.nextNode()) {
          const box = (node.parentElement?.closest('.confirm') ?? card).getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(node);
          if (range.getBoundingClientRect().right > Math.min(box.right, right))
            past.push(node.textContent ?? '');
        }
        for (const input of card.querySelectorAll('input:not([type=file]), fieldset'))
          if (input.getBoundingClientRect().right > right) past.push(input.outerHTML);
        return past;
      }),
    );

  test('a long word in a help text stays in the card', async ({ page }) => {
    const { found, app } = await openTestApp(page, 'personalfragebogen-person-ab-geburtsdatum');
    const answers = { geburtsdatum: '17.05.1990', krankenversicherung: 'privat' };
    const fields = formFields('personalfragebogen', true);
    await answerUntil(app, fields, answers, 'pkvLetzteKrankenkasse');
    await expect(app.locator('.help')).toContainText('Arbeitslosenversicherungsbeiträge');
    expect(await sticksOut(app)).toEqual([]);
    await expectQuiet(page, found);
  });

  // Audit 2026-12-25: „Zurück zur Zusammenfassung“ ran out of the card and off the left screen edge.
  test('the buttons at the bottom stay in the card', async ({ page }) => {
    const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
    const back = app.locator('.nav').getByRole('button', { name: 'Zurück zur Zusammenfassung' });
    const fit = async () => {
      await expect(back).toBeVisible();
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 640 });
        const past = await app.locator('.card > .nav').evaluate((row) => {
          const { left, right } = row.getBoundingClientRect();
          return [...row.children]
            .filter((button) => {
              const box = button.getBoundingClientRect();
              const within = box.left >= left - 1 && box.right <= right + 1;
              return !within || button.scrollWidth > button.clientWidth;
            })
            .map((button) => button.textContent);
        });
        expect({ width, past }).toEqual({ width, past: [] });
      }
    };
    await expect.poll(() => heading(app)).toBe('Zusammenfassung');
    await press(app, 'Weiter zum Abschluss');
    await fit();
    await back.click();
    await app.getByRole('button', { name: 'ändern' }).first().click();
    await fit();
    await expectQuiet(page, found);
  });

  test('a long word in the confirmation before signing stays in its box', async ({ page }) => {
    const { found, app } = await openApp(page);
    await press(app, 'Zustimmung zur elektronischen Übermittlung');
    // The spouse is asked once the client's part names a joint assessment.
    await press(app, 'Ich bin: Kanzlei');
    const fields = formFields('steuerfreigabe', false);
    const answers = {
      mandantName: 'Erika Musterfrau',
      vorlageDatum: '28.10.2026',
      veranlagung: 'zusammen',
      ehegatteNameKanzlei: 'Max Beispiel',
      ehegatteName: 'Max Beispiel',
    };
    await answerUntil(app, fields, answers, 'erklaerungen');
    await app.locator('label.choice', { hasText: /^Einkommensteuererklärung$/ }).click();
    await press(app, 'Weiter');
    await answerUntil(app, fields, answers);
    await press(app, 'Weiter zum Abschluss');
    await app.locator('.confirm input').check();
    await press(app, 'Abschließen');
    await toOverview(app);
    await press(app, 'Ich bin: Mandant');
    await answerUntil(app, fields, answers);
    await press(app, 'Weiter zum Abschluss');
    await app.locator('.confirm input').check();
    await press(app, 'Namen tippen');
    await app.locator('.typed-name input').fill('Erika Musterfrau');
    await press(app, 'Unterschreiben und abschließen');
    await toOverview(app);
    await press(app, 'Ich bin: Ehegatte');
    await answerUntil(app, fields, answers);
    await press(app, 'Weiter zum Abschluss');
    await expect(app.locator('.confirm')).toContainText('Einkommensteuererklärung');
    for (const width of [320, 344, 360]) {
      await page.setViewportSize({ width, height: 640 });
      expect({ width, past: await sticksOut(app) }).toEqual({ width, past: [] });
    }
    await expectQuiet(page, found);
  });

  test('a long name of a table row leaves the row in its card', async ({ page }) => {
    const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
    await press(app, 'Fragebogen schließen');
    await press(app, 'Monatsmeldung');
    await press(app, 'Ich bin: Arbeitgeber');
    await answerUntil(app, formFields('lohnmeldung', true), {}, 'mitarbeitende');
    await app.getByRole('button', { name: /hinzufügen$/ }).click();
    const row = app.locator('.table-row').first();
    const name = 'Beispielhausenbergerstettenfeldermann';
    await row.locator('input').first().fill(name);
    await expect(row.locator('legend')).toContainText(name);
    expect(await sticksOut(app)).toEqual([]);
    await expectQuiet(page, found);
  });

  // Audit 2026-12-25: the app's own file names are one long word.
  test('„Formular ansehen“: a file name among the Eingangsvermerke stays in the card', async ({
    page,
  }, testInfo) => {
    const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
    const name = 'Sofortmeldung_3f2b8c1e_vollstaendig_zur_Ablage.json';
    const first = await download(page, app, 'Zwischenstand speichern', testInfo.outputPath(name));
    await press(app, 'Fragebogen schließen');
    await press(app, 'Eingänge zusammenführen');
    const files = app.locator('input[type=file]').first();
    await files.setInputFiles(first.path);
    const merged = testInfo.outputPath('kanzlei.json');
    await download(page, app, 'Daten speichern (JSON)', merged);
    await files.setInputFiles(merged);
    await expect(app.locator('.inbox li')).toHaveCount(2);
    await press(app, 'Formular ansehen');
    await expect(app.locator('.form-view li').filter({ hasText: name })).toBeVisible();
    expect(await sticksOut(app)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await expectQuiet(page, found);
  });

  // Audit 2026-12-25: the box showed 7 of the 14 characters, and the password is read out.
  test('the proposed password is shown in full', async ({ page }) => {
    const { app, quiet } = await openHosted(page, APP);
    await press(app, SOFORT);
    await app.getByRole('button', { name: 'Link erstellen', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Mit Kennwort schützen' }).click();
    const shownInFull = async (password: Locator) => {
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 640 });
        const { text, room, card } = await password.evaluate((input: HTMLInputElement) => ({
          text: input.scrollWidth,
          room: input.clientWidth,
          card: input.closest('.card, dialog')?.scrollWidth ?? 0,
        }));
        expect({ width, full: text <= room, fits: card <= width }).toEqual({
          width,
          full: true,
          fits: true,
        });
      }
    };
    await shownInFull(dialog.getByLabel('Kennwort', { exact: true }));
    await dialog.getByRole('button', { name: 'Mit diesem Kennwort weiter' }).click();
    await expect(dialog).toHaveCount(0);
    await shownInFull(app.getByLabel('Kennwort', { exact: true }));
    await quiet();
  });

  // Audit 2026-12-25: the table ran out of its card and the app moved sideways.
  test('hand-over: the Erfassungsblatt fits', async ({ page }) => {
    test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
    const { found, app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
    await press(app, 'Erfassungsblatt ansehen');
    const sheet = app.locator('table.sheet');
    await expect(sheet).toBeVisible();
    for (const width of [320, 360, 390, 480]) {
      await page.setViewportSize({ width, height: 640 });
      const past = await sheet.evaluate((table) => {
        const room = table.parentElement?.getBoundingClientRect().right ?? 0;
        return Math.max(0, Math.round(table.getBoundingClientRect().right - room));
      });
      const sideways = await app.evaluate((frame) => frame.scrollWidth - frame.clientWidth);
      expect({ width, past, sideways }).toEqual({ width, past: 0, sideways: 0 });
    }
    await expectQuiet(page, found);
  });

  // Audit 2026-12-25: its buttons ran out of the box and off the screen.
  test('hand-over: the safety question fits', async ({ page }) => {
    test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
    const { found, app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
    const question = await askForImportFile(app);
    for (const width of [320, 360, 390, 700]) {
      await page.setViewportSize({ width, height: 640 });
      const sticksOut = await question.evaluate((box) => {
        const right = box.getBoundingClientRect().right;
        return [...box.querySelectorAll('*')]
          .filter((part) => part.getBoundingClientRect().right > right)
          .map((part) => part.textContent);
      });
      expect({ width, sticksOut }).toEqual({ width, sticksOut: [] });
    }
    await expectQuiet(page, found);
  });
});

// Audit 2026-12-25: the note „vorbelegt …“ / „festgelegt …“ took the line, the answer beside it stood
// one letter wide and ran down the page; just above the phone width it had no room at all.
for (const [start, note] of [
  ['sofortmeldung-person-ab-geburtsdatum', 'vorbelegt von: Arbeitgeber'],
  ['sepa-kanzlei-konto-vorbelegt', 'festgelegt von: Kanzlei'],
] as const) {
  test(`the summary leaves an answer its room beside its note: ${start}`, async ({ page }) => {
    const { found, app } = await openTestApp(page, start);
    const link = app.getByRole('button', { name: SUMMARY_LINK });
    // The SEPA-Mandat asks who fills in first.
    const holder = app.getByRole('button', { name: 'Ich bin: Kontoinhaberin oder Kontoinhaber' });
    await expect(link.or(holder)).toBeVisible();
    if (await holder.isVisible()) await holder.click();
    await link.click();
    await expect(app.locator('.summary-row').filter({ hasText: note }).first()).toBeVisible();
    for (const width of [320, 360, 390, 481, 550, 700]) {
      await page.setViewportSize({ width, height: 700 });
      const { shares, overflow } = await app
        .locator('.summary-section')
        .evaluateAll((sections) => ({
          // How much of its row each answer has.
          shares: sections.flatMap((section) =>
            [...section.querySelectorAll('.summary-row')].map(
              (row) => (row.querySelector('dd')?.clientWidth ?? 0) / row.clientWidth,
            ),
          ),
          overflow: sections.some((section) => section.scrollWidth > section.clientWidth),
        }));
      expect(shares.length).toBeGreaterThan(3);
      const enough = Math.min(...shares) >= 0.3;
      expect({ width, enough, overflow }).toEqual({ width, enough: true, overflow: false });
    }
    await expectQuiet(page, found);
  });
}

// Audit 2026-12-25: hidden by an emptied number, the question came back with the first digit typed.
test('hand-over: the safety question goes with a changed entry and does not come back', async ({
  page,
}) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  const { found, app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
  const exp = app.locator('.export');
  const client = exp.locator('.export-numbers input').first();
  const question = exp.getByRole('alertdialog', { name: 'Sicherheitsfrage' });
  const file = exp.getByRole('button', { name: 'Importdatei herunterladen' });
  await client.fill('2');
  await exp.locator('.export-numbers input').last().fill('43');
  await exp.getByRole('radio', { name: 'neu anlegen' }).check();
  await file.click();
  await expect(question).toBeVisible();
  await client.fill('');
  await expect(question).toHaveCount(0);
  // Also with the very number it was asked for.
  await client.fill('2');
  await expect(file).toBeEnabled();
  await expect(question).toHaveCount(0);
  await expect(client).toBeFocused();
  await file.click();
  await expect(question.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  await expectQuiet(page, found);
});

// Audit 2026-12-25: on a tablet the sheet is only in its message until it is shared or stored.
test('hand-over: the import file leaves the sheet not handed out yet', async ({ page }) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  await page.addInitScript(() => {
    const media = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query === '(pointer: coarse)'
        ? ({ ...media(query), matches: true, media: query } as MediaQueryList)
        : media(query);
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: () => Promise.resolve(),
    });
  });
  const { found, app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
  const exp = app.locator('.export');
  await exp.locator('.export-numbers input').first().fill('10001');
  await exp.locator('.export-numbers input').last().fill('43');
  await exp.getByRole('radio', { name: 'neu anlegen' }).check();
  await exp.getByRole('button', { name: 'Erfassungsblatt als PDF' }).click();
  const message = exp.locator('.banner').filter({ hasText: 'Erfassungsblatt „' });
  await expect(message.getByRole('button', { name: 'Speichern' })).toBeVisible();
  await exp.getByRole('button', { name: 'Importdatei herunterladen' }).click();
  await Promise.all([
    page.waitForEvent('download'),
    exp.getByRole('button', { name: 'Ja, geprüft – Datei herunterladen' }).click(),
  ]);
  await expect(exp.getByRole('alertdialog')).toHaveCount(0);
  await expect(message.getByRole('button', { name: 'Speichern' })).toBeVisible();
  await expectQuiet(page, found);
});

// Audit 2026-12-25: at the end of the page the closed question let „Erfassungsblatt als PDF“ slip under
// the pointer, so the second click wrote a file nobody asked for.
test('hand-over: a double click on the safety question writes the import file only', async ({
  page,
}) => {
  test.skip(!existsSync(MAPPING), 'needs the local mapping config/export.local.json');
  const { found, app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
  const files: string[] = [];
  page.on('download', (file) => files.push(file.suggestedFilename()));
  const question = await askForImportFile(app);
  // The question itself, just opened, drops the second click of a double click.
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    for (const box of document.querySelectorAll('*')) box.scrollTop = box.scrollHeight;
  });
  await question
    .getByRole('button', { name: 'Ja, geprüft – Datei herunterladen' })
    .dblclick({ delay: 40 });
  await expect(question).toHaveCount(0);
  await expect.poll(() => files).toHaveLength(1);
  // The sheet takes a moment to write.
  await page.waitForTimeout(3000);
  expect(files).toEqual([expect.stringMatching(/\.txt$/)]);
  await expect(app.locator('.export .banner').filter({ hasText: 'Erfassungsblatt „' })).toHaveCount(
    0,
  );
  await expectQuiet(page, found);
});

// Audit 2026-12-25: the question hid a ticked document whose condition no longer held; the summary
// showed it, it was sealed, and nothing could take it out.
test('a chosen answer whose condition no longer holds can be taken out', async ({ page }) => {
  const { found, app } = await openApp(page);
  await app
    .locator('.form-list button')
    .filter({ hasText: 'Angaben für die Lohnabrechnung' })
    .click();
  await app.getByRole('button', { name: /^Ich bin: Arbeitgeber/ }).click();
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  const change = async (label: string) => {
    await app
      .locator('.summary-row')
      .filter({ has: page.getByText(label, { exact: true }) })
      .getByRole('button', { name: 'ändern' })
      .click();
  };
  const contract = app.getByRole('checkbox', {
    name: 'Vertrag über vermögenswirksame Leistungen',
  });
  const papers = 'Arbeitspapiere, die vorliegen';
  await change('Vermögenswirksame Leistungen');
  await app.getByRole('radio', { name: 'Ja' }).click();
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await change(papers);
  await contract.check();
  await app.getByRole('button', { name: 'Zurück zur Zusammenfassung' }).click();
  await change('Vermögenswirksame Leistungen');
  await app.getByRole('radio', { name: 'Nein' }).click();

  await change(papers);
  await expect(contract).toBeChecked();
  await contract.uncheck();
  // Stays in its place until the question is left, so nothing slips under the pointer.
  await expect(contract).toBeFocused();
  await app.getByRole('button', { name: 'Zurück zur Zusammenfassung' }).click();
  await expect(app.locator('.summary-row').filter({ hasText: papers })).not.toContainText(
    'Vertrag über',
  );
  await change(papers);
  await expect(app.getByRole('checkbox').first()).toBeVisible();
  await expect(contract).toHaveCount(0);
  await expectQuiet(page, found);
});

// Audit 2026-12-25: only „leer lassen“ ended the mark; the quick answer led back to the same list.
test('a quick answer that stores nothing ends „Übersprungen“', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsname');
  const number = 'Versicherungsnummer';
  await app.getByRole('button', { name: SUMMARY_LINK }).click();
  await app
    .locator('.summary-row')
    .filter({ hasText: number })
    .getByRole('button', { name: 'ändern' })
    .click();
  await press(app, 'Vorerst überspringen');
  if ((await heading(app)) !== 'Zusammenfassung') {
    await app.getByRole('button', { name: SUMMARY_LINK }).click();
  }
  const skipped = app.getByRole('group', { name: 'Übersprungene Fragen' });
  await expect(skipped).toContainText(number);
  await skipped.getByRole('button', { name: 'beantworten' }).click();
  await press(app, 'Kenne ich nicht');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(skipped).toHaveCount(0);
  await expectQuiet(page, found);
});

test.describe('in a narrow window', () => {
  // Audit 2026-12-25: the browser took a control behind the sticky buttons for visible (WCAG 2.4.11).
  for (const viewport of [
    { width: 390, height: 664 },
    { width: 600, height: 400 },
  ]) {
    test(`the focused control stands above the row of buttons: ${viewport.width}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const { found, app } = await openApp(page);
      await press(app, 'Zustimmung zur elektronischen Übermittlung');
      await press(app, 'Ich bin: Kanzlei');
      const boxes = app.locator('.question input[type=checkbox]');
      while ((await boxes.count()) === 0) {
        const before = await heading(app);
        const notice = app.locator('.confirm input');
        if (await notice.count()) await notice.check();
        else {
          const date = (await box(app).getAttribute('inputmode')) === 'decimal';
          await box(app).fill(date ? '01.12.2026' : 'Muster GmbH');
        }
        await press(app, 'Weiter');
        await expect.poll(() => heading(app)).not.toBe(before);
      }
      const covered: string[] = [];
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 0; i < (await boxes.count()) + 1; i++) {
          await page.keyboard.press(key);
          covered.push(
            ...(await page.evaluate(() => {
              const row = document.querySelector('.interview .nav');
              const active = document.activeElement;
              if (!row || !active?.closest('.interview .card') || row.contains(active)) return [];
              const { bottom } = active.getBoundingClientRect();
              return bottom > row.getBoundingClientRect().top
                ? [active.closest('label')?.textContent ?? active.tagName]
                : [];
            })),
          );
        }
      }
      expect(covered).toEqual([]);
      // A click on a control just above the row still hits it, though the page may scroll.
      for (let i = 0; i < (await boxes.count()); i++) {
        await boxes.nth(i).evaluate((element) => {
          const row = document.querySelector('.interview .nav')?.getBoundingClientRect().top ?? 0;
          window.scrollBy(0, element.getBoundingClientRect().bottom - row + 4);
        });
        const at = await boxes.nth(i).boundingBox();
        if (!at) throw new Error('no box');
        const was = await boxes.nth(i).isChecked();
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2, { delay: 60 });
        expect(await boxes.nth(i).isChecked()).toBe(!was);
      }
      await expectQuiet(page, found);
    });
  }
});
