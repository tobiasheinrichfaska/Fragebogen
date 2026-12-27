// Former manual tests of manual_tests/09_monatsmeldung.md (draft form "lohnmeldung"), played in
// the test build (Tobias 2026-11-08: only what a virtual browser cannot check stays a manual test).
import { expect, test, type Locator } from '@playwright/test';
import {
  answerUntil,
  download,
  expectQuiet,
  formFields,
  heading,
  openHosted,
  openTestApp,
  press,
  TEST_APP,
} from '../app';
import { openTables } from '../tables';

const FORM = 'Monatsmeldung: Lohn- und Gehaltsdaten';
const FIELDS = formFields('lohnmeldung', true);

const row = (app: Locator, n: number) => app.locator('fieldset.table-row').nth(n);
const cell = (scope: Locator, label: string) =>
  scope
    .locator('.table-cell')
    .filter({ has: scope.page().locator('.cell-label', { hasText: label }) });

async function next(app: Locator): Promise<void> {
  const current = await heading(app);
  // Exact: "Weitere Zeile: …" adds a row.
  await app.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect.poll(() => heading(app)).not.toBe(current);
}

/** The background of a day button as [r, g, b]. */
async function colour(day: Locator): Promise<number[]> {
  const rgb = await day.evaluate((element) => getComputedStyle(element).backgroundColor);
  return (rgb.match(/\d+/g) ?? []).slice(0, 3).map(Number);
}

