// Former manual tests of manual_tests/03_abschluss.md, played in the test build (Tobias
// 2026-11-08: only what a virtual browser cannot check stays a manual test).
import { pathToFileURL } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  answerUntil,
  expectQuiet,
  formFields,
  heading,
  openTestApp,
  press,
  protect,
  sign,
  TEST_APP,
  toOverview,
} from '../app';

const SOFORT = formFields('sofortmeldung', true);
const CONFIRM_PERSON = 'Ich versichere, dass meine Angaben richtig und vollständig sind.';
const COMPLETE = 'Vollständig: alle erforderlichen Teile liegen vor und sind verknüpft.';

const EMPLOYER = {
  agFirma: 'Beispiel Bau GmbH',
  agBetriebsnummer: '12345671',
  agBranche: 'bau',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agPersonalnummer: '',
  agBeschaeftigungsbeginn: '02.11.2026',
  agAusweisHinweis: 'ausgehaendigt',
};

const person = (geburtsdatum: string) => ({
  geburtsdatum,
  geborenInDeutschland: 'Ja',
  geburtsort: 'Musterstadt',
  geschlecht: 'weiblich',
  deutscheStaatsangehoerigkeit: 'Ja',
  // Left out: the sample number carries another birth date.
  versicherungsnummer: '',
  anschriftAusland: 'Nein',
  strassenname: 'Musterweg',
  hausnummer: '1',
  anschriftZusatz: '',
  postleitzahl: '12345',
  wohnort: 'Musterstadt',
});

/** A role of the overview, by its label. */
const roleRow = (app: Locator, label: string) =>
  app.locator('.roles li').filter({ has: app.page().getByText(label, { exact: true }) });

const card = (app: Locator, title: string) =>
  app
    .locator('.card')
    .filter({ has: app.page().locator('h2', { hasText: new RegExp(`^${title}$`) }) });

/** From the summary: confirm and sign with a typed name. */
async function signTyped(app: Locator, confirmation: string, name: string): Promise<void> {
  await press(app, 'Weiter zum Abschluss');
  await press(app, confirmation);
  await press(app, 'Namen tippen');
  await app.getByLabel('Ihr vollständiger Name').fill(name);
  await press(app, 'Unterschreiben und abschließen');
}

test('MT-20: the employer completes without a signature', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-arbeitgeber-zusammenfassung');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await press(app, 'Weiter zum Abschluss');
  const overview = app.getByRole('group', { name: 'Was Sie abschließen' });
  await expect(overview).toContainText('Das schließen Sie ab:');
  await expect(overview.locator('h3').first()).toBeVisible();
  await expect(overview).toContainText('Beispiel Bau GmbH');
  // Read only: changing goes back to the summary.
  await expect(overview.getByRole('button')).toHaveCount(0);
  await expect(app.getByRole('button', { name: 'Zurück zur Zusammenfassung' })).toBeVisible();
  const withoutSignature = app.getByRole('radio', { name: 'Ohne Unterschrift abschließen' });
  await expect(withoutSignature).toBeVisible();

  await press(app, 'Ich bestätige die Angaben des Arbeitgebers.');
  await withoutSignature.click();
  const complete = app.getByRole('button', { name: 'Abschließen', exact: true });
  await expect(complete).toBeEnabled();
  await expect(app.getByRole('button', { name: 'Unterschreiben und abschließen' })).toHaveCount(0);
  await complete.click();
  await expect.poll(() => heading(app)).toBe('Arbeitgeber: abgeschlossen');
  await expect(app).toContainText(
    /Abgeschlossen am \d\d\.\d\d\.\d{4}, \d\d:\d\d Uhr laut diesem Gerät \(Fassung 1\)/,
  );
  await expect(app).toContainText(
    /Systemvermerk: [^·]+ · [^·]+ · Eingabe: [^·]+ · App \d+\.\d+\.\d+/,
  );
  await expect(app).toContainText(
    /Prüfwert, an dem sich später zeigt, dass die Angaben unverändert sind: [0-9a-f]{64}/,
  );
  // The person is still missing: handing the device on comes first (Tobias 2026-11-12).
  await expect(app.locator('.nav button.primary')).toHaveText('Gerät weitergeben – zur Übersicht');
  await expectQuiet(page, found);
});

