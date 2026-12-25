// The surface on small screens, measured instead of looked at (2026-12-25): every step of every form
// and draft, every kind of screen, the dialogs and messages at 320 px (a small or zoomed phone) and
// 390 px (a usual one), with the longest answers, file names and German words. The rules and how they
// are measured: layoutNet.ts; the forms with every question open at once: layoutForms.ts. What they
// demand comes from outside the app: WCAG 2.2 (1.4.10 Reflow — no sideways scrolling at 320 px, 2.4.11
// Focus Not Obscured, 3.3.1 Error Identification) and the promises of CLAUDE.md about the buttons.
//   npx playwright test netzOberflaeche --project=chromium      about a minute and a half
//   NETZ=weit …                                                 every published version as well
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { compareVersions, type RegisteredForm } from '../../src/logic/formRegistry';
import { lockedTransferFragment, TRANSFER_LOCK } from '../../src/logic/transferLink';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  formVersion,
  newestPublished,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { completeForm, layoutForm } from '../support/layoutForms';
import { APP, openApp, openHosted, openTestApp, ORIGIN, press, protect } from './app';
import { ACCESS_NOTICE } from './guards';
import { installLayoutNet } from './layoutNet';

test.describe.configure({ mode: 'parallel' });
// A trace of these long pages would take longer than the measuring; the findings say where.
test.use({ trace: 'off', actionTimeout: 15_000 });
test.setTimeout(60_000);
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough; the net compares no pictures');
});

const WIDE = process.env.NETZ === 'weit';
/** Without the bars of the browser a phone shows about this much of a page. */
const SCREENS = [
  { width: 320, height: 568 },
  { width: 390, height: 664 },
  ...(WIDE ? [{ width: 360, height: 600 }] : []),
];

const FORMS: RegisteredForm[] = [FORMS_DIR, DRAFTS_DIR]
  .flatMap((dir) => definitionFiles(dir).filter((f) => f.file.endsWith('.json')))
  .map((f) => registeredFrom(readJson(f.path)));
const nameOf = ({ definition }: RegisteredForm) => `${definition.id} ${definition.version}`;
const isNewest = (form: RegisteredForm, among: readonly RegisteredForm[]) =>
  among.every(
    ({ definition: { id, version } }) =>
      id !== form.definition.id || compareVersions(version, form.definition.version) <= 0,
  );
const PUBLISHED = FORMS.filter(({ definition: { id, version } }) =>
  definitionFiles(FORMS_DIR).some((f) => f.folder === id && f.file === `${version}.json`),
);
/**
 * The newest of every form, a draft where there is one, at 320 px; at 390 px the newest published
 * ones, so both are seen without walking nearly the same questions twice at each width.
 */
const walkedAt = (width: number): RegisteredForm[] => {
  if (WIDE) return FORMS;
  const only = FORMS.filter(
    (f) => isNewest(f, FORMS) && !PUBLISHED.some((p) => p.definition.id === f.definition.id),
  );
  return width === 320
    ? FORMS.filter((f) => isNewest(f, FORMS))
    : [...PUBLISHED.filter((f) => isNewest(f, PUBLISHED)), ...only];
};

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
/** As a scanner or a mail program names files: one long word. */
const FILE =
  'Personalfragebogen_Schmidt_Mueller_Luedenscheidt_Annegret_Eintritt_2026_11_01_Endfassung_neu';
const LONG_WORD =
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft';
const json = (name: string, text: string) => ({
  name: `${name}.json`,
  mimeType: 'application/json',
  buffer: Buffer.from(text),
});

