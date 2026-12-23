// The text of a written PDF piece by piece, for checks on where a page ends.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface Piece {
  page: number;
  y: number;
  text: string;
  font: string;
}

/** The height at which the writers draw the footer of every page. */
export const FOOTER_Y = 28;

/** Every piece of text, its height on the page and its font, page by page. */
export async function pieces(bytes: Uint8Array): Promise<Piece[]> {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const found: Piece[] = [];
  for (let page = 1; page <= doc.numPages; page++) {
    const content = await (await doc.getPage(page)).getTextContent();
    for (const item of content.items) {
      if ('str' in item && item.str.trim() !== '') {
        found.push({ page, y: item.transform[5] ?? 0, text: item.str, font: item.fontName });
      }
    }
  }
  return found;
}

/** The lowest piece of each page above the footer: what the page ends with. */
export function pageEnds(found: readonly Piece[]): Piece[] {
  const pages = [...new Set(found.map((piece) => piece.page))];
  return pages.flatMap((page) => {
    const body = found.filter((piece) => piece.page === page && piece.y !== FOOTER_Y);
    return body.length === 0 ? [] : [body.reduce((low, piece) => (piece.y < low.y ? piece : low))];
  });
}