test('MT-21: the person must sign; a single dot is refused, a full signature completes', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  const employer = app.locator('.summary-section.other-role');
  await expect(employer.locator('h3')).toHaveText(
    'Angaben: Arbeitgeber (abgeschlossen, nur lesen)',
  );
  for (const value of ['Beispiel Bau GmbH', '12345671', '02.11.2026']) {
    await expect(employer).toContainText(value);
  }
  await expect(employer.getByRole('button')).toHaveCount(0);

  await press(app, 'Weiter zum Abschluss');
  const done = app.getByRole('button', { name: 'Unterschreiben und abschließen' });
  await expect(done).toBeDisabled();
  await expect(app.getByRole('radio', { name: 'Ohne Unterschrift abschließen' })).toHaveCount(0);
  await press(app, CONFIRM_PERSON);
  await expect(done).toBeDisabled();
  await sign(page);
  await expect(done).toBeEnabled();
  await press(app, 'Unterschrift löschen');
  await expect(done).toBeDisabled();

  // A single tap is a stroke of one point: allowed to press, refused by the seal.
  await app.locator('canvas.signature-pad').click();
  await expect(done).toBeEnabled();
  await done.click();
  const refused = app.getByRole('alert');
  await expect(refused).toContainText('Die Unterschrift ist leer oder ungültig.');
  await expect(refused).toContainText(
    'Die gezeichnete Unterschrift ist zu kurz. Bitte vollständig unterschreiben.',
  );
  expect(await heading(app)).toBe('Abschließen: Beschäftigte Person');

  await press(app, 'Unterschrift löschen');
  await sign(page);
  await expect(done).toBeEnabled();
  await done.click();
  await expect.poll(() => heading(app)).toBe('Beschäftigte Person: abgeschlossen');
  await expect(app).toContainText(/Unterschrieben am \d\d\.\d\d\.\d{4}, \d\d:\d\d Uhr/);
  // Every part done: the PDF comes first, handing on steps back (Tobias 2026-11-12).
  await expect(app).toContainText(
    /Was jetzt zu tun ist\s*Alle nötigen Teile sind abgeschlossen\.\s*Arbeitgeber: Schicken Sie selbst die PDF(?: oder den Link unten)? an: Lohnabrechnende Stelle\./,
  );
  await expect(app.locator('.nav button.primary')).toHaveText('PDF erstellen');
  await expect(app.getByRole('button', { name: 'Gerät weitergeben – zur Übersicht' })).toHaveCount(
    0,
  );

  // Chrome evaluation 2026-11-13, part 3: while the PDF is written the button is locked and says
  // so (B26); once made, the screen says it and „Zur Übersicht“ leads on (B11).
  const pdfButton = app.locator('.nav button', { hasText: /^PDF (erstellen|wird erstellt …)$/ });
  // Locked by aria-disabled, so it keeps the focus (audit 2026-12-24); that a second press writes
  // nothing is checked in 17_bedienung.spec.ts.
  // However short the busy state is on this machine, an observer sees every state of the button.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { pdfStates: string[] }).pdfStates = seen;
    new MutationObserver(() => {
      for (const button of document.querySelectorAll('.nav button')) {
        if (button.textContent?.startsWith('PDF wird erstellt'))
          seen.push(`${button.textContent}|${button.getAttribute('aria-disabled')}`);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await pdfButton.click();
      await protect(page, 'Ohne Kennwort');
    })(),
  ]);
  const states = await page.evaluate(
    () => (window as unknown as { pdfStates: string[] }).pdfStates,
  );
  expect(states).toContain('PDF wird erstellt …|true');
  expect(file.suggestedFilename()).toMatch(/_vollstaendig\.pdf$/);
  await expect(app).toContainText(
    'Die PDF ist erstellt. Schicken Sie sie selbst an: Lohnabrechnende Stelle. Danach können Sie den Fragebogen schließen.',
  );
  await expect(app.locator('.nav button.primary')).toHaveText('Zur Übersicht');
  await expect(pdfButton).toHaveText('PDF erstellen');

  await press(app, 'Zur Übersicht');
  await expect(roleRow(app, 'Beschäftigte Person')).toContainText('unterschrieben');
  await expect(roleRow(app, 'Arbeitgeber')).toContainText('abgeschlossen');
  await expect(card(app, 'Stand').locator('.banner-success')).toContainText(COMPLETE);
  await expectQuiet(page, found);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('MT-21: a finger draws the signature and the page does not scroll with it', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'touch strokes go through the Chrome DevTools Protocol');
    const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
    await press(app, 'Weiter zum Abschluss');
    await press(app, CONFIRM_PERSON);
    const pad = app.locator('canvas.signature-pad');
    await expect(pad).toHaveCSS('touch-action', 'none');
    await pad.scrollIntoViewIfNeeded();
    // In the test build the app scrolls inside the test page's container (Testumgebung's shared
    // test page, since 2026-11-15), not the window.
    const scroll = () =>
      app.evaluate((element) => ({
        y: element.scrollTop,
        max: element.scrollHeight - element.clientHeight,
      }));
    const before = await scroll();
    // Without room to scroll the check below would prove nothing.
    expect(before.max).toBeGreaterThan(0);
    const box = await pad.boundingBox();
    if (!box) throw new Error('no signature pad');

    // Mostly vertical: exactly the movement that would pan the page without touch-action: none.
    const cdp = await page.context().newCDPSession(page);
    const at = (fx: number, fy: number) => ({
      x: box.x + box.width * fx,
      y: box.y + box.height * fy,
    });
    const path = [
      [0.2, 0.1],
      [0.25, 0.5],
      [0.3, 0.9],
      [0.4, 0.5],
      [0.5, 0.1],
      [0.6, 0.5],
      [0.7, 0.9],
    ] as const;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0.2, 0.1)] });
    for (const [fx, fy] of path.slice(1)) {
      for (let step = 1; step <= 4; step++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [at(fx, fy)],
        });
      }
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    expect((await scroll()).y).toBe(before.y);
    const done = app.getByRole('button', { name: 'Unterschreiben und abschließen' });
    await expect(done).toBeEnabled();
    await done.click();
    await expect.poll(() => heading(app)).toBe('Beschäftigte Person: abgeschlossen');
    await expect(app).toContainText(/Eingabe: [^·]*Finger/);
    await expectQuiet(page, found);
  });
});

