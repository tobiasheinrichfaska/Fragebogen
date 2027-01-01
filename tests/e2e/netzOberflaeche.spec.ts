// The surface on small screens, measured instead of looked at (2026-12-25): every step of every form
// and draft, every kind of screen, the dialogs and messages at 320x568 (a small or zoomed phone) and
// 375x553 (a usual one between the bars of its browser), with the longest answers, file names and
// German words. The rules, how they are measured and what is not: layoutNet.ts; the forms with every
// question open at once: layoutForms.ts. What they demand comes from outside the app: WCAG 2.2 (1.4.10 Reflow — no sideways scrolling at 320 px, 2.4.11
// Focus Not Obscured, 3.3.1 Error Identification) and the promises of CLAUDE.md about the buttons.
//   npx playwright test netzOberflaeche --project=chromium      about a minute
//   NETZ=weit …                          every version of every form, two more screens
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { compareVersions, type RegisteredForm } from '../../src/logic/formRegistry';
import { fieldKey } from '../../src/logic/masterData';
import { presettableEntries } from '../../src/logic/masterDataCatalog';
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
import { completeForm, layoutForm, linkIntoPart, longLink } from '../support/layoutForms';
import type { Strategy } from '../support/sampleAnswers';
import { APP, openApp, openHosted, openTestApp, ORIGIN, press } from './app';
import { ACCESS_NOTICE } from './guards';
import { installLayoutNet } from './layoutNet';

const WIDE = process.env.NETZ === 'weit';

test.describe.configure({ mode: 'parallel' });
// A trace of these long pages would take longer than the measuring; the findings say where.
test.use({ trace: 'off', actionTimeout: 15_000 });
test.setTimeout(WIDE ? 300_000 : 120_000);
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'one engine is enough; the net compares no pictures');
});

const SCREENS = [
  { width: 320, height: 568 },
  { width: 375, height: 553 },
  ...(WIDE
    ? [
        { width: 360, height: 600 },
        { width: 390, height: 664 },
      ]
    : []),
];
const font = (file: string) =>
  readFileSync(new URL(`../../assets/fonts/${file}.subset.ttf`, import.meta.url)).toString(
    'base64',
  );
const FONTS = {
  regular: font('NotoSans-Regular'),
  semiBold: font('NotoSans-SemiBold'),
  mono: font('NotoSansMono-Regular'),
};

const FORMS: RegisteredForm[] = [FORMS_DIR, DRAFTS_DIR]
  .flatMap((dir) => definitionFiles(dir).filter((f) => f.file.endsWith('.json')))
  .map((f) => registeredFrom(readJson(f.path)));
const nameOf = ({ definition }: RegisteredForm) => `${definition.id} ${definition.version}`;
const roleOf = (definition: RegisteredForm['definition'], id: string) =>
  definition.roles.find((role) => role.id === id)?.label ?? id;
const isNewest = (form: RegisteredForm, among: readonly RegisteredForm[]) =>
  among.every(
    ({ definition: { id, version } }) =>
      id !== form.definition.id || compareVersions(version, form.definition.version) <= 0,
  );
const PUBLISHED = FORMS.filter(({ definition: { id, version } }) =>
  definitionFiles(FORMS_DIR).some((f) => f.folder === id && f.file === `${version}.json`),
);
/** Written out, so that no form drops out unnoticed: „Alle Formulare“ compares them with the folders. */
const FORM_IDS = [
  'austritt',
  'dienstwagen',
  'eigenbeleg',
  'lohnmeldung',
  'personalfragebogen',
  'sepa-mandat',
  'sofortmeldung',
  'steuerfreigabe',
];
const NEWEST = FORMS.filter((f) => isNewest(f, FORMS));
/** What clients fill in today, and what they will: a draft beside the published version. */
const IN_USE = [...NEWEST, ...PUBLISHED.filter((f) => isNewest(f, PUBLISHED))].filter(
  (f, i, all) => all.indexOf(f) === i,
);
/**
 * Both at 320 px; at the wider screen a draft only where nothing is published, so nearly the same
 * questions are not walked twice there (the test names say which version).
 */