test('first draft: a calendar per person, hours only with an hourly wage, suggested wage types', async ({
  page,
}) => {
  const { found, app } = await openTables(page, {
    open: ['mitarbeitende', 'monatWerte', 'fragVormonat'],
  });
  await press(app, 'Weitermachen');
  await expect.poll(() => heading(app)).toBe('Wer war im Abrechnungsmonat beschäftigt?');

  await press(app, 'Mitarbeiter/in hinzufügen');
  const erika = row(app, 0);
  await cell(erika, 'Familienname, Vorname').locator('input').fill('Musterfrau, Erika');
  await cell(erika, 'Art der Vergütung').getByRole('radio', { name: 'Stundenlohn' }).click();
  await cell(erika, 'Stundenlohn bzw. Monatsentgelt').locator('input').fill('14,50');
  await expect(erika.locator('legend')).toHaveText('Mitarbeiter/in 1: Musterfrau, Erika');
  // Last month's pay is shown, never typed: it fills from last month's report only.
  await expect(erika.locator('p.table-cell')).toHaveText('Im Vormonat: –');
  await expect(cell(erika, 'Im Vormonat')).toHaveCount(0);

  await press(app, 'Weitere Zeile: Mitarbeiter/in 2');
  const max = row(app, 1);
  await cell(max, 'Familienname, Vorname').locator('input').fill('Beispiel, Max');
  await cell(max, 'Art der Vergütung').getByRole('radio', { name: 'festes Monatsentgelt' }).click();
  await cell(max, 'Stundenlohn bzw. Monatsentgelt').locator('input').fill('2.400');
  await expect(max.locator('legend')).toHaveText('Mitarbeiter/in 2: Beispiel, Max');

  await next(app);
  expect(await heading(app)).toBe('Urlaub und Krankheit in diesem Monat');
  for (const n of [0, 1]) {
    const calendar = row(app, n).locator('.calendar table');
    await expect(calendar.locator('caption')).toHaveText('November 2026');
    await expect(calendar.locator('thead th')).toHaveText([
      'Mo',
      'Di',
      'Mi',
      'Do',
      'Fr',
      'Sa',
      'So',
    ]);
    // 1 November 2026 is a Sunday, the 30th a Monday: six weeks.
    await expect(calendar.locator('tbody tr')).toHaveCount(6);
    await expect(calendar.locator('tbody tr').first().locator('button')).toHaveText(['1']);
  }
  const hours = ['Ausgefallene Stunden Urlaub', 'Ausgefallene Stunden Krankheit'];
  for (const label of hours) {
    await expect(cell(row(app, 0), label)).toHaveCount(1);
    await expect(cell(row(app, 1), label)).toHaveCount(0);
  }

  const day = (scope: Locator, date: string) =>
    scope.getByRole('button', { name: new RegExp(`^${date.replace(/\./g, '\\.')}: `) });
  const tap = async (scope: Locator, date: string, times: number) => {
    for (let i = 0; i < times; i++) await day(scope, date).click();
  };
  await tap(row(app, 0), '03.11.2026', 1);
  await tap(row(app, 0), '04.11.2026', 2);
  await tap(row(app, 0), '17.11.2026', 3);
  const marks = [
    ['03.11.2026', 'Urlaub', 'U'],
    ['04.11.2026', 'halber Urlaubstag', 'H'],
    ['17.11.2026', 'krank', 'K'],
  ] as const;
  for (const [date, label, letter] of marks) {
    await expect(day(row(app, 0), date)).toHaveAccessibleName(`${date}: ${label}`);
    await expect(day(row(app, 0), date).locator('.day-mark')).toHaveText(letter);
  }
  // Green, light blue, red.
  const [g1, g2, g3] = [
    await colour(day(row(app, 0), '03.11.2026')),
    await colour(day(row(app, 0), '04.11.2026')),
    await colour(day(row(app, 0), '17.11.2026')),
  ];
  expect((g1[1] ?? 0) > (g1[0] ?? 0) && (g1[1] ?? 0) > (g1[2] ?? 0), `green ${g1}`).toBe(true);
  expect((g2[2] ?? 0) > (g2[0] ?? 0), `light blue ${g2}`).toBe(true);
  expect((g3[0] ?? 0) > (g3[1] ?? 0) && (g3[0] ?? 0) > (g3[2] ?? 0), `red ${g3}`).toBe(true);
  // A fourth tap empties the day again.
  await tap(row(app, 0), '17.11.2026', 1);
  await expect(day(row(app, 0), '17.11.2026')).toHaveAccessibleName('17.11.2026: leer');
  await tap(row(app, 0), '17.11.2026', 3);
  await expect(row(app, 0).locator('.calendar-summary')).toHaveText(
    'Urlaub (1 Tag): 03.11.2026; halber Urlaubstag (1 Tag): 04.11.2026; krank (1 Tag): 17.11.2026',
  );

  await tap(row(app, 1), '10.11.2026', 1);
  await expect(day(row(app, 1), '10.11.2026')).toHaveAccessibleName('10.11.2026: Urlaub');
  await expect(day(row(app, 1), '10.11.2026').locator('.day-mark')).toHaveText('U');

  await next(app);
  await press(app, 'Zeile hinzufügen');
  const values = row(app, 0);
  const person = cell(values, 'Person').getByRole('combobox');
  await person.fill('Mus');
  await expect(cell(values, 'Person').getByRole('option')).toHaveText(['Musterfrau, Erika']);
  const wageType = cell(values, 'Lohnart').getByRole('combobox');
  await wageType.fill('10');
  await expect(cell(values, 'Lohnart').getByRole('option')).toHaveText(['1000 Stundenlohn']);
  // Any other text stays possible: the box keeps what was typed until a suggestion is taken.
  await expect(wageType).toHaveValue('10');
  await cell(values, 'Lohnart').getByRole('option', { name: '1000 Stundenlohn' }).click();
  await expect(wageType).toHaveValue('1000 Stundenlohn');
  await person.fill('Mus');
  await cell(values, 'Person').getByRole('option', { name: 'Musterfrau, Erika' }).click();
  await expect(person).toHaveValue('Musterfrau, Erika');
  await cell(values, 'Wert').locator('input').fill('100');

  await app.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  const summary = app
    .locator('.card')
    .filter({ has: page.locator('h2', { hasText: 'Zusammenfassung' }) });
  await expect(summary).toContainText(
    'Urlaub und Krankheit: Urlaub (1 Tag): 03.11.2026; halber Urlaubstag (1 Tag): 04.11.2026; krank (1 Tag): 17.11.2026',
  );
  await expect(summary).toContainText('Urlaub und Krankheit: Urlaub (1 Tag): 10.11.2026');
  await expect(summary).toContainText(
    'Person: Musterfrau, Erika; Lohnart: 1000 Stundenlohn; Wert: 100',
  );
  await expectQuiet(page, found);
});