// Audit 2026-12-25: a right click for a menu left a dot, a right drag a stroke that was sealed.
test('only the main mouse button draws a signature', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await press(app, 'Weiter zum Abschluss');
  await press(app, CONFIRM_PERSON);
  const done = app.getByRole('button', { name: 'Unterschreiben und abschließen' });
  const pad = app.locator('canvas.signature-pad');
  await pad.scrollIntoViewIfNeeded();
  const at = await pad.boundingBox();
  if (!at) throw new Error('no signature pad');
  const drag = async (button: 'left' | 'right' | 'middle') => {
    await page.mouse.move(at.x + 40, at.y + 40);
    await page.mouse.down({ button });
    await page.mouse.move(at.x + 290, at.y + 90, { steps: 8 });
    await page.mouse.up({ button });
  };
  const painted = () =>
    pad.evaluate((canvas: HTMLCanvasElement) =>
      canvas
        .getContext('2d')
        ?.getImageData(0, 0, canvas.width, canvas.height)
        .data.some((value) => value > 0),
    );
  for (const button of ['right', 'middle'] as const) {
    await drag(button);
    expect(await painted()).toBe(false);
    await expect(done).toBeDisabled();
  }
  await drag('left');
  expect(await painted()).toBe(true);
  await expect(done).toBeEnabled();
  await expectQuiet(page, found);
});

test('MT-22: a typed name must be the full name', async ({ page }) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await press(app, 'Weiter zum Abschluss');
  await press(app, CONFIRM_PERSON);
  await press(app, 'Namen tippen');
  const name = app.getByLabel('Ihr vollständiger Name');
  await name.fill('E');
  await press(app, 'Unterschreiben und abschließen');
  const refused = app.getByRole('alert');
  await expect(refused).toContainText('Die Unterschrift ist leer oder ungültig.');
  await expect(refused).toContainText('Bitte den vollständigen Namen eintippen.');
  expect(await heading(app)).toBe('Abschließen: Beschäftigte Person');

  await name.fill('Erika Musterfrau');
  await press(app, 'Unterschreiben und abschließen');
  await expect.poll(() => heading(app)).toBe('Beschäftigte Person: abgeschlossen');
  await expectQuiet(page, found);
});