const walkedAt = (width: number): RegisteredForm[] => {
  if (WIDE) return FORMS;
  return width === 320
    ? IN_USE
    : IN_USE.filter(
        (f) => PUBLISHED.includes(f) || !PUBLISHED.some((p) => p.definition.id === f.definition.id),
      );
};

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
/** As a scanner or a mail program names files: one long word. */
const FILE =
  'Personalfragebogen_Schmidt_Mueller_Luedenscheidt_Annegret_Eintritt_2026_11_01_Endfassung_neu';
const LONG_WORD =
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft';
/** How long an entry of the Stammdaten-Link form may be, by the id of its box. */
const LIMITS = new Map<string, number>();
for (const field of NEWEST.flatMap((f) => f.definition.sections.flatMap((s) => s.fields))) {
  const { maxLength } = field;
  if (maxLength === undefined) continue;
  LIMITS.set(`master-${fieldKey(field.id)}`, maxLength);
  for (const key of [field.masterData, ...(field.masterDataCases ?? []).map((c) => c.key)])
    if (key !== undefined) LIMITS.set(`master-${key}`, maxLength);
}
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
        ...(wanted === undefined
          ? []
          : wanted === 'seen'
            ? window.layoutNet.opened()
            : window.layoutNet.focus(false)),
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
      const kind = /^(focus|reach|step)/.test(found)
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
  await page.addInitScript(installLayoutNet, { root, fonts: FONTS });
  return new Findings(page, screen.width);
}

/** The help pages as the build writes them (the overview, one folder per page), every tile opened. */
async function lookAtHelpPages(page: Page, net: Findings): Promise<void> {
  const folder = join(dirname(APP), 'hilfe');
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(
    (file) => basename(file) === 'index.html',
  );
  expect(files.length).toBeGreaterThanOrEqual(3);
  // The whole sample at once instead of its zoom to the spot.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const file of files) {
    await page.goto(pathToFileURL(join(folder, file)).href);
    await net.look(`Hilfe ${file}`);
    for (const tile of await page.locator('.tiles a[href^="#"]').all()) {
      const target = (await tile.getAttribute('href')) ?? '';
      await tile.click();
      await expect(page.locator(target)).toBeVisible();
      await net.look(`Hilfe ${file}${target}`);
    }
  }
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

/** A questionnaire every needed role has signed; one that is not would show other screens. */
function signed(form: RegisteredForm, id: string, strategy: Strategy, turn = 0): string {
  const { file, complete } = completeForm(form, id, strategy, { turn });
  expect(complete, `${nameOf(form)} is signed by everyone`).toBe(true);
  return file;
}

/** To the summary, where a part with nothing left to answer opens by itself. */
async function toSummary(app: Locator): Promise<void> {
  const heading = app.locator('.interview .card h2').first();
  await expect(heading).toBeVisible();
  if ((await heading.innerText()) === 'Zusammenfassung') return;
  await app.getByRole('button', { name: /^Zur Zusammenfassung – / }).click();
  await expect(heading).toHaveText('Zusammenfassung');
}

const fileInput = (app: Locator) => app.locator('input[type=file]').first();
const card = (app: Locator, heading: string | RegExp) =>
  app.locator('.card').filter({ has: app.page().getByRole('heading', { name: heading }) });

test('Alle Formulare', () => {
  expect([...new Set(FORMS.map((f) => f.definition.id))].sort()).toEqual(FORM_IDS);
});

