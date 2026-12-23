// Limits of the PDF reader, audit 2026-12-23 cycle 9: pages beyond the limit were skipped without
// a word, and so was a page that could not be drawn. With a stand-in for pdf.js.
import { readFileSync } from 'node:fs';
import {
  MAX_PDF_PAGES,
  pageLimitNote,
  readPdfText,
  renderPdfPages,
  type PdfJsLike,
} from '../../src/io/pdfReader';

function fake(pages: number, opened: number[] = []): PdfJsLike {
  return {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: pages,
        getPage: (n: number) => {
          opened.push(n);
          return Promise.resolve({
            getTextContent: () => Promise.resolve({ items: [] }),
            getViewport: () => ({ width: 100, height: 100 }),
            render: () => ({ promise: Promise.resolve() }),
            cleanup: () => undefined,
          });
        },
        getMetadata: () => Promise.resolve({}),
      }),
      destroy: () => Promise.resolve(),
    }),
  };
}

describe('the page limit of the PDF reader', () => {
  it('is named once a PDF has more pages than are read', () => {
    expect(pageLimitNote(MAX_PDF_PAGES)).toBeUndefined();
    expect(pageLimitNote(MAX_PDF_PAGES + 1)).toBe(
      'Gelesen wurden nur die ersten 80 von 81 Seiten.',
    );
  });

  it('reads the first pages and hands back how many there are', async () => {
    const opened: number[] = [];
    const text = await readPdfText(fake(MAX_PDF_PAGES + 1, opened), new Uint8Array(1));
    expect(opened).toHaveLength(MAX_PDF_PAGES);
    expect(pageLimitNote(text.pages)).toBeDefined();
  });

  it('is said by the import with every outcome', () => {
    const actions = readFileSync('src/ui/pdfActions.ts', 'utf8');
    expect(actions).toContain('const limit = pageLimitNote(text.pages);');
    expect(actions.match(/\.\.\.limitNotes/g)).toHaveLength(3);
  });
});

describe('a page that cannot be drawn', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is an error with its reason, not a page left out', async () => {
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });
    await expect(renderPdfPages(fake(1), new Uint8Array(1), () => 1)).rejects.toThrow(
      'Canvas not available',
    );
  });
});