test('first draft: a table takes as many rows as its form allows', async ({ page }) => {
  // The draft lets its tables take 100 rows (Tobias 2026-11-15); the button used to stop at 30.
  const { found, app } = await openTables(page, { open: ['mitarbeitende', 'fragVormonat'] });
  await press(app, 'Weitermachen');
  await press(app, 'Mitarbeiter/in hinzufügen');
  for (let n = 2; n <= 100; n++) {
    // Fails within seconds, not after the test's three minutes, when the button stops early.
    const more = app.getByRole('button', { name: `Weitere Zeile: Mitarbeiter/in ${n}` });
    await expect(more, `row ${n}`).toBeVisible({ timeout: 5_000 });
    await more.click();
  }
  await expect(app.locator('fieldset.table-row')).toHaveCount(100);
  await expect(app.getByRole('button', { name: /^Weitere Zeile/ })).toHaveCount(0);
  // The button went with the last row: the focus is on that row, and the limit is named.
  await expect(app.locator('fieldset.table-row').last()).toBeFocused();
  await expect(app.getByText('Mehr als 100 Zeilen sind hier nicht möglich.')).toBeVisible();
  await expectQuiet(page, found);
});

// --- The payroll table of the draft 0.2.0 (Tobias 2026-12-26) ---------------------------------------------

const QUESTION = 'Was soll für diesen Monat abgerechnet werden?';
const HEAD = {
  abrechnungsmonat: '11.2026',
  agFirma: 'Beispiel Bau GmbH',
  mandantennummer: '99999',
  ansprechpartner: 'Jürgen Beispiel',
  ansprechpartnerEmail: 'lohn@example.org',
};
/** A box of the payroll table: person 1 … and what it is for. */
const at = (app: Locator, person: number, what: string) =>
  app.locator(`[id="payroll-r${person}/${what}"]`);

async function toTable(app: Locator): Promise<void> {
  await press(app, FORM);
  if ((await heading(app)) === 'Wer füllt jetzt aus?') await press(app, 'Ich bin: Arbeitgeber');
  await answerUntil(app, FIELDS, HEAD, 'lohntabelle');
  await expect.poll(() => heading(app)).toBe(QUESTION);
}
const summary = (app: Locator) =>
  app.locator('.card').filter({ has: app.page().locator('h2', { hasText: 'Zusammenfassung' }) });

test('MT-94: one row per person, one column per wage type, typed like in a spreadsheet', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page);
  await toTable(app);
  // The table starts with one empty row.
  await at(app, 1, 'number').focus();
  await page.keyboard.type('34');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Tobias');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1500');
  await press(app, 'Person hinzufügen');
  await expect(at(app, 2, 'number')).toBeFocused();
  await at(app, 2, 'name').fill('Max');
  await at(app, 2, 'wert/c1').focus();
  await page.keyboard.press('ArrowUp');
  await expect(at(app, 1, 'wert/c1')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(at(app, 2, 'wert/c1')).toBeFocused();
  await at(app, 2, 'wert/c2').fill('10');
  await at(app, 2, 'satz/c2').fill('15');
  await next(app);
  await answerUntil(app, FIELDS, { fragVormonat: 'Nein' });
  const table = summary(app).getByRole('table');
  await expect(table.getByRole('row').nth(1)).toContainText('34');
  await expect(table.getByRole('row').nth(1)).toContainText('1.500,00 €');
  await expect(table.getByRole('row').nth(2)).toContainText('10,00');
  await expect(table.getByRole('row').nth(2)).toContainText('15,00 €');
  await expectQuiet(page, found);
});

test('a wrong amount is refused at its box, and the text stays', async ({ page }) => {
  const { found, app } = await openTestApp(page);
  await toTable(app);
  await at(app, 1, 'name').fill('Tobias');
  await at(app, 1, 'wert/c1').fill('viel');
  await app.locator('.nav .primary').click();
  await expect(at(app, 1, 'wert/c1')).toBeFocused();
  await expect(at(app, 1, 'wert/c1')).toHaveAttribute('aria-invalid', 'true');
  await expect(at(app, 1, 'wert/c1')).toHaveValue('viel');
  await expect(app.locator('.field-error')).toBeInViewport({ ratio: 1 });
  await expectQuiet(page, found);
});