for (const screen of SCREENS) {
  test.describe(`${String(screen.width)} px`, () => {
    // Every question once, answered as long as possible, back and forth, refusing an input at each;
    // then every part signed: summary, signature, done screen and overview of every role.
    for (const id of FORM_IDS) {
      const versions = walkedAt(screen.width).filter((f) => f.definition.id === id);
      const names = versions.map(
        (f) => `${f.definition.version} ${PUBLISHED.includes(f) ? 'veröffentlicht' : 'Entwurf'}`,
      );
      test(`Formular ${id} (${names.join(', ')})`, async ({ page }) => {
        expect(versions.length).toBeGreaterThan(0);
        const net = await start(page, screen);
        const { app } = await openApp(page);
        for (const source of versions) {
          const form = layoutForm(source, ID);
          await fileInput(app).setInputFiles(json(FILE, form.file));
          const overview = app.getByRole('heading', { name: 'Wer füllt jetzt aus?' });
          await expect(overview).toBeVisible();
          await net.look(`Übersicht ${nameOf(source)}`);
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
            net.add(`${source.definition.version}, ${role.id}`, walked.findings);
            expect(walked.seen, `steps of ${role.id}`).toHaveLength(role.steps.length - 1);
            expect(walked.warned, `messages of ${role.id}`).toHaveLength(role.unusual);

            const change = app.getByRole('button', { name: 'ändern', exact: true });
            const asked = role.steps.some((step) => step.startsWith('question:'));
            expect((await change.count()) > 0, `„ändern“ of ${role.id}`).toBe(asked);
            if (asked) {
              await change.last().click();
              await net.look(`Ändern ${role.id}`, { focus: 'seen' });
              await press(app, 'Zurück zur Zusammenfassung');
            }
            await press(app, 'Weiter zum Abschluss');
            await net.look(`Abschluss ${role.id}`, { focus: 'seen' });
            await app.locator('label.confirm input').check();
            const typed = app.getByRole('radio', { name: 'Namen tippen' });
            const signs = source.definition.roles.some(
              (r) => r.id === role.id && r.signature !== 'none',
            );
            await expect(typed).toHaveCount(signs ? 1 : 0);
            if (signs) {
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
          await app.getByRole('button', { name: 'Fragebogen schließen' }).click();
        }
        net.none();
      });
    }

    // Nothing answered yet: every answer and every confirmation is listed as missing.
    test('Leere Zusammenfassungen aller Formulare', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openApp(page);
      const overview = app.getByRole('heading', { name: 'Wer füllt jetzt aus?' });
      for (const source of IN_USE) {
        const form = layoutForm(source, ID, { empty: true });
        await fileInput(app).setInputFiles(json(FILE, form.file));
        await expect(overview).toBeVisible();
        for (const role of form.roles) {
          await app
            .locator('.role')
            .filter({ has: page.getByText(role.label, { exact: true }) })
            .getByRole('button', { name: 'Weitermachen' })
            .click();
          await toSummary(app);
          await net.look(`${nameOf(source)}, ${role.id}, leer`, { focus: 'seen' });
          await app.getByRole('button', { name: 'Unterbrechen' }).click();
        }
        await app.getByRole('button', { name: 'Fragebogen schließen' }).click();
      }
      net.none();
    });

    // The forms as they are, each part in turn left as a draft with much to say: skipped and dropped
    // answers, dates out of order or out of the validity, hints — and at the questions whose
    // preselection it is.
    test('Zusammenfassungen mit Meldungen, vorbelegte Fragen', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openApp(page);
      const said = new Map<string, number>();
      for (const source of NEWEST) {
        for (const role of source.definition.roles) {
          const { file, state } = completeForm(source, ID, 'first', { untilRole: role.id });
          if (Object.values(state).every((count) => count === 0)) continue;
          for (const [kind, count] of Object.entries(state)) {
            said.set(kind, (said.get(kind) ?? 0) + count);
          }
          const name = `${nameOf(source)}, ${role.id}`;
          await fileInput(app).setInputFiles(json(FILE, file));
          await app
            .locator('.role')
            .filter({ has: page.getByText(role.label, { exact: true }) })
            .getByRole('button', { name: 'Weitermachen' })
            .click();
          await toSummary(app);
          const texts: [number, string][] = [
            [state.inactive, 'Verworfene Angaben'],
            [state.validity, 'liegt außerhalb der Gültigkeit'],
            [state.checks, 'Bitte prüfen:'],
          ];
          for (const [count, text] of texts.filter(([n]) => n > 0)) {
            expect(count, name).toBeGreaterThan(0);
            await expect(app.locator('.card').getByText(text).first()).toBeVisible();
          }
          await net.look(name, { focus: 'seen' });
          net.add(name, (await page.evaluate(() => window.layoutNet.walk())).findings);
          await app.getByRole('button', { name: 'Unterbrechen' }).click();
          await app.getByRole('button', { name: 'Fragebogen schließen' }).click();
        }
      }
      // Every kind was there: a changed form or sample must not empty this test unnoticed.
      expect([...said].filter(([, count]) => count === 0)).toEqual([]);
      net.none();
    });

    test('Fragen, vorbelegt aus dem Stammdaten-Link', async ({ page }) => {
      const net = await start(page, screen);
      const links = PUBLISHED.filter((f) => isNewest(f, PUBLISHED)).flatMap((f) =>
        longLink(f).map((link) => ({ ...link, name: nameOf(f), definition: f.definition })),
      );
      expect(links.length).toBeGreaterThanOrEqual(3);
      const { app } = await openApp(page);
      const address = page.url();
      for (const link of links) {
        // Another document each time: a new fragment alone would be a link arriving in the open app.
        await page.goto('about:blank');
        await page.goto(`${address}#${link.fragment.replace(/^#/, '')}`);
        await net.look(`Link ${link.name}`);
        await press(app, `Ich bin: ${roleOf(link.definition, link.role)}`);
        await expect(app.getByText('Antworten aus Ihrem Link').first()).toBeVisible();
        await toSummary(app);
        await net.look(`Zusammenfassung ${link.name}`, { focus: 'seen' });
        net.add(link.name, (await page.evaluate(() => window.layoutNet.walk())).findings);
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

    test('Hilfeseiten', async ({ page }) => {
      const net = await start(page, screen, 'main');
      await lookAtHelpPages(page, net);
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
        // Of the questions that can be added one of every kind, and the longest.
        const form = PUBLISHED.filter((f) => isNewest(f, PUBLISHED)).find(
          (f) => f.definition.id === choice,
        );
        const more = form ? presettableEntries(form.definition) : [];
        const added = [...more]
          .sort((a, b) => b.name.length - a.name.length)
          .filter(
            ({ field }, i, all) => i === all.findIndex((other) => other.field.type === field.type),
          );
        const search = app.getByRole('combobox', { name: /Frage hinzufügen$/ });
        if (form) {
          expect(added.length, choice).toBeGreaterThan(0);
          await search.click();
          await net.look(`Stammdaten-Link ${choice}, Fragenliste`);
        }
        for (const { name, key } of added) {
          await search.fill(name);
          await search.press('Enter');
          await expect(app.locator(`[id="master-${key}-label"]`)).toBeFocused();
        }
        for (const answer of await app.getByRole('radio', { name: 'Ja', exact: true }).all()) {
          await answer.click();
        }
        // Long and mostly wrong: the texts, the messages at the boxes and the link are all there.
        const boxes = await app.locator('.master-entry input[id]:not(#master-paste)').all();
        const fill = async (text: (limit: number) => string) => {
          for (const box of boxes) {
            if (['checkbox', 'date'].includes((await box.getAttribute('type')) ?? '')) continue;
            await box.fill(text(LIMITS.get((await box.getAttribute('id')) ?? '') ?? 80));
          }
        };
        await fill(() => LONG_WORD);
        await net.look(`Stammdaten-Link ${choice}, zu lang`);
        await fill((limit) => LONG_WORD.slice(0, limit));
        await net.look(`Stammdaten-Link ${choice}`);
      }
      net.none();
    });

    // The forms as they are: what the filled-in questionnaires of each say to the Kanzlei.
    test('Kanzlei: Eingänge aller Formulare, Formularansicht', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openApp(page);
      await press(app, 'Eingänge zusammenführen');
      const files = NEWEST.flatMap((form, i) =>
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
      await expect(views).toHaveCount(files.length);
      for (let left = await views.count(); left > 0; left--) {
        const name = await app
          .locator('.card')
          .filter({ has: page.getByRole('button', { name: 'Formular ansehen' }) })
          .first()
          .locator('h2')
          .innerText();
        await views.first().click();
        await net.look(`Formular ansehen ${name}`);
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
        json(`${FILE}_Fassung_A`, signed(form, ID, 'first')),
        // Its employer names the sector „keiner“, a special case: only the person's part competes.
        json(`${FILE}_Fassung_B`, completeForm(form, ID, 'lastYes', { turn: 1 }).file),
        json(`${FILE}_andere`, signed(form, OTHER_ID, 'first', 2)),
      ];
      await fileInput(app).setInputFiles(inbox);
      const choose = app.getByRole('button', { name: 'Diese Fassung gilt' });
      await expect(choose).toHaveCount(2);
      await net.look('Zwei Fassungen');
      while ((await choose.count()) > 0) {
        await choose.first().click();
        await net.look('Fassung gewählt', { focus: 'held' });
      }
      const written = card(app, /^Personalfragebogen/).first();
      await written.getByRole('button', { name: 'PDF zur Ablage' }).click();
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

    test('Kanzlei: fehlender Teil unter einem anderen Namen', async ({ page }) => {
      const net = await start(page, screen, '.tr-app');
      const { app } = await openTestApp(page, 'kanzlei-zweiter-vorname');
      const offers = app.locator('.join-offer');
      await expect(offers.first()).toBeVisible();
      for (const folded of await offers.locator('summary').all()) await folded.click();
      await net.look('Fehlender Teil');
      await offers.first().getByRole('button', { name: 'Zusammenführen' }).first().click();
      await expect(app.getByText('Ihre Entscheidungen')).toBeVisible();
      await net.look('Von Hand zusammengeführt', { focus: 'held' });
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
      await expect(file).toBeEnabled();
      await file.click();
      await inSight(handOver.getByRole('alertdialog'));
      await net.look('Sicherheitsfrage', { focus: 'seen' });
      await press(handOver, 'Erfassungsblatt ansehen');
      await net.look('Erfassungsblatt');
      net.none();
    });

    test('Fertiger Fragebogen: Kennwort, PDF, Link, geschützte PDF', async ({ page }) => {
      await asPhone(page);
      const net = await start(page, screen);
      const { app } = await openHosted(page, APP);
      const form = newestPublished('sofortmeldung');
      await fileInput(app).setInputFiles(json(FILE, signed(form, ID, 'first')));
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
      await net.look('Kennwort ändern', { focus: 'seen' });
      await dialog.getByRole('button', { name: 'Mit Kennwort schützen', exact: true }).click();
      await dialog.getByRole('button', { name: 'Neues Kennwort' }).click();
      await expect(dialog.getByLabel('Kennwort', { exact: true })).not.toHaveValue(password);
      await net.look('Neues Kennwort', { focus: 'held' });
      await dialog.getByRole('button', { name: 'Zurück', exact: true }).click();
      await dialog.getByRole('button', { name: 'Ohne Kennwort' }).click();
      await net.look('Kennwort geändert', { focus: 'held' });
      await press(app, 'Neue Fassung beginnen');
      await net.look('Neue Fassung', { focus: 'seen' });
      await press(app, 'Als Link speichern');
      await dialog.getByRole('button', { name: 'Mit Kennwort schützen', exact: true }).click();
      await dialog.getByRole('button', { name: 'Mit diesem Kennwort weiter' }).click();
      const saving = page.getByRole('dialog', { name: 'Als Link speichern' });
      await expect(saving.getByLabel('Link zum Weitermachen')).toBeVisible();
      await net.look('Als Link speichern', { focus: 'seen' });
      await saving.getByRole('button', { name: 'Zurück zum Fragebogen' }).click();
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
      expect(special.complete, 'ends in a special case').toBe(false);
      await fileInput(app).setInputFiles(json(FILE, special.file));
      await expect(app.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
      await net.look('Übersicht mit Sperre');
      await app.getByRole('button', { name: 'Weitermachen' }).first().click();
      await expect(app.locator('.interview > .banner-warning')).toBeVisible();
      await net.look('Zusammenfassung mit Sonderfall', { focus: 'seen' });
      net.add('Sonderfall', (await page.evaluate(() => window.layoutNet.walk())).findings);
      await press(app, 'Unterbrechen');
      await press(app, 'Fragebogen schließen');
      await press(app, form.definition.title);
      const other = signed(newestPublished('sofortmeldung'), OTHER_ID, 'first');
      await fileInput(app).setInputFiles(json(FILE, other));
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

    test('Ein Link führt gleich in einen Teil', async ({ page }) => {
      const net = await start(page, screen);
      const { app } = await openHosted(page, APP, `/${linkIntoPart()}`);
      await expect(page.getByRole('heading', { name: 'So läuft es ab' })).toBeVisible();
      await net.look('So läuft es ab');
      await press(app, 'Beginnen');
      await net.look('Erste Frage nach „So läuft es ab“', { focus: 'held' });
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
      await press(app, newestPublished('sofortmeldung').definition.title);
      await net.look('Angefangener Fragebogen, ein anderer offen', { focus: 'seen' });
      await press(app, 'Fortsetzen');
      await net.look('Fortgesetzt', { focus: 'seen' });
      net.none();
    });
  });
}

// The person set larger text on the phone (WCAG 1.4.4: up to 200 % without loss). The button row then
// takes more of the screen, so what it covers and where „Weiter“ stands is not judged here; nor a
// proposed password, which at 200 % is wider than any phone and scrolls in its box.
const ENLARGED = [
  { width: 320, height: 568, percent: 130 },
  { width: 390, height: 664, percent: 200 },
];
for (const { percent, ...screen } of ENLARGED) {
  test.describe(`${String(screen.width)} px, Schrift ${String(percent)} %`, () => {
    // Only a browser on a phone follows the text size of the device.
    test.use({ isMobile: true, hasTouch: true });

    const enlarged = async (page: Page, root?: string) => {
      const net = await start(page, screen, root);
      await page.addInitScript(
        (size) => {
          document.addEventListener('DOMContentLoaded', () => {
            document.documentElement.style.setProperty('text-size-adjust', size);
          });
        },
        `${String(percent)}%`,
      );
      const judged = () => {
        const kept = net.lines.filter(
          (line) => !/ – (reach: |covered: |cut: the text of input „Kennwort“)/.test(line),
        );
        net.lines.splice(0, net.lines.length, ...kept);
        net.none();
      };
      return { net, judged };
    };

    test('Startseite, alle Formulare, Kennwortfrage', async ({ page }) => {
      const { net, judged } = await enlarged(page);
      const { app } = await openApp(page);
      const plain = await page.evaluate(() => {
        const line = document.querySelector('.card h2');
        return line === null ? 0 : line.getBoundingClientRect().height;
      });
      expect(plain, 'the text is enlarged').toBeGreaterThan(24 * (percent / 100));
      await net.look('Startseite');
      const overview = app.getByRole('heading', { name: 'Wer füllt jetzt aus?' });
      for (const source of walkedAt(screen.width === 320 ? 375 : 320)) {
        const form = layoutForm(source, ID);
        await fileInput(app).setInputFiles(json(FILE, form.file));
        await expect(overview).toBeVisible();
        await net.look(`Übersicht ${nameOf(source)}`);
        for (const role of form.roles) {
          await app
            .locator('.role')
            .filter({ has: page.getByText(role.label, { exact: true }) })
            .getByRole('button', { name: 'Weitermachen' })
            .click();
          const name = `${nameOf(source)}, ${role.id}`;
          await net.look(`Zusammenfassung ${name}`);
          net.add(name, (await page.evaluate(() => window.layoutNet.walk())).findings);
          await app.getByRole('button', { name: 'Unterbrechen' }).click();
        }
        await app.getByRole('button', { name: 'Fragebogen schließen' }).click();
      }
      const done = signed(newestPublished('sofortmeldung'), ID, 'first');
      await fileInput(app).setInputFiles(json(FILE, done));
      await press(app, 'PDF erstellen');
      const dialog = page.getByRole('dialog', { name: 'Mit Kennwort schützen?' });
      await expect(dialog).toBeVisible();
      await net.look('Kennwortfrage');
      await dialog.getByRole('button', { name: 'Mit Kennwort schützen', exact: true }).click();
      await net.look('Kennwort vorgeschlagen');
      judged();
    });

    test('Hilfeseiten', async ({ page }) => {
      const { net, judged } = await enlarged(page, 'main');
      await lookAtHelpPages(page, net);
      judged();
    });
  });
}
