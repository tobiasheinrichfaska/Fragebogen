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
    'Alle nötigen Teile sind abgeschlossen. Erstellen Sie jetzt die PDF.',
  );
  await expect(app.locator('.nav button.primary')).toHaveText('PDF erstellen');
  await expect(app.getByRole('button', { name: 'Gerät weitergeben – zur Übersicht' })).toHaveCount(
    0,
  );

  // Chrome evaluation 2026-11-13, part 3: while the PDF is written the button is locked and says
  // so (B26); once made, the screen says it and „Zur Übersicht“ leads on (B11).
  const pdfButton = app.locator('.nav button', { hasText: /^PDF (erstellen|wird erstellt …)$/ });
  // However short the busy state is on this machine, an observer sees every state of the button.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { pdfStates: string[] }).pdfStates = seen;
    new MutationObserver(() => {
      for (const button of document.querySelectorAll('.nav button')) {
        if (button.textContent?.startsWith('PDF wird erstellt'))
          seen.push(`${button.textContent}|${(button as HTMLButtonElement).disabled}`);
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
    'Die PDF ist erstellt. Geben Sie sie weiter; danach können Sie den Fragebogen schließen.',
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
  await expect.poll(() => heading(app)).toBe('Wie lautet die Betriebsnummer?');
  await expect(app.locator('.question input').first()).toHaveValue(/^1234 ?5671$/);
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('In welchem Wirtschaftsbereich arbeitet die Person?');
  await expect(app.getByRole('radio', { name: 'Baugewerbe' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // A letter in the Betriebsnummer: that datum is refused with its reason.
  await page.goto(
    pathToFileURL(TEST_APP).href +
      fragment.replace('betriebsnummer=12345671', 'betriebsnummer=1234567X'),
  );
  await page.reload();
  await press(app, 'Ich bin: Arbeitgeber');
  await expect(
    app.locator('.banner-warning').filter({ hasText: 'Stammdaten aus Ihrem Lesezeichen' }),
  ).toContainText('Die Betriebsnummer hat genau 8 Ziffern.');
  await expect(app.locator('.question input').first()).toHaveValue('Beispiel Bau GmbH');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe('Wie lautet die Betriebsnummer?');
  await expect(app.locator('.question input').first()).toHaveValue('');
  await expectQuiet(page, found);
});

// Audit 2026-12-23: a second touch joined the stroke of the first, so a resting palm put a zigzag
// into the signature that was sealed. Ignoring every second touch then lost the whole signature
// when the palm came down first: the one that draws counts, not the one that touched first.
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
      type: 'touchStart' | 'touchMove' | 'touchEnd',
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
    const done = app.getByRole('button', { name: 'Unterschreiben und abschließen' });
    return { found, app, at, touch, pen, drawn, done };
  }

  test('a resting palm neither joins nor ends the stroke of the finger', async ({ page }) => {
    const { found, at, touch, drawn, done } = await touchPad(page);
    const palm = at(2, 0.9, 0.9);
    await touch('touchStart', [at(1, 0.05, 0.3)]);
    await touch('touchMove', [at(1, 0.1, 0.6)]);
    await touch('touchStart', [at(1, 0.1, 0.6), palm]);
    await touch('touchMove', [at(1, 0.2, 0.3), at(2, 0.88, 0.85)]);
    // The palm leaves first; the finger goes on.
    await touch('touchEnd', [at(2, 0.88, 0.85)]);
    await touch('touchMove', [at(1, 0.3, 0.6)]);
    await touch('touchMove', [at(1, 0.4, 0.3)]);
    await touch('touchEnd', []);

    await expect(done).toBeEnabled();
    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.32, 0.42)).toBe(true);
    expect(await drawn(0.5, 1)).toBe(false);
    await expectQuiet(page, found);
  });

  test('a palm that touches the pad first does not keep the finger from signing', async ({
    page,
  }) => {
    const { found, app, at, touch, drawn, done } = await touchPad(page);
    const palm = at(2, 0.9, 0.9);
    await touch('touchStart', [palm]);
    for (const left of [0.05, 0.35]) {
      await touch('touchStart', [palm, at(1, left, 0.3)]);
      for (const [dx, y] of [
        [0.05, 0.6],
        [0.1, 0.3],
        [0.15, 0.6],
        [0.2, 0.3],
      ] as const) {
        await touch('touchMove', [palm, at(1, left + dx, y)]);
      }
      await touch('touchEnd', [at(1, left + 0.2, 0.3)]);
    }
    await touch('touchEnd', []);

    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.2, 0.26)).toBe(true);
    expect(await drawn(0.27, 0.33)).toBe(false);
    expect(await drawn(0.34, 0.39)).toBe(true);
    expect(await drawn(0.5, 0.56)).toBe(true);
    expect(await drawn(0.6, 1)).toBe(false);
    await done.click();
    await expect.poll(() => heading(app)).toBe('Beschäftigte Person: abgeschlossen');
    await expectQuiet(page, found);
  });

  test('a palm that lands before the finger has moved does not take its stroke', async ({
    page,
  }) => {
    const { found, at, touch, drawn, done } = await touchPad(page);
    const palm = at(2, 0.9, 0.9);
    await touch('touchStart', [at(1, 0.05, 0.3)]);
    await touch('touchStart', [at(1, 0.05, 0.3), palm]);
    await touch('touchMove', [at(1, 0.2, 0.6), palm]);
    await touch('touchMove', [at(1, 0.4, 0.3), palm]);
    await touch('touchEnd', [at(1, 0.4, 0.3)]);
    await touch('touchEnd', []);

    await expect(done).toBeEnabled();
    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.32, 0.42)).toBe(true);
    expect(await drawn(0.5, 1)).toBe(false);
    await expectQuiet(page, found);
  });

  test('a palm that leaves before the finger has moved hands the stroke over', async ({ page }) => {
    const { found, at, touch, drawn, done } = await touchPad(page);
    const palm = at(2, 0.9, 0.9);
    await touch('touchStart', [palm]);
    await touch('touchStart', [palm, at(1, 0.05, 0.3)]);
    await touch('touchEnd', [palm]);
    await touch('touchMove', [at(1, 0.2, 0.6)]);
    await touch('touchMove', [at(1, 0.4, 0.3)]);
    await touch('touchEnd', []);

    await expect(done).toBeEnabled();
    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.32, 0.42)).toBe(true);
    expect(await drawn(0.5, 1)).toBe(false);
    await expectQuiet(page, found);
  });

  test('a pen draws at once although the palm lies on the pad', async ({ page }) => {
    const { found, at, touch, pen, drawn, done } = await touchPad(page);
    await touch('touchStart', [at(2, 0.9, 0.9)]);
    await pen('mousePressed', at(1, 0.05, 0.3));
    await pen('mouseMoved', at(1, 0.2, 0.6));
    await touch('touchMove', [at(2, 0.8, 0.8)]);
    await pen('mouseMoved', at(1, 0.4, 0.3));
    await pen('mouseReleased', at(1, 0.4, 0.3));
    await touch('touchEnd', []);

    await expect(done).toBeEnabled();
    expect(await drawn(0.04, 0.09)).toBe(true);
    expect(await drawn(0.32, 0.42)).toBe(true);
    expect(await drawn(0.5, 1)).toBe(false);
    await expectQuiet(page, found);
  });

  // Audit 2026-12-23: a hand that settles slides some pixels, on a narrow phone far more than a dot
  // of the signature's box: the palm then drew and every stroke of the finger was lost.
  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    const shifted = <T extends { x: number }>(point: T, px: number): T => ({
      ...point,
      x: point.x + px,
    });

    for (const slide of [5, 10]) {
      test(`a palm that slides ${slide} px does not keep the finger from signing`, async ({
        page,
      }) => {
        const { found, at, touch, drawn, done } = await touchPad(page);
        const palm = at(2, 0.8, 0.8);
        const [slid, settled] = [shifted(palm, slide), shifted(palm, slide + slide / 2)];
        await touch('touchStart', [palm]);
        await touch('touchMove', [slid]);
        await touch('touchStart', [slid, at(1, 0.05, 0.3)]);
        await touch('touchMove', [settled, at(1, 0.05, 0.3)]);
        for (const [x, y] of [
          [0.15, 0.6],
          [0.25, 0.3],
          [0.4, 0.6],
        ] as const) {
          await touch('touchMove', [settled, at(1, x, y)]);
        }
        await touch('touchEnd', [at(1, 0.4, 0.6)]);
        // The next stroke, the palm still lying there and moving a little.
        await touch('touchStart', [settled, at(1, 0.45, 0.3)]);
        await touch('touchMove', [slid, at(1, 0.45, 0.3)]);
        await touch('touchMove', [slid, at(1, 0.6, 0.6)]);
        await touch('touchEnd', []);

        await expect(done).toBeEnabled();
        expect(await drawn(0.04, 0.09)).toBe(true);
        expect(await drawn(0.32, 0.41)).toBe(true);
        expect(await drawn(0.44, 0.5)).toBe(true);
        expect(await drawn(0.55, 0.61)).toBe(true);
        expect(await drawn(0.7, 1)).toBe(false);
        await expectQuiet(page, found);
      });
    }

    test('a palm that lands second and slides first gives the stroke back', async ({ page }) => {
      const { found, at, touch, drawn, done } = await touchPad(page);
      const palm = at(2, 0.8, 0.8);
      const slid = shifted(palm, 6);
      await touch('touchStart', [at(1, 0.05, 0.3)]);
      await touch('touchStart', [at(1, 0.05, 0.3), palm]);
      await touch('touchMove', [at(1, 0.05, 0.3), slid]);
      await touch('touchMove', [at(1, 0.2, 0.6), slid]);
      await touch('touchMove', [at(1, 0.4, 0.3), slid]);
      await touch('touchEnd', []);

      await expect(done).toBeEnabled();
      expect(await drawn(0.04, 0.09)).toBe(true);
      expect(await drawn(0.32, 0.41)).toBe(true);
      expect(await drawn(0.7, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    test('a short stroke stays when a palm lies beside it', async ({ page }) => {
      const { found, at, touch, drawn } = await touchPad(page);
      const palm = at(2, 0.8, 0.8);
      const comma = at(1, 0.1, 0.5);
      await touch('touchStart', [comma]);
      await touch('touchMove', [shifted(comma, 8)]);
      await touch('touchStart', [shifted(comma, 8), palm]);
      await touch('touchEnd', [shifted(comma, 8)]);
      await touch('touchMove', [shifted(palm, 6)]);
      // A dot of the finger beside the resting palm.
      await touch('touchStart', [shifted(palm, 6), at(1, 0.4, 0.5)]);
      await touch('touchEnd', [at(1, 0.4, 0.5)]);
      await touch('touchEnd', []);

      expect(await drawn(0.09, 0.14)).toBe(true);
      expect(await drawn(0.38, 0.42)).toBe(true);
      expect(await drawn(0.7, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    // Audit 2026-12-23: the way a palm drifted between two strokes counted against the second one.
    test('a palm that keeps drifting does not take the next stroke', async ({ page }) => {
      const { found, at, touch, drawn, done } = await touchPad(page);
      const comma = at(1, 0.1, 0.5);
      const palm = at(2, 0.8, 0.8);
      await touch('touchStart', [comma]);
      await touch('touchMove', [shifted(comma, 6)]);
      await touch('touchStart', [shifted(comma, 6), palm]);
      await touch('touchMove', [shifted(comma, 12), palm]);
      await touch('touchEnd', [shifted(comma, 12)]);
      // Further than a hand that settles (20 px): the pause alone made it the one that draws.
      for (let px = 2; px <= 30; px += 2) await touch('touchMove', [shifted(palm, px)]);
      const next = at(1, 0.4, 0.3);
      await touch('touchStart', [shifted(palm, 30), next]);
      for (let step = 1; step <= 35; step++) {
        const y = next.y + (step % 10 < 5 ? step % 5 : 5 - (step % 5)) * 4;
        await touch('touchMove', [
          shifted(palm, 30 + Math.min(step, 6) * 2),
          { ...shifted(next, step * 2), y },
        ]);
      }
      await touch('touchEnd', []);

      await expect(done).toBeEnabled();
      expect(await drawn(0.09, 0.14)).toBe(true);
      expect(await drawn(0.39, 0.45)).toBe(true);
      expect(await drawn(0.54, 0.61)).toBe(true);
      expect(await drawn(0.7, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    // Audit 2026-12-23: what the finger did while the hand already lay there was dropped, and the
    // hand's own dot or line went into the signature instead.
    for (const [what, slide, way] of [
      ['a dot', 0, 0],
      ['a short stroke', 10, 14],
    ] as const) {
      test(`${what} of the finger counts, not the hand that already rests`, async ({ page }) => {
        const { found, at, touch, drawn } = await touchPad(page);
        const palm = at(2, 0.8, 0.8);
        const finger = at(1, 0.4, 0.2);
        await touch('touchStart', [palm]);
        if (slide > 0) await touch('touchMove', [shifted(palm, slide)]);
        // Twice, like the dots of an umlaut.
        for (const start of [finger, shifted(finger, 40)]) {
          await touch('touchStart', [shifted(palm, slide), start]);
          if (way > 0) await touch('touchMove', [shifted(palm, slide), shifted(start, way)]);
          await touch('touchEnd', [shifted(start, way)]);
        }
        await touch('touchEnd', []);

        expect(await drawn(0.38, 0.45)).toBe(true);
        expect(await drawn(0.5, 0.57)).toBe(true);
        expect(await drawn(0.7, 1)).toBe(false);
        await expectQuiet(page, found);
      });
    }

    test('a dot and the stroke after it both stay beside a resting hand', async ({ page }) => {
      const { found, at, touch, drawn, done } = await touchPad(page);
      const palm = at(2, 0.8, 0.8);
      await touch('touchStart', [palm]);
      await touch('touchStart', [palm, at(1, 0.4, 0.2)]);
      await touch('touchEnd', [at(1, 0.4, 0.2)]);
      await touch('touchStart', [palm, at(1, 0.05, 0.3)]);
      await touch('touchMove', [palm, at(1, 0.07, 0.4)]);
      await touch('touchMove', [palm, at(1, 0.3, 0.6)]);
      await touch('touchEnd', []);

      await expect(done).toBeEnabled();
      expect(await drawn(0.04, 0.09)).toBe(true);
      expect(await drawn(0.38, 0.42)).toBe(true);
      expect(await drawn(0.7, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    // Audit 2026-12-23: of a hand that lies there with two contacts, the one that lifts first counted
    // as a dot of the finger.
    test('a hand with two contacts leaves no dot when one of them lifts', async ({ page }) => {
      const { found, at, touch, drawn, done } = await touchPad(page);
      const heel = at(2, 0.85, 0.85);
      const edge = at(3, 0.7, 0.8);
      await touch('touchStart', [heel]);
      await touch('touchStart', [heel, edge]);
      await touch('touchEnd', [edge]);
      await touch('touchStart', [heel, at(1, 0.05, 0.3)]);
      await touch('touchMove', [heel, at(1, 0.07, 0.4)]);
      await touch('touchMove', [heel, at(1, 0.3, 0.6)]);
      await touch('touchEnd', []);

      await expect(done).toBeEnabled();
      expect(await drawn(0.04, 0.09)).toBe(true);
      expect(await drawn(0.25, 0.31)).toBe(true);
      expect(await drawn(0.6, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    // Audit 2026-12-23: the palm's dot took the place of a comma or a t-bar drawn meanwhile.
    test('a palm that brushes the pad during a short stroke does not replace it', async ({
      page,
    }) => {
      const { found, at, touch, drawn } = await touchPad(page);
      const palm = at(2, 0.8, 0.8);
      const comma = at(1, 0.1, 0.3);
      await touch('touchStart', [comma]);
      for (const px of [5, 10, 15]) await touch('touchMove', [shifted(comma, px)]);
      await touch('touchStart', [shifted(comma, 15), palm]);
      await touch('touchEnd', [palm]);
      await touch('touchMove', [shifted(comma, 17)]);
      await touch('touchEnd', []);

      expect(await drawn(0.09, 0.15)).toBe(true);
      expect(await drawn(0.7, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    test('a palm that slid and leaves before the finger moves does not cost its stroke', async ({
      page,
    }) => {
      const { found, at, touch, drawn } = await touchPad(page);
      const palm = at(2, 0.8, 0.8);
      const slid = shifted(palm, 10);
      await touch('touchStart', [palm]);
      await touch('touchMove', [slid]);
      await touch('touchStart', [slid, at(1, 0.05, 0.3)]);
      await touch('touchEnd', [slid]);
      await touch('touchMove', [at(1, 0.2, 0.6)]);
      await touch('touchMove', [at(1, 0.4, 0.3)]);
      await touch('touchEnd', []);

      expect(await drawn(0.04, 0.09)).toBe(true);
      expect(await drawn(0.32, 0.41)).toBe(true);
      expect(await drawn(0.7, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    // Audit 2026-12-23: a hand that slid a little as it settled counted as the stroke, and the dots
    // the finger set beside it went; so it is when the hand still moves a little between them.
    for (const [dots, wobble] of [
      [1, 0],
      [2, 0],
      [2, 2],
    ] as const) {
      test(`dots of the finger stay beside a hand that slid (${dots}, then ${wobble} px)`, async ({
        page,
      }) => {
        const { found, at, touch, drawn } = await touchPad(page);
        const palm = at(2, 0.8, 0.8);
        let rests = shifted(palm, 10);
        await touch('touchStart', [palm]);
        await touch('touchMove', [rests]);
        for (let i = 0; i < dots; i++) {
          const dot = shifted(at(1, 0.4, 0.2), i * 40);
          await touch('touchStart', [rests, dot]);
          await touch('touchEnd', [dot]);
          if (wobble === 0) continue;
          rests = shifted(rests, wobble);
          await touch('touchMove', [rests]);
        }
        await touch('touchEnd', []);

        expect(await drawn(0.38, 0.42)).toBe(true);
        expect(await drawn(0.5, 0.55)).toBe(dots > 1);
        expect(await drawn(0.7, 1)).toBe(false);
        await expectQuiet(page, found);
      });
    }

    test('a palm that brushes the pad with two contacts does not replace a short stroke', async ({
      page,
    }) => {
      const { found, at, touch, drawn } = await touchPad(page);
      const comma = at(1, 0.1, 0.3);
      const drawing = shifted(comma, 15);
      const [heel, edge] = [at(2, 0.85, 0.85), at(3, 0.7, 0.8)];
      await touch('touchStart', [comma]);
      for (const px of [5, 10, 15]) await touch('touchMove', [shifted(comma, px)]);
      await touch('touchStart', [drawing, heel]);
      await touch('touchStart', [drawing, heel, edge]);
      await touch('touchEnd', [heel]);
      await touch('touchEnd', [edge]);
      await touch('touchMove', [shifted(comma, 17)]);
      await touch('touchEnd', []);

      expect(await drawn(0.09, 0.15)).toBe(true);
      expect(await drawn(0.6, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    // Audit 2026-12-23: compared with the start of the next stroke, dots in the middle of the name
    // lay nearer to the hand and went as soon as the line under the name began at its left.
    test('dots in the middle stay when the line under the name starts at the left', async ({
      page,
    }) => {
      const { found, at, touch, drawn, done } = await touchPad(page);
      const palm = at(2, 0.62, 0.85);
      await touch('touchStart', [palm]);
      for (const x of [0.4, 0.47]) {
        await touch('touchStart', [palm, at(1, x, 0.2)]);
        await touch('touchEnd', [at(1, x, 0.2)]);
      }
      await touch('touchStart', [palm, at(1, 0.05, 0.7)]);
      for (const x of [0.08, 0.12, 0.2, 0.3]) await touch('touchMove', [palm, at(1, x, 0.7)]);
      await touch('touchEnd', []);

      await expect(done).toBeEnabled();
      expect(await drawn(0.04, 0.09)).toBe(true);
      expect(await drawn(0.38, 0.42)).toBe(true);
      expect(await drawn(0.45, 0.49)).toBe(true);
      expect(await drawn(0.55, 1)).toBe(false);
      await expectQuiet(page, found);
    });

    // Audit 2026-12-23: a finger's stroke of up to 80 px was lost here and the palm's line kept.
    for (const way of [30, 60]) {
      test(`a palm that slid and leaves gives way to a stroke of ${way} px`, async ({ page }) => {
        const { found, at, touch, drawn } = await touchPad(page);
        const palm = at(2, 0.8, 0.8);
        const slid = shifted(palm, 10);
        const finger = at(1, 0.1, 0.3);
        await touch('touchStart', [palm]);
        await touch('touchMove', [slid]);
        await touch('touchStart', [slid, finger]);
        await touch('touchEnd', [slid]);
        for (let px = 10; px <= way; px += 10) await touch('touchMove', [shifted(finger, px)]);
        await touch('touchEnd', []);

        expect(await drawn(0.09, 0.12)).toBe(true);
        expect(await drawn(0.12, 0.2)).toBe(true);
        expect(await drawn(0.7, 1)).toBe(false);
        await expectQuiet(page, found);
      });
    }

    test('a palm that only taps before the finger moves leaves no dot', async ({ page }) => {
      const { found, at, touch, drawn, done } = await touchPad(page);
      const palm = at(2, 0.8, 0.8);
      await touch('touchStart', [at(1, 0.05, 0.3)]);
      await touch('touchStart', [at(1, 0.05, 0.3), palm]);
      await touch('touchEnd', [palm]);
      await touch('touchMove', [at(1, 0.2, 0.6)]);
      await touch('touchMove', [at(1, 0.4, 0.3)]);
      await touch('touchEnd', []);

      await expect(done).toBeEnabled();
      expect(await drawn(0.04, 0.09)).toBe(true);
      expect(await drawn(0.32, 0.41)).toBe(true);
      expect(await drawn(0.7, 1)).toBe(false);
      await expectQuiet(page, found);
    });
  });
});