test('the calendar gives the sums; going back to typing asks and keeps them', async ({ page }) => {
  const { found, app } = await openTestApp(page);
  await toTable(app);
  await at(app, 1, 'name').fill('Max');
  await at(app, 1, 'satz/c2').fill('15');
  await at(app, 1, 'kalender').click();
  await expect.poll(() => heading(app)).toBe('Kalender: Max, November 2026');
  // A day is known by the name of its boxes, "02.11.2026: Stunden".
  const day = (date: string) =>
    app.locator('.payroll-days li').filter({ has: page.locator(`[aria-label^="${date}:"]`) });
  await day('02.11.2026').getByRole('textbox').fill('8');
  await day('03.11.2026').getByRole('textbox').fill('4');
  await day('03.11.2026').getByRole('button', { name: 'weiterer Eintrag' }).click();
  await day('03.11.2026').getByRole('combobox').nth(1).selectOption({ label: 'krank' });
  await day('03.11.2026').getByRole('textbox').nth(1).fill('4');
  // Sickness is paid like wage type 1000 unless a rate of its own is entered (Tobias 2026-12-26).
  const own = app.getByLabel('Krankheitslohn, € je Std.');
  await expect(own).toHaveAttribute('placeholder', '15');
  await own.fill('16,50');
  await press(app, 'Fertig');
  await expect.poll(() => heading(app)).toBe(QUESTION);
  await expect(at(app, 1, 'satz/krankheitslohn')).toHaveValue('16,50');
  await expect(at(app, 1, 'satz/urlaubslohn')).toHaveAttribute('placeholder', '15');
  // A sum is no box: „bearbeiten“ opens the calendar again.
  const sum = (column: string) => app.locator(`button[data-column="amount-${column}"]`);
  await expect(sum('c2')).toContainText('12,00');
  await expect(sum('krank')).toContainText('1');
  await expect(sum('krankheitslohn')).toContainText('4,00');
  await sum('c2').click();
  await expect.poll(() => heading(app)).toBe('Kalender: Max, November 2026');
  // Hours that cannot be read are never emptied away: their box is shown instead.
  await day('04.11.2026').getByRole('textbox').fill('7:30');
  await press(app, 'Kalender leeren');
  await expect(day('04.11.2026').getByRole('textbox')).toBeFocused();
  await expect(app.locator('.field-error')).toBeInViewport({ ratio: 1 });
  await day('04.11.2026').getByRole('textbox').fill('');
  await press(app, 'Kalender leeren');
  await expect.poll(() => heading(app)).toBe(QUESTION);
  await expect(at(app, 1, 'wert/c2')).toHaveValue('12,00');
  await expectQuiet(page, found);
});

