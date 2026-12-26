// „So läuft es ab“, „Was jetzt zu tun ist“ and the text for the message (Tobias 2026-12-26), as the
// people see them: the employer at one device, the person at another. The rules themselves and every
// form: tests/forms/flowGuide.test.ts; a link straight into a part: 12_sepa_mandat.spec.ts (MT-124).
import { expect, test } from '@playwright/test';
import {
  expectQuiet,
  heading,
  openHosted,
  openTestApp,
  press,
  requestLink,
  sign,
  TEST_APP,
  toOverview,
} from '../app';

const STEPS = [
  // The person first (Tobias 2026-12-26).
  'Beschäftigte Person: Teil ausfüllen und unterschreiben. jetzt dran',
  'Nur wenn nötig: Gesetzliche Vertretung, Zweite gesetzliche Vertretung.',
  'Arbeitgeber: Teil ausfüllen und abschließen.',
  // Opened from a file the app offers a link only where the build knows its address.
  /^Arbeitgeber: Fertigen Fragebogen \(PDF(?: oder Link)?\) schicken an: Lohnabrechnende Stelle\.$/,
];

test('the overview shows the way through the stations and marks the present one', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page);
  await app
    .getByRole('button', { name: 'Personalfragebogen: Angaben für die Sofortmeldung' })
    .click();
  await expect(app.getByRole('heading', { name: 'So läuft es ab' })).toBeVisible();
  const steps = app.locator('.guide-steps li');
  await expect(steps).toHaveText(STEPS);
  await expect(app.locator('.guide-steps [aria-current=step]')).toHaveCount(1);
  await expect(app.locator('.guide')).toContainText('Die App verschickt nichts.');

  // With the employer's part done the person is next.
  await page.goto(page.url().split('?')[0] + '?startpunkt=sofortmeldung-arbeitgeber-abgeschlossen');
  await expect(steps.nth(0)).toContainText('erledigt');
  await expect(steps.nth(1)).toContainText('jetzt dran');
  await expectQuiet(page, found);
});

test('at the employer’s device: hand it on, then send the finished PDF to the payroll office', async ({
  page,
}) => {
  const { found, app } = await openTestApp(page, 'sofortmeldung-zum-unterschreiben');
  await press(app, 'Weiter zum Abschluss');
  await app.locator('label.confirm input').check();
  await sign(page);
  await press(app, 'Unterschreiben und abschließen');
  await expect.poll(() => heading(app)).toBe('Beschäftigte Person: abgeschlossen');
  const now = app.locator('.what-now');
  await expect(now).toContainText('Was jetzt zu tun ist');
  await expect(now).toContainText(
    /Arbeitgeber: Schicken Sie selbst die PDF( oder den Link unten)? an: Lohnabrechnende Stelle\./,
  );
  await toOverview(app);
  await expect(app.locator('.guide-steps [aria-current=step]')).toHaveText(
    /^Arbeitgeber: Fertigen Fragebogen \(PDF(?: oder Link)?\) schicken an: Lohnabrechnende Stelle\. jetzt dran$/,
  );
  await expectQuiet(page, found);
});

test('at the person’s own device: back to the employer, with a text for the message', async ({
  page,
  browser,
}) => {
  const { app, quiet } = await openHosted(
    page,
    TEST_APP,
    '/?startpunkt=sofortmeldung-arbeitgeber-abgeschlossen',
  );
  await requestLink(app);
  const link = await app.getByLabel('Link zur Weitergabe').inputValue();
  const message = app.locator('.pass-on-message');
  await message.locator('summary').click();
  const text = message.getByRole('textbox');
  await expect(text).toHaveValue(/Als Nächstes ist dran: Beschäftigte Person\./);
  await expect(text).toHaveValue(/öffnen Sie https:\/\/fragebogen\.test\/ und wählen dort/);
  // No answer and no name of the questionnaire.
  await expect(text).not.toHaveValue(/Beispiel Bau|Musterfrau|weitergabe=/);
  await quiet();

  const other = await browser.newContext();
  const device = await other.newPage();
  const there = await openHosted(device, TEST_APP, link);
  const main = device.locator('main');
  await expect(main.locator('.guide-steps li').nth(1)).toContainText('jetzt dran');
  await expect(main.locator('.pass-on-message summary')).toHaveText(
    'Text für Ihre Nachricht an: Beschäftigte Person',
  );
  await there.quiet();
  await other.close();
});
