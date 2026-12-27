// Reading PDFs with pdf.js (passed in: the browser build in the app, the legacy build in Node
// tests). Text is grouped into visual lines by y position — the data pages are decoded from that.
// Clues of later editing (an appended update, a foreign producer) become warnings; for scans the
// pages are rendered to images and searched for QR codes.
import { MAX_IMAGE_PIXELS } from '../logic/imageSize';
import type { RgbaImage } from './qr';

/** Pages whose text is read: the data pages come last, and a monthly report of 100 people has over 100. */
export const MAX_PDF_PAGES = 300;
/** Pages drawn to look for QR codes: each takes a second or so. */
export const MAX_SCAN_PAGES = 80;

/** What the import says when a PDF has more pages than are read; undefined when all were read. */
export function pageLimitNote(pages: number, limit = MAX_PDF_PAGES): string | undefined {
  return pages > limit ? `Gelesen wurden nur die ersten ${limit} von ${pages} Seiten.` : undefined;
}
const APP_PRODUCER = /^Fragebogen \d+\.\d+\.\d+/;

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
}

interface PageLike {
  getTextContent(): Promise<{ items: unknown[] }>;
  getViewport(options: { scale: number }): { width: number; height: number };
  render(options: { canvasContext: unknown; viewport: unknown; canvas?: unknown }): {
    promise: Promise<void>;
  };
  cleanup(): void;
}

interface DocumentLike {
  numPages: number;
  getPage(n: number): Promise<PageLike>;
  getMetadata(): Promise<{ info?: Record<string, unknown> }>;
}

export interface PdfJsLike {
  getDocument(options: Record<string, unknown>): {
    promise: Promise<DocumentLike>;
    destroy(): Promise<void>;
  };
}

export interface PdfText {
  lines: string[];
  pages: number;
  producer?: string;
}

function open(pdfjs: PdfJsLike, bytes: Uint8Array, password?: string) {
  return pdfjs.getDocument({
    data: bytes.slice(),
    ...(password === undefined ? {} : { password }),
    // The Content-Security-Policy allows no WebAssembly; the build puts pdf.js's JavaScript decoders
    // for black-and-white and JPEG 2000 scans into the file (src/build/pdfDecoders.ts).
    useWasm: false,
    // An image inside a scanned PDF above this is not decoded (audit 2026-11-14, X5): pdf.js has no
    // limit of its own, and a small file can claim a picture of several gigabytes.
    maxImageSize: MAX_IMAGE_PIXELS,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
}

export type PdfPasswordIssue = 'needed' | 'wrong';

/**
 * A protected PDF (Tobias 2026-11-06): pdf.js rejects with a PasswordException — code 1 without a
 * password, code 2 with a wrong one. Anything else is no password matter.
 */
export function passwordIssue(error: unknown): PdfPasswordIssue | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  if ((error as { name?: unknown }).name !== 'PasswordException') return undefined;
  return (error as { code?: unknown }).code === 2 ? 'wrong' : 'needed';
}

export async function readPdfText(
  pdfjs: PdfJsLike,
  bytes: Uint8Array,
  password?: string,
): Promise<PdfText> {
  const task = open(pdfjs, bytes, password);
  try {
    const pdf = await task.promise;
    const lines: string[] = [];
    const count = Math.min(pdf.numPages, MAX_PDF_PAGES);
    for (let n = 1; n <= count; n++) {
      const page = await pdf.getPage(n);
      lines.push(...groupLines((await page.getTextContent()).items));
      page.cleanup();
    }
    const info = (await pdf.getMetadata()).info;
    const producer = typeof info?.Producer === 'string' ? info.Producer : undefined;
    return { lines, pages: pdf.numPages, ...(producer === undefined ? {} : { producer }) };
  } finally {
    await task.destroy();
  }
}

/** Groups text pieces into visual lines (top to bottom, left to right). */
export function groupLines(items: readonly unknown[]): string[] {
  const pieces = items.filter(
    (item): item is TextItemLike =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as TextItemLike).str === 'string' &&
      (item as TextItemLike).str.length > 0,
  );
  const rows = new Map<number, TextItemLike[]>();
  for (const piece of pieces) {
    const y = Math.round((piece.transform[5] ?? 0) * 2) / 2;
    let key = y;
    for (const known of rows.keys()) if (Math.abs(known - y) < 1.5) key = known;
    rows.set(key, [...(rows.get(key) ?? []), piece]);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, row]) => {
      row.sort((a, b) => (a.transform[4] ?? 0) - (b.transform[4] ?? 0));
      let text = '';
      let end = -Infinity;
      for (const piece of row) {
        const x = piece.transform[4] ?? 0;
        if (text && x - end > 1 && !/\s$/.test(text) && !/^\s/.test(piece.str)) text += ' ';
        text += piece.str;
        end = x + piece.width;
      }
      return text;
    });
}