test('with a salary only days count, tapped in the calendar', async ({ page }) => {
  const { found, app } = await openTestApp(page);
  await toTable(app);
  await at(app, 1, 'name').fill('Tobias');
  await expect(at(app, 1, 'wert/krank')).toBeVisible();
  await at(app, 1, 'wert/c1').fill('1500');
  // No hours, no rate and no typed days: absence has no wage type here.
  for (const what of ['wert/krank', 'wert/krankheitslohn', 'satz/krankheitslohn']) {
    await expect(at(app, 1, what)).toHaveCount(0);
  }
  await app.locator('button[data-column="amount-krank"]').click();
  await expect.poll(() => heading(app)).toBe('Kalender: Tobias, November 2026');
  await expect(app.locator('.payroll-calendar input')).toHaveCount(0);
  const day = (date: string) =>
    app.getByRole('button', { name: new RegExp(`^${date}\\.11\\.2026: `) });
  const kind = (name: string) => app.getByRole('radio', { name, exact: true });
  // Opened at "Krank" a tap is a day of sickness, never one of holidays (Tobias 2026-12-27).
  await expect(kind('K krank')).toHaveAttribute('aria-checked', 'true');
  await day('05').click();
  await expect(day('05')).toHaveAccessibleName('05.11.2026: krank');
  await day('06').click();
  // The same tap again empties the day.
  await day('06').click();
  await expect(day('06')).toHaveAccessibleName('06.11.2026: leer');
  await kind('H halber Urlaubstag').click();
  await day('09').click();
  await expect(day('09')).toHaveAccessibleName('09.11.2026: halber Urlaubstag');
  await kind('U Urlaub').click();
  await day('10').click();
  await expect(app.locator('.calendar-summary')).toHaveText('Summe: Urlaub 1,5 Tage, Krank 1 Tag');
  await press(app, 'Fertig');
  await expect(app.locator('button[data-column="amount-krank"]')).toContainText('1');
  await expect(app.locator('button[data-column="amount-urlaub"]')).toContainText('1,5');
  await app.locator('button[data-column="amount-urlaub"]').click();
  await expect(kind('U Urlaub')).toHaveAttribute('aria-checked', 'true');
  await press(app, 'Fertig');
  // Opened for no column a tap goes through everything a day can hold.
  await at(app, 1, 'kalender').click();
  await expect(kind('der Reihe nach')).toHaveAttribute('aria-checked', 'true');
  for (const what of ['Urlaub', 'halber Urlaubstag', 'krank', 'leer']) {
    await day('12').click();
    await expect(day('12')).toHaveAccessibleName(`12.11.2026: ${what}`);
  }
  await press(app, 'Fertig');
  await expectQuiet(page, found);
});

test("MT-95: last month's report fills the next one", async ({ page }, testInfo) => {
  test.slow();
  await page.clock.setFixedTime(new Date('2026-11-08T10:00:00+01:00'));
  const { found, app } = await openTestApp(page, 'monatsmeldung-november-unterschrieben');
  const stand = app
    .locator('section.card')
    .filter({ has: page.locator('h2', { hasText: 'Stand' }) });
  const file = testInfo.outputPath('november.pdf');
  const november = await download(page, stand, 'PDF erstellen', file);
  await press(app, 'Fragebogen schließen');
  await press(app, FORM);
  await expect.poll(() => heading(app)).toBe('Wer füllt jetzt aus?');
  await app.locator('.take-over input[type=file]').setInputFiles(november.path);
  await expect(app).toContainText(
    /Arbeitgeber: \d+ Angaben übernommen, 3 Hinweise schon bestätigt\./,
  );
  await press(app, 'Weitermachen');
  // Last month's answers do not hide this month's questions.
  await expect.poll(() => heading(app)).toBe('Abrechnungsmonat');
  await app.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect(summary(app)).toContainText('Dezember 2026');
  await summary(app)
    .locator('.summary-row')
    .filter({ has: page.locator('dt', { hasText: 'Lohntabelle' }) })
    .getByRole('button', { name: 'ändern' })
    .click();
  // Max has left; the salary and the rate are there, hours and calendar are empty.
  await expect(app.locator('.payroll-table tbody tr')).toHaveCount(2);
  await expect(at(app, 1, 'name')).toHaveValue('Erika Musterfrau');
  await expect(at(app, 1, 'satz/c2')).toHaveValue('14,50');
  await expect(at(app, 1, 'wert/c2')).toHaveValue('');
  await expect(at(app, 2, 'wert/c1')).toHaveValue('1.500,00');
  // What stands in the payroll program says whether it changed (Tobias 2026-12-26).
  const change = (person: number) =>
    app
      .locator('.payroll-table tbody tr')
      .nth(person - 1)
      .locator('.payroll-same, .payroll-change');
  await expect(change(1)).toHaveText('unverändert');
  await expect(change(2)).toHaveText('unverändert');
  await at(app, 1, 'satz/c2').fill('15');
  await expect(change(1)).toHaveText('geändert, bisher 14,50 €');
  await at(app, 1, 'wert/c2').fill('10');
  await at(app, 2, 'wert/c1').fill('1600');
  await press(app, 'Zurück zur Zusammenfassung');
  await expect(summary(app)).toContainText('geändert, bisher 1.500,00 €');
  const sums = summary(app).locator('.payroll-sums');
  await expect(sums.getByRole('row', { name: /Stundenlohn/ })).toContainText('150,00 €');
  await expect(sums.getByRole('row', { name: /Gesamtbrutto/ })).toContainText('1.750,00 €');
  await expectQuiet(page, found);
});

