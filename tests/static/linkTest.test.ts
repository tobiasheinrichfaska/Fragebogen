// The link test page (src/build/linkTest.ts): its complete questionnaires are what the app would
// put into a link, and the app's own reader takes them back unchanged — only their length stands in
// the way today. Renew the file after a change of the format: npx vitest run <this file> --update
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { linkTestCases, LINK_TEST_SIZES, writeLinkTestPage } from '../../src/build/linkTest';
import { decodePackage } from '../../src/logic/dataPackage';
import { fromBase64Url, toBase64Url } from '../../src/logic/dataPages';
import type { Questionnaire } from '../../src/logic/model';
import { encodeStrokes, STROKE_BOX } from '../../src/logic/strokes';
import {
  TRANSFER_LINK_MAX_LENGTH,
  transferPackageText,
  transferPlaintext,
  unlockedText,
} from '../../src/logic/transferLink';
import { verifyQuestionnaire } from '../../src/logic/verify';
import { completeForm } from '../support/completeForm';
import { beispielRegistry } from '../support/sample';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';

const form = (path: string) => registeredFrom(readJson(join(FORMS_DIR, `${path}.json`)));

/** A signature as long as a hand draws it: 300 points in three strokes. */
const LONG_SIGNATURE = encodeStrokes(
  [0, 1, 2].map((stroke) =>
    Array.from({ length: 100 }, (_, i) => ({
      x: Math.round(60 + stroke * 300 + i * 2.6 + 12 * Math.sin(i * 0.7)),
      y: Math.round(STROKE_BOX.height / 2 + (60 + 40 * Math.sin(i * 0.13)) * Math.sin(i * 0.45)),
    })),
  ),
);

const QUESTIONNAIRES = [
  {
    id: 'sofortmeldung',
    label: 'vollständige Sofortmeldung',
    path: 'sofortmeldung/1.2.0',
    make: () => completeForm(form('sofortmeldung/1.2.0'), 'first'),
  },
  {
    id: 'personal',
    label: 'vollständiger Personalfragebogen',
    path: 'personalfragebogen/1.4.0',
    make: () => completeForm(form('personalfragebogen/1.4.0'), 'first'),
  },
  {
    id: 'personallang',
    label: 'vollständiger Personalfragebogen mit vielen Angaben und langen Unterschriften',
    path: 'personalfragebogen/1.4.0',
    make: () => completeForm(form('personalfragebogen/1.4.0'), 'last', LONG_SIGNATURE),
  },
];

/** Each filled in once; the tests share it. */
const made = new Map<string, Questionnaire>();
function questionnaire({ id, make }: (typeof QUESTIONNAIRES)[number]): Questionnaire {
  const found = made.get(id) ?? make();
  made.set(id, found);
  return found;
}

describe('link test page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-26T09:00:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('carries the complete questionnaires as a link of the app would', async () => {
    const data = QUESTIONNAIRES.map((q) => ({
      id: q.id,
      label: q.label,
      daten: toBase64Url(transferPlaintext(questionnaire(q))),
    }));
    await expect(`${JSON.stringify(data, null, 2)}\n`).toMatchFileSnapshot(
      '../../src/build/linkTest/frageboegen.json',
    );
    // Fills in whole questionnaires: 3 s alone, more than the usual 5 s next to other tests.
  }, 60_000);

  it.each(QUESTIONNAIRES)('$id: the app reads it back, sealed and unchanged', (q) => {
    const sent = linkTestCases().find((c) => c.id === q.id);
    const bytes = fromBase64Url(new URLSearchParams(sent?.fragment).get('daten') ?? '');
    const text = unlockedText(bytes ?? new Uint8Array());
    if (!text.ok) throw new Error('not readable');
    const registered = form(q.path);
    const pack = transferPackageText(text.questionnaireText, (hash) =>
      hash === registered.definitionHash ? registered.definition : undefined,
    );
    const opened = decodePackage(pack.ok ? JSON.parse(pack.text) : undefined, beispielRegistry());
    if (!opened.ok) throw new Error(JSON.stringify(opened.issues));
    expect(opened.questionnaire).toEqual(questionnaire(q));
    const verdict = verifyQuestionnaire(opened.questionnaire);
    expect(verdict.level).not.toBe('invalid');
    expect(verdict.parts).toHaveLength(Object.keys(opened.questionnaire.parts).length);
  });

  it('offers every length exactly, beyond what the app allows today', () => {
    const cases = linkTestCases();
    expect(
      LINK_TEST_SIZES.map((n) => cases.find((c) => c.id === `z${n}`)?.fragment.length),
    ).toEqual(LINK_TEST_SIZES);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.find((c) => c.id === 'personal')?.fragment.length).toBeGreaterThan(
      TRANSFER_LINK_MAX_LENGTH,
    );
    for (const c of cases) expect(c.fragment).toMatch(/^linktest=[a-z0-9]+&daten=[\w-]+$/);
  });

  it('is one page without anything from outside, with its policy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'linktest-'));
    try {
      writeLinkTestPage(dir);
      const file = join(dir, 'linktest', 'index.html');
      expect(existsSync(file)).toBe(true);
      const html = readFileSync(file, 'utf8');
      expect(html).toContain("connect-src 'none'");
      expect(html).not.toMatch(/https?:\/\//);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