export type EditClue = 'appendedUpdate' | 'foreignProducer';

export const EDIT_CLUE_MESSAGES: Readonly<Record<EditClue, string>> = {
  appendedUpdate:
    'Die PDF wurde nach dem Erstellen verändert oder ergänzt (zum Beispiel kommentiert oder signiert). Geprüft werden trotzdem die Datenseiten.',
  foreignProducer:
    'Die PDF wurde mit einem anderen Programm neu gespeichert. Geprüft werden trotzdem die Datenseiten.',
};

/** Hints that a PDF was changed after the app wrote it — never proof, only a warning. */
export function editClues(bytes: Uint8Array, producer: string | undefined): EditClue[] {
  const clues: EditClue[] = [];
  let eof = 0;
  for (let i = 0; i + 4 < bytes.length; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x25 &&
      bytes[i + 2] === 0x45 &&
      bytes[i + 3] === 0x4f &&
      bytes[i + 4] === 0x46
    )
      eof++;
  }
  if (eof > 1) clues.push('appendedUpdate');
  if (producer !== undefined && !APP_PRODUCER.test(producer)) clues.push('foreignProducer');
  return clues;
}

/**
 * Pixels on the long side of a page or photo searched for QR codes: about 6 px per printed module
 * (0.5 mm) on A4. At 2400 px (4 px per module) a full-page scan lost 2 to 4 of 11 codes, and a
 * 600-dpi scan more than a 300-dpi one (bug 2026-11-08, found automating MT-34).
 */
export const QR_SEARCH_SIDE = 3600;

/**
 * What pdf.js says about a picture it leaves out: unknown, damaged, or above `maxImageSize`. It
 * draws such a page without the picture and tells nobody; the build passes its warnings on
 * (src/build/pdfDecoders.ts, audit 2026-12-26).
 */
const PICTURE_LEFT_OUT = /^Unable to decode |^Image exceeded |\b(?:Jbig2|Jpx|Jpeg)Error\b/;

type WarningHolder = { pdfjsWarning?: ((message: string) => void) | undefined };

export interface RenderedPages<T> {
  results: T[];
  /** Pages with a picture that pdf.js left out. */
  undecoded: number[];
}

/**
 * Renders the pages one at a time for the QR search and hands each image to `read`, so only one
 * page image is held at once (browser only: needs a canvas).
 */
export async function renderPdfPages<T>(
  pdfjs: PdfJsLike,
  bytes: Uint8Array,
  read: (image: RgbaImage) => T,
  password?: string,
  longestSide = QR_SEARCH_SIDE,
): Promise<RenderedPages<T>> {
  const task = open(pdfjs, bytes, password);
  const undecoded = new Set<number>();
  let drawn = 0;
  const holder = globalThis as WarningHolder;
  holder.pdfjsWarning = (message) => {
    if (PICTURE_LEFT_OUT.test(message)) undecoded.add(drawn);
  };
  try {
    const pdf = await task.promise;
    const results: T[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_SCAN_PAGES); n++) {
      drawn = n;
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: longestSide / Math.max(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas not available');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, viewport, canvas }).promise;
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      results.push(read({ data: data.data, width: data.width, height: data.height }));
      page.cleanup();
      canvas.width = 0;
      canvas.height = 0;
    }
    return { results, undecoded: [...undecoded] };
  } finally {
    holder.pdfjsWarning = undefined;
    await task.destroy();
  }
}

const MAX_PAGES_NAMED = 10;

/** What the import says about pictures left out; undefined when there are none. */
export function undecodedPicturesNote(pages: readonly number[]): string | undefined {
  if (pages.length === 0) return undefined;
  const named = pages.slice(0, MAX_PAGES_NAMED).join(', ');
  const where =
    pages.length === 1
      ? `das Bild auf Seite ${named}`
      : `die Bilder auf den Seiten ${named}${pages.length > MAX_PAGES_NAMED ? ' und weiteren' : ''}`;
  return `Die App kann ${where} dieser PDF nicht lesen. Das liegt am Bildformat des Scans, oder das Bild ist beschädigt oder zu groß. Bitte in Graustufen oder in Farbe scannen (300 dpi, wenn möglich als JPEG) oder die QR-Codes fotografieren.`;
}

/** A photo or scan image as RGBA, scaled down to `longestSide` (browser only). */
export async function imageFileToRgba(
  file: Blob,
  longestSide = QR_SEARCH_SIDE,
): Promise<RgbaImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, longestSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas not available');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  return { data: data.data, width: data.width, height: data.height };
}