// The day before the 18th birthday (this device's date): still a minor.
test('MT-23: a minor needs the signature of the legal representative', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-07T10:00:00+01:00'));
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsdatum');
  await expect.poll(() => heading(app)).toBe('Wann sind Sie geboren?');
  await answerUntil(app, SOFORT, person('08.11.2008'));
  await signTyped(app, CONFIRM_PERSON, 'Erika Musterfrau');
  await toOverview(app);

  const guardian = roleRow(app, 'Gesetzliche Vertretung');
  await expect(guardian).toContainText(
    'Erforderlich: Die Person ist am Tag ihrer Unterschrift minderjährig.',
  );
  const stand = card(app, 'Stand');
  await expect(stand).toContainText(
    'Die Person ist am Tag ihrer Unterschrift minderjährig. Die gesetzliche Vertretung muss mit Namen unterschreiben.',
  );
  const pdf = app.getByRole('button', { name: 'PDF erstellen' });
  await expect(pdf).toBeDisabled();

  await press(guardian, 'Ich bin: Gesetzliche Vertretung');
  await answerUntil(app, SOFORT, {
    vertretungName: 'Max Musterfrau',
    vertretungUnterschrift: 'allein',
  });
  await press(app, 'Weiter zum Abschluss');
  await press(app, 'Als gesetzliche Vertretung der minderjährigen Person');
  await sign(page);
  await press(app, 'Unterschreiben und abschließen');
  await expect.poll(() => heading(app)).toBe('Gesetzliche Vertretung: abgeschlossen');
  await toOverview(app);
  await expect(roleRow(app, 'Gesetzliche Vertretung')).toContainText('unterschrieben');
  await expect(stand.locator('.banner-success')).toContainText(COMPLETE);
  await expect(pdf).toBeEnabled();
  await expectQuiet(page, found);
});

test('MT-23: on the 18th birthday the person signs alone', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-07T10:00:00+01:00'));
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-ab-geburtsdatum');
  await expect.poll(() => heading(app)).toBe('Wann sind Sie geboren?');
  await answerUntil(app, SOFORT, person('07.11.2008'));
  await signTyped(app, CONFIRM_PERSON, 'Erika Musterfrau');
  await toOverview(app);
  await expect(roleRow(app, 'Gesetzliche Vertretung')).toContainText(
    'Nicht erforderlich: Die Person ist volljährig.',
  );
  // Chrome evaluation 2026-11-13 (B12): it read „noch offen“ above that line.
  await expect(roleRow(app, 'Gesetzliche Vertretung').locator('.state')).toHaveText('nicht nötig');
  await expect(card(app, 'Stand').locator('.banner-success')).toContainText(COMPLETE);
  await expect(app.getByRole('button', { name: 'PDF erstellen' })).toBeEnabled();
  await expectQuiet(page, found);
});

test('MT-24: a signature taken back, then a new version once the employer confirmed it', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-person-unterschrieben');
  const personRow = roleRow(app, 'Beschäftigte Person');
  await press(personRow, 'Unterschrift zurücknehmen');
  // The app goes straight on to the person's summary; the overview shows the reopened part.
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await press(app, 'Unterbrechen – zur Übersicht');
  await expect(personRow).toContainText('begonnen, nicht abgeschlossen');

  // "Weitermachen" opens the first question left open (the optional address addition).
  await press(personRow, 'Weitermachen');
  await answerUntil(app, SOFORT, {
    familienname: 'Musterfrau',
    vorname: 'Erika',
    namensbestandteile: 'Nein',
    geburtsnameWieFamilienname: 'Ja',
    ...person('17.05.1990'),
    versicherungsnummer: '65 170590 M 520',
  });
  await signTyped(app, CONFIRM_PERSON, 'Erika Musterfrau');
  await expect.poll(() => heading(app)).toBe('Beschäftigte Person: abgeschlossen');

  await toOverview(app);
  await press(roleRow(app, 'Arbeitgeber'), 'Ich bin: Arbeitgeber');
  await answerUntil(app, SOFORT, EMPLOYER);
  await press(app, 'Weiter zum Abschluss');
  await press(app, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(app, 'Ohne Unterschrift abschließen');
  await press(app, 'Abschließen');
  await expect.poll(() => heading(app)).toBe('Arbeitgeber: abgeschlossen');
  await toOverview(app);

  // The employer has confirmed this version of the person's part: only a new version is left.
  await expect(personRow.getByRole('button', { name: 'Unterschrift zurücknehmen' })).toHaveCount(0);
  await expect(personRow.getByRole('button', { name: 'Neue Fassung beginnen' })).toBeVisible();
  await expect(
    roleRow(app, 'Arbeitgeber').getByRole('button', { name: 'Abschluss zurücknehmen' }),
  ).toBeVisible();

  await press(personRow, 'Neue Fassung beginnen');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app).toContainText('Musterweg');
  await expect(app).toContainText('17.05.1990');
  const residence = app.locator('.summary-row').filter({ hasText: 'Musterstadt' }).last();
  await press(residence, 'ändern');
  await expect.poll(() => heading(app)).toBe('In welchem Ort wohnen Sie?');
  await app.locator('.question input').first().fill('Neustadt');
  await press(app, 'Zurück zur Zusammenfassung');
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  await expect(app).toContainText('Neustadt');
  await signTyped(app, CONFIRM_PERSON, 'Erika Musterfrau');
  await toOverview(app);
  await expect(personRow).toContainText('unterschrieben (Fassung 2)');
  await expect(card(app, 'Stand').locator('.banner-success')).toContainText(COMPLETE);
  await expectQuiet(page, found);
});

