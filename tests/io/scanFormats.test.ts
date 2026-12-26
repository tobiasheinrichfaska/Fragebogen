// Scans of the QR pages in the picture formats of office scanners (audit 2026-12-26): black and
// white (CCITT G4, JBIG2) and JPEG 2000 were an empty page, because pdf.js loads the decoders from an
// address and the app has none. Read here as in the app: pdf.js's worker with the decoders the build
// puts into it, no WebAssembly. The built file itself: tests/e2e/scan.spec.ts.
// The scans are described in tests/fixtures/scans/README.md.
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBundledDecoders } from '../../src/build/pdfDecoders';
import { renderPdfPages, undecodedPicturesNote, type PdfJsLike } from '../../src/io/pdfReader';
import { readQrCodes } from '../../src/io/qr';
import { MAX_IMAGE_PIXELS } from '../../src/logic/imageSize';
import { assembleQrPayloads } from '../../src/logic/qrParts';

const PDFJS = pdfjs as unknown as PdfJsLike;
const PACKAGE = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const scan = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../fixtures/scans/${name}`, import.meta.url)));

interface CanvasMaker {
  create(width: number, height: number): { canvas: HTMLCanvasElement };
}
type WorkerHolder = { pdfjsWorker?: unknown };

let folder = '';
beforeAll(async () => {
  // The worker first: pdf.js keeps the one it finds when it opens the first PDF.
  folder = mkdtempSync(join(tmpdir(), 'fragebogen-pdfjs-'));
  const file = join(folder, 'worker.mjs');
  const code = readFileSync(join(PACKAGE, 'build/pdf.worker.min.mjs'), 'utf8');
  writeFileSync(file, withBundledDecoders(code, pathToFileURL(join(PACKAGE, 'wasm/')).href));
  (globalThis as WorkerHolder).pdfjsWorker = await import(pathToFileURL(file).href);
  // Node's canvas of pdf.js for the two ways the reader and pdf.js make one in a browser.
  const doc = await pdfjs.getDocument({ data: scan('qr-ccitt-g4.pdf'), verbosity: 0 }).promise;
  const maker = doc.canvasFactory as unknown as CanvasMaker;
  await doc.cleanup();
  const canvas = (width: number, height: number) => maker.create(width, height).canvas;
  vi.stubGlobal('document', { createElement: () => canvas(1, 1) });
  // Called with `new`; a function that returns an object gives that object.
  vi.stubGlobal('OffscreenCanvas', function (width: number, height: number) {
    return canvas(width, height);
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  delete (globalThis as WorkerHolder).pdfjsWorker;
  rmSync(folder, { recursive: true, force: true });
});

/** The picture of a scan in a page of its own, with other entries or other bytes. */
async function withPicture(
  name: string,
  entries: Record<string, unknown>,
  change: (bytes: Uint8Array) => Uint8Array = (bytes) => bytes,
): Promise<Uint8Array> {
  const from = await PDFDocument.load(scan(name));
  const doc = await PDFDocument.create();
  doc.addPage();
  const [page] = await doc.copyPages(from, [0]);
  if (!page) throw new Error('no page');
  doc.addPage(page);
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    const dict = 'dict' in object ? (object as { dict: Map<PDFName, unknown> }).dict : undefined;
    if (!dict || String(dict.get(PDFName.of('Subtype'))) !== '/Image') continue;
    const kept = Object.fromEntries(
      [
        'Type',
        'Subtype',
        'Width',
        'Height',
        'Filter',
        'DecodeParms',
        'ColorSpace',
        'BitsPerComponent',
      ]
        .map((key) => [key, dict.get(PDFName.of(key))])
        .filter(([, value]) => value !== undefined),
    ) as Record<string, never>;
    const bytes = (object as unknown as { contents: Uint8Array }).contents;
    doc.context.assign(ref, doc.context.stream(change(bytes), { ...kept, ...entries } as never));
  }
  return doc.save({ useObjectStreams: false });
}

const readBack = async (bytes: Uint8Array, side?: number) => {
  const { results, undecoded } = await renderPdfPages(PDFJS, bytes, readQrCodes, undefined, side);
  const read = assembleQrPayloads(results.flat());
  return {
    undecoded,
    questionnaire: read.ok
      ? (JSON.parse(read.text) as { questionnaire: unknown }).questionnaire
      : read.issue,
  };
};
const whole = () => ({
  undecoded: [],
  questionnaire: JSON.parse(
    readFileSync(new URL('../golden/beispiel-1.0.0/zwei-rollen.json', import.meta.url), 'utf8'),
  ) as unknown,
});
const STENCIL = { ImageMask: true, BitsPerComponent: 1, ColorSpace: undefined };

describe('a scan of the QR page', () => {
  it.each(['qr-ccitt-g4.pdf', 'qr-jbig2.pdf', 'qr-jpeg2000.pdf'])(
    'is read from %s',
    async (name) => {
      expect(await readBack(scan(name))).toEqual(whole());
    },
    60_000,
  );

  it('is read where the scanner stores the black dots as a stencil', async () => {
    expect(await readBack(await withPicture('qr-ccitt-g4.pdf', STENCIL))).toEqual(whole());
  }, 60_000);
});

describe('a picture that cannot be decoded', () => {
  const noise = (bytes: Uint8Array) => bytes.map((_, i) => (i * 37 + 11) & 0xff);
  const huge = { Width: 20_000, Height: MAX_IMAGE_PIXELS / 20_000 + 1 };

  it.each<[string, () => Promise<Uint8Array>]>([
    ['damaged JPEG 2000', () => withPicture('qr-jpeg2000.pdf', {}, noise)],
    ['damaged JBIG2', () => withPicture('qr-jbig2.pdf', {}, noise)],
    ['a damaged JBIG2 stencil', () => withPicture('qr-jbig2.pdf', STENCIL, noise)],
    ['a picture above the size limit', () => withPicture('qr-ccitt-g4.pdf', huge)],
  ])(
    'is found on its page: %s',
    async (_, make) => {
      // Drawn small: there is nothing to find.
      expect(await readBack(await make(), 200)).toEqual({
        undecoded: [2],
        questionnaire: 'noCodes',
      });
    },
    60_000,
  );

  it('is named with its cause and the way out', () => {
    expect(undecodedPicturesNote([])).toBeUndefined();
    expect(undecodedPicturesNote([2])).toBe(
      'Die App kann das Bild auf Seite 2 dieser PDF nicht lesen. Das liegt am Bildformat des Scans, oder das Bild ist beschädigt oder zu groß. Bitte in Graustufen oder in Farbe scannen (300 dpi, wenn möglich als JPEG) oder die QR-Codes fotografieren.',
    );
    expect(undecodedPicturesNote([1, 3])).toContain('die Bilder auf den Seiten 1, 3 dieser PDF');
    expect(undecodedPicturesNote(Array.from({ length: 12 }, (_, i) => i + 1))).toContain(
      'Seiten 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 und weiteren dieser PDF',
    );
  });
});
