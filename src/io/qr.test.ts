import { beispielForm, beispielRegistry, twoRoles } from '../../tests/support/sample';
import { buildPackage, decodePackage, packageText } from '../logic/dataPackage';
import { encodeDataLines } from '../logic/dataPages';
import { canonicalize } from '../logic/jcs';
import { assembleQrPayloads, qrPayloads } from '../logic/qrParts';
import { QR_GAP_MODULES, qrMatrix, rasterize, readQrCodes, type RgbaImage } from './qr';

describe('QR round trip', () => {
  it('reads back a binary payload exactly', () => {
    const payload = Uint8Array.from({ length: 300 }, (_, i) => (i * 31) % 256);
    expect(readQrCodes(rasterize([qrMatrix(payload)], 3))).toEqual([payload]);
  });

  it('finds every code on one "page"', () => {
    const payloads = [1, 2, 3, 4].map((n) =>
      Uint8Array.from({ length: 120 + n }, (_, i) => (i + n) % 256),
    );
    const found = readQrCodes(rasterize(payloads.map(qrMatrix), 3, 2));
    expect(found.map((p) => p.length).sort()).toEqual([121, 122, 123, 124]);
  });

  it('carries a whole questionnaire with its form from "paper" back into the app', () => {
    const q = twoRoles();
    const text = packageText(buildPackage(q, beispielForm()));
    const block = encodeDataLines(text, q.questionnaireId);
    const page = rasterize(
      qrPayloads(block.compressed, q.questionnaireId, block.sha256).map(qrMatrix),
      3,
      3,
    );
    const assembled = assembleQrPayloads(readQrCodes(page));
    expect(assembled.ok).toBe(true);
    if (!assembled.ok) return;
    const result = decodePackage(JSON.parse(assembled.text), beispielRegistry());
    expect(result.ok && canonicalize(result.questionnaire)).toBe(canonicalize(q));
  });
});

// Audit 2026-11-14: the last code of a PDF is usually smaller (its chunk holds the rest), and next
// to full-size codes its cell had the height of the whole row, so the aspect check dropped it —
// about one scan in five of a PDF with several codes could not be read back.
describe('a short last code next to full-size ones', () => {
  const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff);
  const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

  it.each([100, 222, 400])('is read like the others (last chunk %i bytes)', (last) => {
    const payloads = qrPayloads(
      bytes(700 + last),
      '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c',
      'ab'.repeat(32),
    );
    expect(payloads).toHaveLength(2);
    // rasterize lays the codes out like the PDF: one row, top-aligned, grid sized by the largest.
    const found = readQrCodes(rasterize(payloads.map(qrMatrix), 6, 3))
      .map(hex)
      .sort();
    expect(found).toEqual(payloads.map(hex).sort());
  });
});

// MT-35 on the Kanzlei PC (2026-11-14): of twelve photographed codes one full-size code was not
// read. A photo has about four pixels per module, and where the module edges fall between pixels
// jsQR sometimes found nothing, in every way a cell was tried. Drawn here with exact area coverage
// (the same on every computer), so the cases are fixed: each was missed before a cell was also
// tried enlarged by half.
describe('a photographed code with about four pixels per module', () => {
  /** Bytes from a fixed seed (xorshift32). */
  function seeded(seed: number, length: number): Uint8Array {
    let x = (seed * 2654435761) >>> 0 || 1;
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      x ^= x << 13;
      x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5;
      x >>>= 0;
      bytes[i] = x & 0xff;
    }
    return bytes;
  }

  /** One code with `size` px per module, shifted by (dx, dy) px; grey where a pixel is cut. */
  function photographed(matrix: boolean[][], size: number, dx: number, dy: number): RgbaImage {
    const gap = QR_GAP_MODULES * size;
    const side = Math.ceil(matrix.length * size + 2 * gap + 2);
    const cover = new Float64Array(side * side);
    matrix.forEach((row, r) =>
      row.forEach((isDark, c) => {
        if (!isDark) return;
        const [x0, y0] = [gap + dx + c * size, gap + dy + r * size];
        const [x1, y1] = [x0 + size, y0 + size];
        for (let py = Math.floor(y0); py < Math.ceil(y1); py++) {
          const h = Math.min(py + 1, y1) - Math.max(py, y0);
          for (let px = Math.floor(x0); px < Math.ceil(x1); px++) {
            const w = Math.min(px + 1, x1) - Math.max(px, x0);
            cover[py * side + px] = (cover[py * side + px] ?? 0) + w * h;
          }
        }
      }),
    );
    const data = new Uint8ClampedArray(side * side * 4);
    cover.forEach((part, i) => {
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(255 * (1 - Math.min(1, part)));
      data[i * 4 + 3] = 255;
    });
    return { data, width: side, height: side };
  }

  const payload = (seed: number) =>
    qrPayloads(seeded(seed, 1400), 'a'.repeat(32), 'b'.repeat(64))[0] ?? new Uint8Array();

  it.each([
    [1, 3.9, 0.5, 0.5],
    [1, 4.06, 0, 0],
    [1, 3.5, 0.25, 0.25],
    [2, 3.5, 0, 0],
    [2, 3.62, 0.25, 0],
    [2, 3.62, 0.75, 0],
  ])('reads seed %i at %f px per module, shifted by (%f, %f)', (seed, size, dx, dy) => {
    const code = payload(seed);
    expect(readQrCodes(photographed(qrMatrix(code), size, dx, dy))).toEqual([code]);
  });

  it('reads the same code at every phase from 3.5 to 4.5 px per module', () => {
    const code = payload(1);
    const matrix = qrMatrix(code);
    const missed: string[] = [];
    for (let step = 0; step <= 25; step++) {
      const size = 3.5 + step * 0.04;
      for (const shift of [0, 0.5]) {
        if (readQrCodes(photographed(matrix, size, shift, shift)).length === 0) {
          missed.push(`${size.toFixed(2)}/${shift}`);
        }
      }
    }
    expect(missed).toEqual([]);
  }, 60_000);
});