/** What the net found on the screens of one test; the test ends with an empty list or fails. */
class Findings {
  readonly lines: string[] = [];
  constructor(
    private readonly page: Page,
    private readonly width: number,
  ) {}
  add(screen: string, found: readonly string[]): void {
    this.lines.push(...found.map((line) => `${String(this.width)} px, ${screen} – ${line}`));
  }
  /**
   * Measures the screen as it is. `focus`: something has the focus — `seen` after a new screen, also
   * in sight (WCAG 2.4.11), `held` after a click whose message, brought into sight, stands elsewhere.
   */
  async look(screen: string, { focus }: { focus?: 'seen' | 'held' } = {}): Promise<void> {
    const found = await this.page.evaluate(
      (wanted) => [
        // First, as the person sees it: the measuring scrolls.
        ...(wanted === undefined ? [] : window.layoutNet.focus(wanted === 'seen')),
        ...window.layoutNet.check(),
      ],
      focus,
    );
    this.add(screen, found);
  }
  /** One line per kind of finding, with the first screen it was seen on and how many more. */
  none(): void {
    const kinds = new Map<string, Set<string>>();
    for (const line of this.lines) {
      const [, found = line] = line.split(' – ', 2);
      const kind = /^(focus|reach)/.test(found)
        ? found.replace(/„[^“]*“|\[.*\]$/g, '')
        : found.replace(/\[.*\]$/, '');
      kinds.set(kind, (kinds.get(kind) ?? new Set()).add(line));
    }
    const summary = [...kinds.values()].map((lines) => {
      const [first = ''] = lines;
      return lines.size === 1 ? first : `${first} – and ${String(lines.size - 1)} more like it`;
    });
    expect(summary).toEqual([]);
  }
}

async function start(page: Page, screen: (typeof SCREENS)[number], root = '#root') {
  await page.setViewportSize(screen);
  await page.addInitScript(installLayoutNet, root);
  return new Findings(page, screen.width);
}

/** What a click led to: its message is on the screen without scrolling. */
const inSight = (message: Locator) =>
  expect(message, 'the message in sight').toBeInViewport({ ratio: 0.5 });

/** A phone hands files over by „Teilen“ and „Speichern“ in the message (tests/e2e/share.spec.ts). */
async function asPhone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query === '(pointer: coarse)'
        ? ({ ...real(query), matches: true, media: query } as MediaQueryList)
        : real(query);
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: () => Promise.resolve(),
    });
  });
}

const fileInput = (app: Locator) => app.locator('input[type=file]').first();
const card = (app: Locator, heading: string | RegExp) =>
  app.locator('.card').filter({ has: app.page().getByRole('heading', { name: heading }) });

