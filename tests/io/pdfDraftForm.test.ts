// Audit 2026-12-26: a PDF made in the test zone from a form that is only a draft said „Formular dieser
// App (veröffentlichte Fassung)“ on its check sheet and named the draft nowhere. Fictitious data.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import mappingsRaw from '../fixtures/export/beispiel.json';
import type * as Files from '../../src/io/files';
import { readPdfText, type PdfJsLike } from '../../src/io/pdfReader';
import { DRAFT_FORM_MESSAGE, ORIGIN_MESSAGES } from '../../src/logic/dataPackage';
import { decodeDataLines } from '../../src/logic/dataPages';
import { parseExportMappings } from '../../src/logic/exportMapping';
import { buildLugImport } from '../../src/logic/lugImport';
import { createPdf, createSheetPdf } from '../../src/ui/pdfActions';
import { completeSofortmeldung } from '../support/sofortmeldungSession';

const mocked = vi.hoisted((): { bytes: Uint8Array; drafts: Set<string> } => ({
  bytes: new Uint8Array(),
  drafts: new Set(),
}));
vi.mock('../../src/io/files', async (original) => ({
  ...(await original<typeof Files>()),
  handOut: (name: string, bytes: Uint8Array) => {
    mocked.bytes = bytes;
    return { name, delivery: { download: true, buttons: [] } };
  },
}));
vi.mock('../../src/io/bundledForms', () => ({ DRAFT_HASHES: mocked.drafts }));

const session = completeSofortmeldung();
const { version } = session.form.definition;
const linesOf = async () => (await readPdfText(pdfjs as unknown as PdfJsLike, mocked.bytes)).lines;
const made = async (draft: boolean) => {
  mocked.drafts.clear();
  if (draft) mocked.drafts.add(session.form.definitionHash);
  expect((await createPdf(session)).message.tone).toBe('success');
  return linesOf();
};

describe('a PDF of a form that is only a draft in this build', () => {
  it('says so at the top, on the check sheet and in every footer', async () => {
    const lines = await made(true);
    const text = lines.join(' ');
    expect(lines).toContain(`Formular: sofortmeldung ${version} (Entwurf)`);
    expect(text).toContain(DRAFT_FORM_MESSAGE);
    expect(text).not.toContain(ORIGIN_MESSAGES.published);
    expect(text).not.toContain('Testfassung');
    const footers = lines.filter((line) => / · Seite \d+ von \d+$/.test(line));
    expect(footers.length).toBeGreaterThan(3);
    const [head = ''] = text.split(' Vollständig: ');
    for (const line of [head, ...footers]) {
      expect(line).toContain(`Formular sofortmeldung ${version} (Entwurf)`);
    }
  }, 60_000);

  it('carries the same data as one of the published form, which says nothing of a draft', async () => {
    const drafted = decodeDataLines(await made(true));
    const lines = await made(false);
    expect(decodeDataLines(lines)).toEqual(drafted);
    expect(drafted.ok).toBe(true);
    const text = lines.join(' ');
    expect(text).toContain(ORIGIN_MESSAGES.published);
    expect(text).toContain(`Formular sofortmeldung ${version} (Testfassung)`);
    expect(text).not.toContain('Entwurf');
  }, 60_000);

  it('says so on the Erfassungsblatt', async () => {
    const parsed = parseExportMappings(structuredClone(mappingsRaw));
    const mapping = parsed.ok ? parsed.mappings[0] : undefined;
    if (!mapping) throw new Error('fixture mapping does not decode');
    const { questionnaire, form } = session;
    const { definition } = form;
    const result = buildLugImport(questionnaire, definition, mapping, { inputs: {} });
    const sheet = async () => {
      await createSheetPdf({ questionnaire, definition, mapping, result, inputs: [], mandant: '' });
      return (await linesOf()).join(' ');
    };
    mocked.drafts.clear();
    expect(await sheet()).not.toContain('Entwurf');
    mocked.drafts.add(form.definitionHash);
    expect(await sheet()).toContain(`Formular sofortmeldung ${version} (Entwurf)`);
  }, 60_000);
});