// Audit 2026-12-23: a pixel counted as dark below a fixed grey of 128, so on a dim photo the paper
// itself was dark, the page could not be cut into cells and no code was found.
describe('a photographed page in dim light', () => {
  const payloads = [1, 2, 3, 4].map((n) =>
    Uint8Array.from({ length: 700 }, (_, i) => (i * 37 + n * 11 + (i >> 5)) & 0xff),
  );
  const page = rasterize(payloads.map(qrMatrix), 3, 2);
  const sorted = (all: readonly Uint8Array[]) => all.map((b) => Array.from(b).join()).sort();

  /** The page with the greys of paper and ink that `light` gives for each pixel. */
  function lit(light: (x: number, y: number) => readonly [number, number]): RgbaImage {
    const data = new Uint8ClampedArray(page.data);
    for (let y = 0; y < page.height; y++) {
      for (let x = 0; x < page.width; x++) {
        const at = (y * page.width + x) * 4;
        const [paper, ink] = light(x, y);
        data[at] = data[at + 1] = data[at + 2] = page.data[at] === 0 ? ink : paper;
      }
    }
    return { ...page, data };
  }

  it.each([
    [255, 0],
    [150, 30],
    [125, 30],
    [115, 20],
    [70, 15],
    // Pale print: the ink lies above the share of the paper's grey, but below the mid-grey.
    [170, 112],
    [150, 100],
  ])('reads all four codes on paper of grey %i with ink of grey %i', (paper, ink) => {
    expect(sorted(readQrCodes(lit(() => [paper, ink])))).toEqual(sorted(payloads));
  });

  // Uneven toner or light: some codes lie below the share of the paper's grey, the others only below
  // the mid-grey, and one code found kept the others from being tried.
  it.each<[string, (y: number) => readonly [number, number]]>([
    ['in pale print', () => [180, 120]],
    ['with ink that fades in the lower half', (y) => [180, y < 0.5 ? 90 : 120]],
    ['with a slight gradient of light', (y) => [220 - 45 * y, 100 + 20 * y]],
    // On white paper ink above the mid-grey was white for both cuts.
    ['of white paper with ink that fades in the lower half', (y) => [255, y < 0.5 ? 60 : 135]],
    ['of white paper with ink above the mid-grey', () => [255, 135]],
  ])('reads all six codes of a page %s', (_, light) => {
    const six = [1, 2, 3, 4, 5, 6].map((n) =>
      Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + n * 11 + (i >> 5)) & 0xff),
    );
    const pale = rasterize(six.map(qrMatrix), 3, 3);
    pale.data.forEach((value, i) => {
      if (i % 4 === 3) return;
      const [paper, ink] = light(Math.floor(i / 4 / pale.width) / pale.height);
      pale.data[i] = value === 0 ? ink : paper;
    });
    expect(sorted(readQrCodes(pale))).toEqual(sorted(six));
  });

  // The edge between two rows of codes, and across a row or a column of them.
  it.each([0.25, 0.4, 0.5, 0.6, 0.75])(
    'reads them with a shadow from %f of the page on',
    (edge) => {
      const [bright, shadow] = [
        [220, 30],
        [110, 20],
      ] as const;
      const below = lit((_, y) => (y < page.height * edge ? bright : shadow));
      expect(sorted(readQrCodes(below))).toEqual(sorted(payloads));
      const beside = lit((x) => (x < page.width * edge ? bright : shadow));
      expect(sorted(readQrCodes(beside))).toEqual(sorted(payloads));
    },
  );

  it('reads them with light that falls off across the page', () => {
    const slope = lit((x, y) => {
      const paper = 230 - 150 * ((x + y) / (page.width + page.height));
      return [paper, paper * 0.2];
    });
    expect(sorted(readQrCodes(slope))).toEqual(sorted(payloads));
  });

  it('does not take a dark table for paper: ink beside it stays dark', () => {
    // A sheet below the mid-grey, so only the cut against the paper finds the codes. The table lies
    // at its left edge and is darker than the ink: taken for paper, it would make the ink beside it
    // count as white and cut the left code short. The codes are small against the sheet, so that
    // what is cut off is more than the margin a cell gets.
    const small = [1, 2].map((n) =>
      Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + n) & 0xff),
    );
    const codes = small.map(qrMatrix);
    const [scale, side, table, gap] = [3, 480, 40, 9];
    const pitch = ((codes[0]?.length ?? 0) + QR_GAP_MODULES) * scale;
    const width = table + gap + 2 * pitch;
    const data = new Uint8ClampedArray(width * side * 4).fill(255);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < width; x++) {
        const across = x - table - gap;
        const row = codes[Math.floor(across / pitch)]?.[Math.floor((y - 100) / scale)];
        const ink = row?.[Math.floor((across % pitch) / scale)] ?? false;
        // Wood grain: stripes of two dark greys.
        const grain = y % 9 < 4 ? 15 : 30;
        const at = (y * width + x) * 4;
        data[at] = data[at + 1] = data[at + 2] = x < table ? grain : ink ? 35 : 120;
      }
    }
    expect(sorted(readQrCodes({ data, width, height: side }))).toEqual(sorted(small));
  });
});