test("MT-25: the employer's master-data link starts the next questionnaire with its data", async ({
  page,
  browserName,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-arbeitgeber-zusammenfassung');
  const section = app
    .locator('.summary-section')
    .filter({ has: page.locator('h3', { hasText: 'Stammdaten für das nächste Mal' }) });
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await press(section, 'Kopieren');
    await expect(section).toContainText('Link kopiert.');
  }
  const link = await section.getByLabel('Stammdaten-Link').inputValue();
  const fragment = link.slice(link.indexOf('#'));
  expect(fragment).toMatch(/^#stammdaten=1&/);
  for (const part of ['formular=sofortmeldung', 'betriebsnummer=12345671', 'branche=bau']) {
    expect(fragment.split('&')).toContain(part);
  }
  expect(fragment).toMatch(/&firma=Beispiel(\+|%20)Bau(\+|%20)GmbH(&|$)/);
  // Only master data: nothing about the person.
  for (const personal of ['Musterfrau', 'Erika', '02.11.2026'])
    expect(fragment).not.toContain(personal);

  // Opened like a bookmark: the plain build with only the fragment; a change of the fragment alone
  // starts the app anew by itself (bug 2026-11-17; this test reloaded by hand before).
  await page.goto(pathToFileURL(TEST_APP).href + fragment);
  await expect(app).toContainText(
    'Neuer Fragebogen „Personalfragebogen: Angaben für die Sofortmeldung“ aus Ihrem Lesezeichen.',
  );
  await expect.poll(() => heading(app)).toBe('Wer füllt jetzt aus?');
  await press(app, 'Ich bin: Arbeitgeber');
  await expect(app).toContainText('Stammdaten aus Ihrem Lesezeichen übernommen. Bitte prüfen.');
  await expect.poll(() => heading(app)).toBe('Wie lautet die Firma des Arbeitgebers?');
  await expect(app.locator('.question input').first()).toHaveValue('Beispiel Bau GmbH');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Haben Sie schon eine Betriebsnummer?');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Wie lautet die Betriebsnummer?');
  await expect(app.locator('.question input').first()).toHaveValue(/^1234 ?5671$/);
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Zu welchem Wirtschaftsbereich gehört der Betrieb?');
  await expect(app.getByRole('radio', { name: 'Baugewerbe' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // A letter in the Betriebsnummer: that datum is refused with its reason.
  await page.goto(
    pathToFileURL(TEST_APP).href +
      fragment.replace('betriebsnummer=12345671', 'betriebsnummer=1234567X'),
  );
  // The app starts anew by itself again; the page before has no role to choose.
  await press(app, 'Ich bin: Arbeitgeber');
  await expect(
    app.locator('.banner-warning').filter({ hasText: 'Stammdaten aus Ihrem Lesezeichen' }),
  ).toContainText('Die Betriebsnummer hat genau 8 Ziffern.');
  await expect(app.locator('.question input').first()).toHaveValue('Beispiel Bau GmbH');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Haben Sie schon eine Betriebsnummer?');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Wie lautet die Betriebsnummer?');
  await expect(app.locator('.question input').first()).toHaveValue('');
  await expectQuiet(page, found);
});

// Audit 2026-12-23: a second touch joined the stroke of the first, so a resting palm put a zigzag
// into the signature that was sealed. The rule since: every pointer draws its own stroke, only a
// motionless touch beside a stroke is left out, and after a pen touches are ignored.
test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  /** The signature pad with touches played as they come from the screen, pointer capture included. */
  async function touchPad(page: Page) {
    const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
    await press(app, 'Weiter zum Abschluss');
    await press(app, CONFIRM_PERSON);
    const pad = app.locator('canvas.signature-pad');
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    if (!box) throw new Error('no signature pad');
    const at = (id: number, fx: number, fy: number) => ({
      id,
      x: box.x + box.width * fx,
      y: box.y + box.height * fy,
    });
    const screen = await page.context().newCDPSession(page);
    // touchStart and touchMove list every touch on the pad, touchEnd those that lift (none: all).
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
      touchPoints: ReturnType<typeof at>[],
    ) => screen.send('Input.dispatchTouchEvent', { type, touchPoints });
    const pen = (
      type: 'mousePressed' | 'mouseMoved' | 'mouseReleased',
      { x, y }: { x: number; y: number },
    ) =>
      screen.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: 1,
        pointerType: 'pen',
      });
    /** Whether anything is drawn in the strip from … to (shares of the width). */
    const drawn = (from: number, to: number) =>
      pad.evaluate(
        (canvas, [a, b]) => {
          const c = canvas as HTMLCanvasElement;
          const left = Math.round(c.width * a);
          const width = Math.round(c.width * (b - a));
          const data = c.getContext('2d')?.getImageData(left, 0, width, c.height).data;
          return data?.some((value, i) => i % 4 === 3 && value > 0) ?? false;
        },
        [from, to] as const,
      );
    /** Without a real click, which scrolls the page and moves the pad away from `at`. */
    const clear = () =>
      app
        .getByRole('button', { name: 'Unterschrift löschen' })
        .evaluate((button: HTMLElement) => button.click());
    const done = app.getByRole('button', { name: 'Unterschreiben und abschließen' });
    return { found, app, at, touch, pen, drawn, clear, done };
  }

  const ZIGZAG = [
    [0.05, 0.3],
    [0.12, 0.6],
    [0.2, 0.3],
    [0.3, 0.6],
    [0.4, 0.3],
  ] as const;

  test('two touches that draw at once each leave their own stroke', async ({ page }) => {
    const { found, at, touch, drawn, done } = await touchPad(page);
    const pair = (y: number, step: number) => [at(1, 0.05 + step, y), at(2, 0.6 + step, y)];
    await touch('touchStart', pair(0.3, 0));
    await touch('touchMove', pair(0.6, 0.1));
    await touch('touchMove', pair(0.3, 0.2));
    // One lifts, the other goes on.
    await touch('touchEnd', [at(2, 0.8, 0.3)]);
    await touch('touchMove', [at(1, 0.35, 0.6)]);
    await touch('touchEnd', []);

    await expect(done).toBeEnabled();
    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.3, 0.36)).toBe(true);
    // No line from one to the other.
    expect(await drawn(0.38, 0.57)).toBe(false);
    expect(await drawn(0.59, 0.64)).toBe(true);
    expect(await drawn(0.75, 0.81)).toBe(true);
    await expectQuiet(page, found);
  });

  for (const [when, lands, leaves] of [
    ['before the stroke and leaves before the finger moves', -1, 0],
    ['before the stroke and stays', -1, 9],
    ['as the finger lands and leaves at once', 0, 0],
    ['during the stroke and leaves first', 2, 3],
    ['during the stroke and stays', 2, 9],
  ] as const) {
    test(`a resting palm leaves nothing: it lands ${when}`, async ({ page }) => {
      const { found, app, at, touch, drawn, done } = await touchPad(page);
      const palm = at(2, 0.9, 0.9);
      if (lands < 0) await touch('touchStart', [palm]);
      for (const [i, [x, y]] of ZIGZAG.entries()) {
        const finger = at(1, x, y);
        const resting = lands < i && i <= leaves;
        await touch(i === 0 ? 'touchStart' : 'touchMove', resting ? [finger, palm] : [finger]);
        if (lands === i) await touch('touchStart', [finger, palm]);
        if (leaves === i) await touch('touchEnd', [palm]);
      }
      await touch('touchEnd', [at(1, 0.4, 0.3)]);
      if (leaves > 4) await touch('touchEnd', []);

      expect(await drawn(0.04, 0.09)).toBe(true);
      expect(await drawn(0.32, 0.41)).toBe(true);
      expect(await drawn(0.5, 1)).toBe(false);
      await done.click();
      await expect.poll(() => heading(app)).toBe('Beschäftigte Person: abgeschlossen');
      await expectQuiet(page, found);
    });
  }

  test('an i-dot beside a resting hand stays, the hand goes with the next stroke', async ({
    page,
  }) => {
    const { found, at, touch, drawn, done } = await touchPad(page);
    const palm = at(2, 0.9, 0.9);
    const dot = at(1, 0.5, 0.2);
    await touch('touchStart', [palm]);
    await touch('touchStart', [palm, dot]);
    await touch('touchEnd', [dot]);
    await expect(done).toBeEnabled();
    await touch('touchStart', [palm, at(1, 0.05, 0.3)]);
    for (const [x, y] of ZIGZAG.slice(1)) await touch('touchMove', [palm, at(1, x, y)]);
    await touch('touchEnd', []);

    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.32, 0.41)).toBe(true);
    expect(await drawn(0.48, 0.52)).toBe(true);
    expect(await drawn(0.6, 1)).toBe(false);
    await expectQuiet(page, found);
  });

  test('a hand that drifts leaves a line of its own, and clearing removes it', async ({ page }) => {
    const { found, at, touch, drawn, clear, done } = await touchPad(page);
    await touch('touchStart', [at(2, 0.9, 0.9)]);
    await touch('touchStart', [at(2, 0.9, 0.9), at(1, 0.05, 0.3)]);
    await touch('touchMove', [at(2, 0.8, 0.8), at(1, 0.4, 0.6)]);
    await touch('touchEnd', [at(1, 0.4, 0.6)]);
    expect(await drawn(0.04, 0.41)).toBe(true);
    expect(await drawn(0.45, 0.75)).toBe(false);
    expect(await drawn(0.79, 0.91)).toBe(true);

    // Cleared while the hand still lies there: nothing of it comes back.
    await clear();
    await touch('touchMove', [at(2, 0.7, 0.7)]);
    await touch('touchEnd', []);
    expect(await drawn(0, 1)).toBe(false);
    await expect(done).toBeDisabled();
    await expectQuiet(page, found);
  });

  test('a cancelled touch keeps what it drew, and the next one starts afresh', async ({ page }) => {
    const { found, at, touch, drawn, done } = await touchPad(page);
    await touch('touchStart', [at(1, 0.05, 0.3)]);
    await touch('touchMove', [at(1, 0.2, 0.6)]);
    await touch('touchCancel', []);
    await expect(done).toBeEnabled();
    await touch('touchStart', [at(1, 0.6, 0.3)]);
    await touch('touchMove', [at(1, 0.8, 0.6)]);
    await touch('touchEnd', []);

    expect(await drawn(0.04, 0.21)).toBe(true);
    expect(await drawn(0.25, 0.55)).toBe(false);
    expect(await drawn(0.59, 0.81)).toBe(true);
    await expectQuiet(page, found);
  });

  test('once a pen has touched the pad, the hand is ignored until it is cleared', async ({
    page,
  }) => {
    const { found, at, touch, pen, drawn, clear, done } = await touchPad(page);
    // The hand rests first and drifts while the pen draws.
    await touch('touchStart', [at(2, 0.9, 0.9)]);
    await pen('mousePressed', at(1, 0.05, 0.3));
    await pen('mouseMoved', at(1, 0.2, 0.6));
    await touch('touchMove', [at(2, 0.8, 0.8)]);
    await pen('mouseMoved', at(1, 0.4, 0.3));
    await pen('mouseReleased', at(1, 0.4, 0.3));
    await touch('touchEnd', []);
    // And again after the pen has lifted.
    await touch('touchStart', [at(2, 0.7, 0.9)]);
    await touch('touchMove', [at(2, 0.9, 0.7)]);
    await touch('touchEnd', []);

    await expect(done).toBeEnabled();
    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.32, 0.42)).toBe(true);
    expect(await drawn(0.5, 1)).toBe(false);

    await clear();
    await touch('touchStart', [at(1, 0.6, 0.3)]);
    await touch('touchMove', [at(1, 0.8, 0.6)]);
    await touch('touchEnd', []);
    expect(await drawn(0, 0.5)).toBe(false);
    expect(await drawn(0.59, 0.81)).toBe(true);
    await expectQuiet(page, found);
  });
});