for (const screen of SCREENS) {
  test.describe(`${String(screen.width)} px`, () => {
    // Every question once, answered as long as possible, back and forth, refusing an input at each;
    // then every part signed: summary, signature, done screen and overview of every role.
    for (const source of walkedAt(screen.width)) {
      test(`Formular ${nameOf(source)}`, async ({ page }) => {
        const form = layoutForm(source, ID);
        const net = await start(page, screen);
        const { app } = await openApp(page);
        await fileInput(app).setInputFiles(json(FILE, form.file));
        const overview = app.getByRole('heading', { name: 'Wer füllt jetzt aus?' });
        await expect(overview).toBeVisible();
        await net.look('Übersicht');
        for (const role of form.roles) {
          await app
            .locator('.role')
            .filter({ has: page.getByText(role.label, { exact: true }) })
            .getByRole('button', { name: 'Weitermachen' })
            .click();
          await net.look(`Zusammenfassung ${role.id}`, { focus: 'seen' });
          const walked = await page.evaluate(
            (inputs) => window.layoutNet.walk(inputs),
            form.inputs,
          );
          net.add(role.id, walked.findings);
          expect(walked.seen, `steps of ${role.id}`).toHaveLength(role.steps.length - 1);

          const change = app.getByRole('button', { name: 'ändern', exact: true });
          if ((await change.count()) > 0) {
            await change.last().click();
            await net.look(`Ändern ${role.id}`, { focus: 'seen' });
            await press(app, 'Zurück zur Zusammenfassung');
          }
          await press(app, 'Weiter zum Abschluss');
          await net.look(`Abschluss ${role.id}`, { focus: 'seen' });
          await app.locator('label.confirm input').check();
          const typed = app.getByRole('radio', { name: 'Namen tippen' });
          if ((await typed.count()) > 0) {
            await typed.click();
            await app.getByLabel('Ihr vollständiger Name').fill('-');
            await press(app, 'Unterschreiben und abschließen');
            await inSight(app.locator('.card .banner-error'));
            await net.look(`Unterschrift abgelehnt ${role.id}`, { focus: 'seen' });
            await app.getByLabel('Ihr vollständiger Name').fill('Annegret Schmidt-Müller');
          }
          await app.locator('.nav .primary').click();
          await expect(app.getByRole('heading', { name: /: abgeschlossen$/ })).toBeVisible();
          await net.look(`Abgeschlossen ${role.id}`, { focus: 'seen' });
          await app.getByRole('button', { name: /zur Übersicht$/i }).click();
          await expect(overview).toBeVisible();
          await net.look(`Übersicht nach ${role.id}`, { focus: 'seen' });
        }
        net.none();
      });
    }

    // Nothing answered yet: every answer and every confirmation is listed as missing.
    test('Leere Zusammenfassungen aller Formulare', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openApp(page);
      const overview = app.getByRole('heading', { name: 'Wer füllt jetzt aus?' });
      for (const source of FORMS.filter((f) => isNewest(f, FORMS))) {
        const form = layoutForm(source, ID, { empty: true });
        await fileInput(app).setInputFiles(json(FILE, form.file));
        await expect(overview).toBeVisible();
        for (const role of form.roles) {
          await app
            .locator('.role')
            .filter({ has: page.getByText(role.label, { exact: true }) })
            .getByRole('button', { name: 'Weitermachen' })
            .click();
          await app
            .getByRole('button', { name: /^Zur Zusammenfassung/ })
            .last()
            .click();
          await net.look(`${nameOf(source)}, ${role.id}, leer`, { focus: 'seen' });
          await app.getByRole('button', { name: 'Unterbrechen' }).click();
        }
        await app.getByRole('button', { name: 'Fragebogen schließen' }).click();
      }
      net.none();
    });

    // The steps with the most controls, by the Tab key: never hidden behind the row of buttons.
    test('Tabulatortaste in langen Schritten', async ({ page }) => {
      const source = newestPublished('personalfragebogen');
      const form = layoutForm(source, ID);
      const longest = source.definition.sections
        .flatMap((section) => section.fields)
        .map((f) => ({
          id: f.id,
          controls: (f.options?.length ?? 0) + 3 * (f.columns?.length ?? 0),
        }))
        .sort((a, b) => b.controls - a.controls)
        .slice(0, 4)
        .map((f) => f.id);
      const net = await start(page, screen);
      const { app } = await openApp(page);
      await fileInput(app).setInputFiles(json(FILE, form.file));
      let met = 0;
      for (const role of form.roles) {
        await app
          .locator('.role')
          .filter({ has: page.getByText(role.label, { exact: true }) })
          .getByRole('button', { name: 'Weitermachen' })
          .click();
        for (;;) {
          // Back to the next of the long steps, or to the first step of the role.
          const id = await page.evaluate(async (fields) => {
            const heading = () => document.querySelector('.card h2')?.id ?? '';
            while (await window.layoutNet.press('Zurück')) {
              if (fields.some((field) => heading().startsWith(`field-${field}-`))) return heading();
            }
            return undefined;
          }, longest);
          if (id === undefined) break;
          met += 1;
          for (let tab = 0; tab < 60; tab++) {
            await page.keyboard.press('Tab');
            const found = await page.evaluate(() =>
              document.activeElement?.closest('.card') ? window.layoutNet.focus() : undefined,
            );
            if (found === undefined) break;
            net.add(`Tab in ${id}`, found);
          }
        }
        await app.getByRole('button', { name: 'Unterbrechen' }).click();
      }
      expect(met).toBeGreaterThanOrEqual(longest.length);
      net.none();
    });

    test('Startseite und Stammdaten-Link', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openApp(page);
      await net.look('Startseite');
      await fileInput(app).setInputFiles(json(FILE, 'kein Fragebogen'));
      await inSight(app.locator('.banner-error'));
      await net.look('Datei nicht lesbar');

      await press(app, 'Stammdaten-Link erstellen');
      const opens = app.getByLabel('Was soll der Link öffnen?');
      await net.look('Stammdaten-Link', { focus: 'seen' });
      const choices = await opens
        .locator('option:not([disabled])')
        .evaluateAll((all) => all.map((option) => (option as HTMLOptionElement).value));
      for (const choice of choices) {
        await opens.selectOption(choice);
        for (const answer of await app.getByRole('radio', { name: 'Ja', exact: true }).all()) {
          await answer.click();
        }
        // Long and mostly wrong: the texts, the messages at the boxes and the link are all there.
        for (const box of await app.locator('.master-entry input[id]:not(#master-paste)').all()) {
          if (['checkbox', 'date'].includes((await box.getAttribute('type')) ?? '')) continue;
          await box.fill(LONG_WORD.slice(0, Number((await box.getAttribute('maxlength')) ?? 80)));
        }
        await net.look(`Stammdaten-Link ${choice}`);
      }
      net.none();
    });

    // The forms as they are: what the filled-in questionnaires of each say to the Kanzlei.
    test('Kanzlei: Eingänge aller Formulare, Formularansicht', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openApp(page);
      await press(app, 'Eingänge zusammenführen');
      const files = FORMS.filter((f) => isNewest(f, FORMS)).flatMap((form, i) =>
        (['first', 'lastYes'] as const).map((strategy, j) => {
          const id = ID.replace(/^1{8}/, `${String(i + 1)}${String(j + 1)}`.padStart(8, '3'));
          return json(`${FILE}_${nameOf(form)}_${strategy}`, completeForm(form, id, strategy).file);
        }),
      );
      await fileInput(app).setInputFiles([...files, json(`${FILE}_kaputt`, '{')]);
      // The unreadable one opens the reports by itself.
      await expect(app.locator('.file-reports .banner-error')).toBeVisible();
      await net.look('Eingänge');
      const views = app.getByRole('button', { name: 'Formular ansehen' });
      for (let left = await views.count(); left > 0; left--) {
        const name = await app
          .locator('.card')
          .filter({ has: page.getByRole('button', { name: 'Formular ansehen' }) })
          .first()
          .locator('h2')
          .innerText();
        await views.first().click();
        if (left % 4 === 1) await net.look(`Formular ansehen ${name}`);
      }
      net.none();
    });

    test('Kanzlei: zwei Fassungen, Entscheidungen, Dateien', async ({ page }) => {
      await asPhone(page);
      const net = await start(page, screen);
      const { app } = await openApp(page);
      await press(app, 'Eingänge zusammenführen');
      const form = formVersion('sofortmeldung', '1.1.0');
      const inbox = [
        json(`${FILE}_Fassung_A`, completeForm(form, ID, 'first').file),
        json(`${FILE}_Fassung_B`, completeForm(form, ID, 'lastYes', 1).file),
        json(`${FILE}_andere`, completeForm(form, OTHER_ID, 'first', 2).file),
      ];
      await fileInput(app).setInputFiles(inbox);
      const choose = app.getByRole('button', { name: 'Diese Fassung gilt' });
      await expect(choose.first()).toBeVisible();
      await net.look('Zwei Fassungen');
      while ((await choose.count()) > 0) {
        await choose.first().click();
        await net.look('Fassung gewählt', { focus: 'held' });
      }
      const written = card(app, /^Personalfragebogen/).first();
      await written.getByRole('button', { name: 'PDF für die Personalakte' }).click();
      const save = app.getByRole('button', { name: 'Speichern', exact: true });
      await expect(save).toBeVisible();
      await net.look('PDF geschrieben', { focus: 'held' });
      const [filed] = await Promise.all([page.waitForEvent('download'), save.click()]);
      const pdf = readFileSync(await filed.path());
      await written.getByRole('button', { name: /JSON/ }).click();
      await net.look('JSON geschrieben', { focus: 'held' });
      await app.locator('.inbox').getByRole('button', { name: 'entfernen' }).first().click();
      await net.look('Eingang entfernt', { focus: 'held' });

      // The filed PDF read again: its receipts name the files it was made from.
      while ((await app.locator('.inbox').getByRole('button', { name: 'entfernen' }).count()) > 0) {
        await app.locator('.inbox').getByRole('button', { name: 'entfernen' }).first().click();
      }
      await fileInput(app).setInputFiles({
        name: `${FILE}.pdf`,
        mimeType: 'application/pdf',
        buffer: pdf,
      });
      await app.getByRole('button', { name: 'Formular ansehen' }).first().click();
      await expect(app.getByText('Eingangsvermerke')).toBeVisible();
      await net.look('Formular mit Eingangsvermerken');
      net.none();
    });

    test('Kanzlei: getrennte Fragebögen einer Person', async ({ page }) => {
      const net = await start(page, screen, '.tr-app');
      const { app } = await openTestApp(page, 'kanzlei-ohne-gemeinsame-id');
      const join = app.getByRole('button', { name: 'Zusammenführen', exact: true });
      await expect(join).toBeVisible();
      await net.look('Vorschlag');
      await join.click();
      await expect(app.getByText('Ihre Entscheidungen')).toBeVisible();
      await net.look('Zusammengeführt', { focus: 'held' });
      net.none();
    });

    test('Kanzlei: Übergabe an das Lohnprogramm', async ({ page }) => {
      const net = await start(page, screen, '.tr-app');
      const { app } = await openTestApp(page, 'kanzlei-personalfragebogen-vollstaendig');
      const handOver = app.locator('.export');
      test.skip((await handOver.count()) === 0, 'no local mapping (public repo)');
      await net.look('Übergabe');
      const numbers = handOver.locator('.export-numbers input');
      await numbers.nth(0).fill('10001');
      await numbers.nth(1).fill('42');
      await handOver.getByRole('radio').first().check();
      await net.look('Übergabe mit Nummern');
      const file = handOver.getByRole('button', { name: 'Importdatei herunterladen' });
      if (await file.isEnabled()) {
        await file.click();
        await inSight(handOver.getByRole('alertdialog'));
        await net.look('Sicherheitsfrage', { focus: 'seen' });
      }
      await press(handOver, 'Erfassungsblatt ansehen');
      await net.look('Erfassungsblatt');
      net.none();
    });

    test('Fertiger Fragebogen: Kennwort, PDF, Link, geschützte PDF', async ({ page }) => {
      await asPhone(page);
      const net = await start(page, screen);
      const { app } = await openHosted(page, APP);
      const form = newestPublished('sofortmeldung');
      await fileInput(app).setInputFiles(json(FILE, completeForm(form, ID, 'first').file));
      await expect(app.getByText('Vollständig').first()).toBeVisible();
      await net.look('Vollständig');
      const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
      await press(app, 'PDF erstellen');
      await net.look('Kennwortfrage', { focus: 'seen' });
      await dialog.getByRole('button', { name: 'Mit Kennwort schützen', exact: true }).click();
      await net.look('Kennwort vorgeschlagen', { focus: 'seen' });
      const password = await dialog.getByLabel('Kennwort', { exact: true }).inputValue();
      await dialog.getByRole('button', { name: 'Mit diesem Kennwort weiter' }).click();
      const message = app.locator('.banner-success').filter({ hasText: '.pdf' });
      await expect(message).toBeVisible();
      await inSight(message.getByRole('button', { name: 'Teilen' }));
      await net.look('PDF geschrieben und Link', { focus: 'held' });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        message.getByRole('button', { name: 'Speichern' }).click(),
      ]);
      const pdf = readFileSync(await download.path());
      await press(app, 'ändern');
      await dialog.getByRole('button', { name: 'Neues Kennwort' }).or(dialog.locator('.primary'));
      await protect(page, 'Ohne Kennwort');
      await net.look('Kennwort geändert', { focus: 'held' });
      await press(app, 'Neue Fassung beginnen');
      await net.look('Neue Fassung', { focus: 'seen' });
      await press(app, 'Unterbrechen');
      await net.look('Zwischenstand als Link', { focus: 'seen' });

      await press(app, 'Fragebogen schließen');
      await fileInput(app).setInputFiles({
        name: `${FILE}.pdf`,
        mimeType: 'application/pdf',
        buffer: pdf,
      });
      const locked = page.getByRole('dialog', { name: 'Geschützte PDF' });
      await expect(locked).toBeVisible();
      await net.look('Geschützte PDF', { focus: 'seen' });
      await locked.getByLabel('Kennwort').fill('ABCD-EFGH-JKLM');
      await locked.getByRole('button', { name: 'Öffnen' }).click();
      await inSight(locked.locator('.field-error'));
      await net.look('Kennwort falsch', { focus: 'held' });
      await locked.getByLabel('Kennwort').fill(password);
      await locked.getByRole('button', { name: 'Öffnen' }).click();
      await expect(app.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
      await net.look('Geschützte PDF gelesen');
      net.none();
    });

    test('Sonderfall, Meldungen im Interview, Übernahme', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openApp(page);
      const form = newestPublished('personalfragebogen');
      // The last answers everywhere lead into a special case the form is not made for.
      const special = completeForm(form, ID, 'lastYes');
      await fileInput(app).setInputFiles(json(FILE, special.file));
      await expect(app.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
      await net.look('Übersicht mit Sperre');
      const draft = app.getByRole('button', { name: 'Weitermachen' }).first();
      if ((await draft.count()) > 0) {
        await draft.click();
        await net.look('Zusammenfassung mit Sonderfall', { focus: 'seen' });
        await press(app, 'Zurück');
        await net.look('Frage mit Sonderfall', { focus: 'seen' });
        await press(app, 'Unterbrechen');
      }
      await press(app, 'Fragebogen schließen');
      await press(app, form.definition.title);
      const other = completeForm(newestPublished('sofortmeldung'), OTHER_ID, 'first');
      await fileInput(app).setInputFiles(json(FILE, other.file));
      const taken = app.locator('main > .banner').first();
      await expect(taken).toBeVisible();
      await inSight(taken);
      await net.look('Angaben übernommen');
      await press(app, 'Weitermachen');
      await net.look('Übernommene Angaben', { focus: 'seen' });
      net.none();
    });

    test('Zugangshinweis', async ({ page }) => {
      test.skip(ACCESS_NOTICE === undefined, 'no access notice configured (public repo)');
      const net = await start(page, screen);
      const html = readFileSync(APP);
      await page.route('**/*', (route) =>
        route.request().url() === `${ORIGIN}/`
          ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html })
          : route.abort(),
      );
      await page.goto(`${ORIGIN}/`);
      await expect(page.getByRole('heading', { name: 'Bitte bestätigen' })).toBeVisible();
      await net.look('Zugangshinweis');
      net.none();
    });

    test('Geschützter Link, angefangener Fragebogen', async ({ page }) => {
      const net = await start(page, screen);
      const link = lockedTransferFragment({
        salt: new Uint8Array(TRANSFER_LOCK.saltBytes),
        iv: new Uint8Array(TRANSFER_LOCK.ivBytes),
        ciphertext: new Uint8Array(64),
      });
      if (!link.ok) throw new Error('link too long');
      const { app } = await openHosted(page, APP, `/${link.fragment}`);
      await expect(page.getByRole('heading', { name: 'Geschützter Link' })).toBeVisible();
      await net.look('Geschützter Link');
      await app.locator('input').first().fill('ABCD-EFGH-JKLM');
      await press(app, 'Öffnen');
      await inSight(app.locator('.field-error, .banner-error').first());
      await net.look('Geschützter Link, falsches Kennwort', { focus: 'held' });
      await press(app, 'Ohne diesen Link weiter');
      await press(app, newestPublished('sofortmeldung').definition.title);
      await press(app, 'Ich bin: Arbeitgeber');
      await app.locator('.question input').first().fill(LONG_WORD);
      await press(app, 'Weiter');
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'Angefangener Fragebogen gefunden' }),
      ).toBeVisible();
      await net.look('Angefangener Fragebogen');
      await press(app, 'Fortsetzen');
      await net.look('Fortgesetzt', { focus: 'seen' });
      net.none();
    });
  });
}
