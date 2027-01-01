// The employer's part gets shorter (Tobias 2026-12-26): the questions on the firm on one page, a skip at
// every question, „Vorlage erstellen“, the sheet about identity papers, the link for the person who
// begins. Fictitious data only.
import { expect, test, type Locator } from '@playwright/test';
import { answerUntil, APP, formFields, heading, openApp, openHosted, press } from '../app';
import { expectClean } from '../guards';

const PERSONAL = formFields('personalfragebogen', false);
const EMPLOYER = {
  agFirma: 'Beispiel Bau GmbH',
  agLandwirtschaft: 'Nein',
  agSozialkasse: 'ja',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agBeschaeftigungsbeginn: '01.02.2027',
  agArbeitsortBundesland: 'BW',
  agEntgeltArt: 'stundenlohn',
  agStundenlohn: '15,50',
  agErwarteterMonatsverdienst: '500,00',
  agBeschaeftigungsart: 'minijob',
};
const JOINT = 'Trifft etwas davon auf Ihren Betrieb zu?';
const next = (app: Locator) => app.locator('.card .nav button.primary');

test('the questions on the firm stand on one page, and any of them can wait', async ({ page }) => {
  const { found, app } = await openApp(page);
  await press(app, 'Personalfragebogen');
  await press(app, 'Ich bin: Arbeitgeber');
  for (let i = 0; i < 12 && (await heading(app)) !== JOINT; i++) {
    const before = await heading(app);
    const field = app.locator('.question input').first();
    if (before === 'Wie lautet die Firma des Arbeitgebers?') await field.fill(EMPLOYER.agFirma);
    // A notice has no such button, and an answered question none any more.
    const skip = app.getByRole('button', { name: 'Vorerst überspringen' });
    await ((await skip.isVisible()) ? skip : next(app)).click();
    await expect.poll(() => heading(app)).not.toBe(before);
  }
  expect(await heading(app)).toBe(JOINT);
  const questions = app.locator('.joint-question');
  // Seven since 1.8.0: how the wage is paid stands here too.
  await expect(questions).toHaveCount(7);
  await expect(app.locator('.card')).toContainText('Überweisung');
  await expect(app.locator('.joint-question [aria-checked=true]')).toHaveCount(7);
  await expect(next(app)).toBeEnabled();

  // Skipped: the preselections go, the page counts as put back and is named at the end.
  await press(app, 'Vorerst überspringen');
  await expect.poll(() => heading(app)).not.toBe(JOINT);
  await press(app, 'Zurück');
  await expect.poll(() => heading(app)).toBe(JOINT);
  await expect(app.locator('.joint-question [aria-checked=true]')).toHaveCount(0);
  await expect(app.getByText('Übersprungen – Sie können die Frage jetzt beantworten.')).toHaveCount(
    7,
  );
  await press(app, 'Zur Zusammenfassung');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app.getByRole('button', { name: 'Weiter zum Abschluss' })).toBeDisabled();
  const missing = app.getByRole('group', { name: 'Fehlende Pflichtangaben' });
  await expect(missing).toContainText('Privathaushalt');
  await expectClean(page, found);
});

test('„Vorlage erstellen“ makes a link that opens a new questionnaire with these answers', async ({
  page,
  browser,
}) => {
  test.slow();
  const { app, quiet } = await openHosted(page, APP);
  await press(app, 'Personalfragebogen');
  await press(app, 'Ich bin: Arbeitgeber');
  await answerUntil(app, PERSONAL, EMPLOYER);
  await expect(app.getByRole('heading', { name: 'Vorlage für weitere Fragebögen' })).toBeVisible();
  await press(app, 'Vorlage erstellen …');
  await expect.poll(() => heading(app)).toBe('Vorlage erstellen');
  await expect(app).toContainText('der jetzige bleibt unverändert');
  await expect(app).toContainText(
    /Nicht übernommen, weil es nur diese eine Person betrifft: .*Tag der/,
  );
  const link = await app.getByLabel('Stammdaten-Link', { exact: true }).last().inputValue();
  expect(link).toContain('formular=personalfragebogen');
  expect(link).toContain('sozialkasse=ja');
  expect(link).toContain('feld.agStundenlohn=15.50');
  expect(link).not.toMatch(/Musterfrau|Erika|2027-02-01/);

  // Back in the questionnaire everything is as it was.
  page.once('dialog', (dialog) => void dialog.accept());
  await press(app, 'Zurück zum Fragebogen');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app.locator('.summary-row').filter({ hasText: 'Musterfrau' })).toHaveCount(1);

  // The overview offers it folded; the person's own summary never does.
  await press(app, 'Unterbrechen');
  const offer = app.locator('details').filter({ hasText: 'Vorlage für weitere Fragebögen' });
  await expect(offer).toHaveCount(1);
  await expect(offer.getByRole('button', { name: 'Vorlage erstellen …' })).toBeHidden();
  await press(app, 'Ich bin: Beschäftigte Person');
  await press(app, 'Zur Zusammenfassung');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app).not.toContainText('Vorlage für weitere Fragebögen');

  // Another device: this one would offer to go on with the questionnaire begun here.
  const device = await browser.newContext({ serviceWorkers: 'block' });
  const other = await device.newPage();
  const second = await openHosted(other, APP, link);
  await press(second.app, 'Ich bin: Arbeitgeber');
  // Tobias 2026-12-26: „bereits vorbelegt und da sind und damit nicht mehr gefragt werden“.
  await expect(second.app).toContainText('stehen schon da und werden nicht mehr gefragt');
  // Before the first question asked nothing is left to go back to.
  await expect(second.app.getByRole('button', { name: 'Zurück', exact: true })).toBeDisabled();
  const asked: string[] = [];
  for (let i = 0; i < 60 && (await heading(second.app)) !== 'Zusammenfassung'; i++) {
    const before = await heading(second.app);
    asked.push(before);
    const skip = second.app.getByRole('button', { name: 'Vorerst überspringen' });
    await ((await skip.isVisible()) ? skip : next(second.app)).click();
    await expect.poll(() => heading(second.app)).not.toBe(before);
  }
  await expect.poll(() => heading(second.app)).toBe('Zusammenfassung');
  expect(asked[0]).toBe('Wie lautet der Familienname der beschäftigten Person?');
  const answered = (id: string) => PERSONAL.find((field) => field.id === id)?.question;
  for (const id of ['agFirma', 'agStundenlohn', 'agBeschaeftigungsart', 'agHeimarbeit']) {
    expect(asked).not.toContain(answered(id));
  }
  expect(asked).not.toContain(JOINT);
  expect(asked).toContain(answered('agBeschaeftigungsbeginn'));
  await expect(second.app).toContainText('Beispiel Bau GmbH');
  await expect(second.app).toContainText('15,50');
  await expect(second.app).toContainText('vorbelegt aus Ihrem Stammdaten-Link');
  await expect(second.app).not.toContainText('Musterfrau');
  await second.quiet();
  await device.close();
  await quiet();
});

