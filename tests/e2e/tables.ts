// The first draft of the Monatsmeldung (0.1.0) for the tests of ordinary tables and calendars: the app
// no longer offers it, but opens a questionnaire of it from its file, because a file carries its form.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page } from '@playwright/test';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import type { FormDefinition, SystemNote } from '../../src/logic/model';
import { buildStartPoint, isFormStart, parseStartPoint } from '../../src/logic/startPoints';
import { registeredFrom } from '../support/formFiles';
import { heading, openTestApp, press, type Opened } from './app';

const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../fixtures/${path}`, import.meta.url)), 'utf8'));
const DEFINITION = fixture('forms/lohnmeldung/0.1.0.json') as FormDefinition;
const QUESTIONNAIRE_ID = '3f2b8c1e-7d4a-4c9b-9a51-2e6f0d8b7c33';
const NOW = { local: '2026-11-08T10:00:00.000+01:00', utc: '2026-11-08T09:00:00.000Z' };
const NOTE: SystemNote = {
  signedAtLocal: NOW.local,
  timeZone: 'Europe/Berlin',
  signedAtUtc: NOW.utc,
  os: 'Windows',
  browser: 'Edge',
  browserVersion: '141',
  uaSource: 'ua-ch',
  language: 'de-DE',
  inputTypes: ['mouse'],
  appVersion: '0.1.0',
};

/** The table or question `id` of the first draft. */
export function tableField(id: string) {
  const field = DEFINITION.sections.flatMap((section) => section.fields).find((f) => f.id === id);
  if (!field) throw new Error(`no field ${id}`);
  return field;
}

interface Answers {
  open?: readonly string[];
  change?: Record<string, unknown>;
}

/**
 * The interim file of the questionnaire: signed, or a draft without the answers in `open` (then the
 * part goes on at the first of them); `change` replaces answers.
 */
export function tablesFile({ open, change = {} }: Answers = {}) {
  const parsed = parseStartPoint(fixture('startpunkte/monatsmeldung-0.1.0.json'));
  if (!parsed.ok || !isFormStart(parsed.point)) throw new Error('fixture changed');
  const parts = parsed.point.parts.map(({ role, answers, seal }) => ({
    role,
    answers: Object.fromEntries(
      Object.entries({ ...answers, ansprechpartnerTelefon: '0721 123456', ...change }).filter(
        ([id]) => open?.includes(id) !== true,
      ),
    ),
    ...(seal && open === undefined ? { seal } : {}),
  }));
  let n = 0;
  const form = registeredFrom(DEFINITION);
  const built = buildStartPoint({ ...parsed.point, parts }, form, {
    questionnaireId: QUESTIONNAIRE_ID,
    nonce: () => String(++n).padStart(32, '0'),
    now: NOW,
    systemNote: NOTE,
  });
  if (!built.ok) throw new Error(built.problems.join(' '));
  return {
    name: 'monatsmeldung.json',
    mimeType: 'application/json',
    buffer: Buffer.from(packageText(buildPackage(built.session.questionnaire, form))),
  };
}

/** That questionnaire open on the overview. */
export async function openTables(page: Page, answers: Answers = {}): Promise<Opened> {
  const file = tablesFile(answers);
  const opened = await openTestApp(page);
  await opened.app.locator('input[type=file]').first().setInputFiles(file);
  await expect.poll(() => heading(opened.app)).toBe('Wer füllt jetzt aus?');
  return opened;
}

/** The signed questionnaire in a new version, at its summary. */
export async function reviseTables(page: Page, change?: Record<string, unknown>): Promise<Opened> {
  const opened = await openTables(page, change ? { change } : {});
  await press(opened.app, 'Neue Fassung beginnen');
  await expect.poll(() => heading(opened.app)).toBe('Zusammenfassung');
  return opened;
}

/** Opens a table from the summary; returns its question. */
export async function openTable(app: Locator, id: string): Promise<string> {
  const { label, question = label } = tableField(id);
  await app
    .locator('.summary-row')
    .filter({ has: app.page().locator('dt', { hasText: label }) })
    .getByRole('button', { name: /^(ändern|beantworten)$/ })
    .click();
  await expect.poll(() => heading(app)).toBe(question);
  return question;
}
