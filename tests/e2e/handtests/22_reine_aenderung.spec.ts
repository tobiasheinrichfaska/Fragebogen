// Personalfragebogen 1.8.0 in the running app (Tobias 2027-01-01): at a mere change the employer enters the
// Versicherungsnummer, the person confirms the birth date read from it and is asked only for what
// changed; the employer pays in cash, so nobody asks for an account. Fictitious data only. Which answers
// lead to which question or hint: tests/faelle/personalfragebogen/reine-aenderung.json.
import { expect, test } from '@playwright/test';
import {
  answerUntil,
  expectQuiet,
  formFields,
  heading,
  openTestApp,
  press,
  toOverview,
} from '../app';

const FIELDS = formFields('personalfragebogen', true);
const FORM = 'Personalfragebogen: Angaben für die Lohnabrechnung';
const question = (id: string) => {
  const field = FIELDS.find((one) => one.id === id);
  if (!field) throw new Error(`no field ${id}`);
  return field.question ?? field.label;
};
const EMPLOYER: Readonly<Record<string, string>> = {
  agFirma: 'Beispiel Bau GmbH',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agAnlass: 'aenderung',
  agVersicherungsnummer: '65 170590 M 520',
  agAenderungWas: 'mehr Stunden',
  agBeschaeftigungsbeginn: '01.02.2027',
  agVertragsbeginnAbweichend: 'Nein',
  agFrueherBeschaeftigt: 'Nein',
  agErsteintritt: '01.01.2024',
  agArbeitsortBundesland: 'BW',
  agAuszahlung: 'bar',
  agHeimarbeit: 'Nein',
  agSonderstatus: 'keiner',
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: '2.500,00',
  agUeberJaeg: 'Nein',
  agBeschaeftigungsart: 'svpflichtig',
  agTaetigkeit: 'Verkauf',
  agBeziehung: 'keine',
  agArbeitnehmerueberlassung: 'Nein',
  agBefristet: 'Nein',
  agArbeitszeitform: 'teilzeit',
  agArbeitszeitmodell: 'wechselnd',
  agWochenstunden: '18',
  agArbeitstageProWoche: '3',
  agWertguthaben: 'Nein',
  agUrlaubstage: '20',
  agUrlaubBezug: 'tage5',
  agVwl: 'Nein',
  agBav: 'keine',
  agSchwerbehinderung: 'nein',
};

test('a mere change: the number from the employer, the birth date confirmed, only what changed asked', async ({
  page,
}) => {
  test.slow();
  await page.clock.setFixedTime(new Date('2027-01-05T10:00:00+01:00'));
  const { found, app } = await openTestApp(page);
  await app.getByRole('button', { name: FORM, exact: true }).click();
  await press(app, 'Ich bin: Arbeitgeber');
  await answerUntil(app, FIELDS, EMPLOYER);
  await press(app, 'Weiter zum Abschluss');
  await press(app, 'Ich bestätige die Angaben des Arbeitgebers.');
  await press(app, 'Ohne Unterschrift abschließen');
  await press(app, 'Abschließen');
  await toOverview(app);
  await press(app, 'Ich bin: Beschäftigte Person');

  await answerUntil(app, FIELDS, { familienname: 'Musterfrau', vorname: 'Erika' }, 'geaendert');
  await expect.poll(() => heading(app)).toBe(question('geaendert'));
  await app.getByLabel('meine Anschrift', { exact: true }).check();
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe(question('geburtsdatum'));
  await expect(app.locator('.question input').first()).toHaveValue('17.05.1990');
  await expect(app).toContainText('Vorschlag aus der Versicherungsnummer – bitte prüfen.');
  await press(app, 'Weiter');
  await expect.poll(() => heading(app)).toBe(question('anschriftAusland'));
  await expect(app).toContainText('Vorbelegt – bitte prüfen.');
  await answerUntil(
    app,
    FIELDS,
    {
      anschriftAusland: 'Nein',
      strassenname: 'Musterweg',
      hausnummer: '1',
      postleitzahl: '12345',
      wohnort: 'Musterstadt',
    },
    'status',
  );
  await expect.poll(() => heading(app)).toBe(question('status'));
  await app.getByRole('button', { name: /^Zur Zusammenfassung/ }).click();
  await expect.poll(() => heading(app)).toBe('Zusammenfassung');
  const rows = app.locator('.summary-row');
  await expect(rows.filter({ hasText: 'Bei der Person geändert' })).toContainText(
    'meine Anschrift',
  );
  for (const gone of ['Geburtsort', 'IBAN', 'Höchster Schulabschluss', 'Geschlecht'])
    await expect(rows.filter({ hasText: gone })).toHaveCount(0);
  await expect(app).not.toContainText('Verworfene Angaben');
  await expectQuiet(page, found);
});