test('wage types from the link are the columns; the employer adds one', async ({ page }) => {
  const opened = await openTestApp(page);
  await press(opened.app, 'Stammdaten-Link');
  await opened.app.locator('#master-opens').selectOption('lohnmeldung');
  const columns = opened.app.locator('.payroll-columns');
  const add = async (kind: string, number: string, label: string) => {
    await columns.getByRole('combobox').selectOption({ label: kind });
    await columns.getByRole('button', { name: 'Hinzufügen' }).click();
    const last = columns.locator('li').filter({ hasText: kind });
    await last.getByLabel('Nummer').fill(number);
    await last.getByLabel('Bezeichnung').fill(label);
  };
  await add('Stunden mit Stundensatz', '1000', 'Stundenlohn');
  await add('Betrag nur für diesen Monat', '3000', 'Prämie');
  const link = await opened.app.locator('.master-link input').last().inputValue();
  expect(link).toContain('lohnarten=');
  await expectQuiet(page, opened.found);

  // The link opens the report: its wage types are the columns, the people are still asked for.
  const second = await page.context().newPage();
  const { app, quiet } = await openHosted(second, TEST_APP, `/${link.slice(link.indexOf('#'))}`);
  if ((await heading(app)) === 'Wer füllt jetzt aus?') await press(app, 'Ich bin: Arbeitgeber');
  await answerUntil(app, FIELDS, HEAD, 'lohntabelle');
  const heads = app.locator('.payroll-table thead');
  await expect(heads).toContainText('Prämie3000');
  await expect(heads).toContainText('Stundenlohn1000');
  await app.locator('.payroll-details summary').click();
  await app.locator('.payroll-columns').getByRole('combobox').selectOption({ label: 'Tage' });
  await app.locator('.payroll-columns').getByRole('button', { name: 'Hinzufügen' }).click();
  await second.keyboard.type('Homeoffice');
  await expect(heads).toContainText('Homeoffice');
  await quiet();
});

// Quality audit 2026-12-27: further down, the calendar opened below its heading and the message of a
// refused box stood above the table, both out of sight.
test('on a small phone a lower row shows its message and its calendar from the top', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const { found, app } = await openTestApp(page);
  await toTable(app);
  for (const [i, name] of ['Tobias', 'Erika', 'Max'].entries()) {
    if (i > 0) await press(app, 'Person hinzufügen');
    await at(app, i + 1, 'name').fill(name);
  }
  await at(app, 3, 'satz/c2').fill('viel');
  await app.locator('.nav .primary').click();
  await expect(at(app, 3, 'satz/c2')).toBeFocused();
  await expect(app.locator('.field-error')).toHaveCount(1);
  await expect(app.locator('.field-error')).toBeInViewport({ ratio: 1 });
  await at(app, 3, 'satz/c2').fill('15');
  await at(app, 3, 'kalender').click();
  const title = app.getByRole('heading', { name: 'Kalender: Max, November 2026' });
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(title).toBeFocused();
  // The kind of an entry can be read: it has the row for itself.
  const kind = app.locator('.payroll-days select').first();
  expect((await kind.boundingBox())?.width).toBeGreaterThan(160);
  await press(app, 'Fertig');
  await expect(at(app, 3, 'kalender')).toBeInViewport();
  await expectQuiet(page, found);
});

test('the summary says what the link for next month holds of the table', async ({ page }) => {
  const { found, app } = await openTestApp(page);
  await toTable(app);
  await at(app, 1, 'name').fill('Tobias');
  await at(app, 1, 'wert/c1').fill('1500');
  await next(app);
  await answerUntil(app, FIELDS, { fragVormonat: 'Nein' });
  const link = app.locator('.summary-section', { hasText: 'Stammdaten für das nächste Mal' });
  await expect(link).toContainText('nach den Personen und Werten wird gefragt');
  await expect(link).not.toContainText(/nicht mehr gefragt: [^.]*Lohntabelle/);
  await expectQuiet(page, found);
});