test('the Sofortmeldung begins with the person, who confirms the notice on identity papers', async ({
  page,
}) => {
  const { app, quiet } = await openHosted(page, APP);
  await press(app, 'Personalfragebogen: Angaben für die Sofortmeldung');
  const steps = app.locator('.flow-guide li, ol li');
  await expect(steps.first()).toContainText('Beschäftigte Person');
  await app.getByText('Link für: Beschäftigte Person').first().click();
  const link = await app.getByLabel('Link für: Beschäftigte Person').inputValue();
  expect(link).toMatch(/#stammdaten=1&formular=sofortmeldung$/);

  await press(app, 'Ich bin: Beschäftigte Person');
  const notice = app.locator('.card').filter({ hasText: 'Das geschieht mit diesem Hinweis' });
  for (let i = 0; i < 3 && !(await notice.isVisible()); i++) {
    const before = await heading(app);
    await app.locator('.card input[type=checkbox]').check();
    await next(app).click();
    await expect.poll(() => heading(app)).not.toBe(before);
  }
  await expect(notice).toBeVisible();
  // Left without the tick, the summary names it and leads back to it.
  await next(app).click();
  await press(app, 'Zur Zusammenfassung');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app.getByRole('button', { name: 'Weiter zum Abschluss' })).toBeDisabled();
  const open = app.getByRole('button', { name: /^ansehen und bestätigen/ });
  await expect(open).toHaveCount(1);
  await open.click();
  await expect(notice).toBeVisible();
  await app.getByRole('checkbox', { name: 'Ich habe den Hinweis gelesen.' }).check();
  await press(app, 'Zur Zusammenfassung');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(open).toHaveCount(0);

  // The employer has no question and no sheet on it.
  await press(app, 'Unterbrechen');
  await press(app, 'Ich bin: Arbeitgeber');
  await answerUntil(app, formFields('sofortmeldung', false), {
    agFirma: 'Beispiel Bau GmbH',
    agBetriebsnummer: '12345671',
    agBranche: 'bau',
    agFamilienname: 'Musterfrau',
    agVorname: 'Erika',
    agBeschaeftigungsbeginn: '01.02.2027',
  });
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app).not.toContainText('Ausweispapieren');
  await quiet();
});

// Quality audit 2026-12-27: „Auf wie viele Arbeitstage pro Woche bezieht sich diese Zahl?“ — which one?
test('a question that refers to one the link answered shows that answer', async ({ page }) => {
  const { app, quiet } = await openHosted(
    page,
    APP,
    '/#stammdaten=1&formular=personalfragebogen&feld.agUrlaubstage=30&ende=1',
  );
  await press(app, 'Ich bin: Arbeitgeber');
  for (let i = 0; i < 60 && !(await heading(app)).includes('diese Zahl'); i++) {
    const skip = app.locator('.nav button:not(.slot)', { hasText: 'Vorerst überspringen' });
    const before = await heading(app);
    if ((await skip.count()) > 0) await skip.click();
    else await next(app).click();
    await expect.poll(() => heading(app)).not.toBe(before);
  }
  await expect(app.locator('.question')).toContainText('Aus Ihrem Link – Urlaubstage im Jahr: 30');
  await quiet();
});
