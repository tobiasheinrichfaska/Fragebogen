// QR codes: module matrix for drawing (qrcode-generator, MIT) and reading codes from an image
// (jsQR, Apache-2.0). jsQR decodes ONE code per image and finds none at all when several are
// visible (probed 2026-10-30). The page layout therefore keeps wide white gaps between codes, and
// reading first cuts the image along white rows and columns into cells, each decoded on its own;
// the whole image is tried last (a photo of a single code). A cell jsQR cannot read is tried again
// in black and white and at half size (full-page scans, 2026-11-08) and enlarged by half (photos
// with about four pixels per module, 2026-11-14).
import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';

/** Error correction M: about 15 % of a code may be damaged (fold, stain) and it still reads. */
export const QR_ERROR_CORRECTION = 'M';
/**
 * White gap between printed codes, in modules: wide enough to cut the image apart, and more than
 * the quiet zone of 4 modules scanners need (ISO/IEC 18004).
 */
export const QR_GAP_MODULES = 12;
const MAX_CELLS = 60;
/** Dark or not: below the share of the paper's grey (darkMask), in a second cut below the mid-grey. */
const MID_GREY = 128;
const DARK_SHARE = 0.65;
/** Blocks along the image's shorter side, each with a paper grey of its own. */
const PAPER_BLOCKS = 12;

/** true = dark module; rows of the square matrix without quiet zone. */
export function qrMatrix(payload: Uint8Array): boolean[][] {
  const code = qrcode(0, QR_ERROR_CORRECTION);
  // Byte mode maps every char code to one byte (char & 0xff), so a binary string keeps the bytes.
  code.addData(String.fromCharCode(...payload), 'Byte');
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) => code.isDark(row, col)),
  );
}

export interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** All distinct QR payloads in an image (RGBA). */
export function readQrCodes(image: RgbaImage): Uint8Array[] {
  const grey = greyOf(image);
  const dark = darkMask(grey, image.width, image.height);
  const read = readCells(image, dark, []);
  // Pale print can lie above the share of the paper's grey and still below the mid-grey, on an
  // unevenly lit or printed page some codes only. What the first cut read is not read again.
  const plain = Uint8Array.from(grey, (value) => (value < MID_GREY ? 1 : 0));
  if (!sameBytes(plain, dark)) read.push(...readCells(image, plain, read));
  const found = read
    .map(({ code }) => code)
    .filter((code, i, all) => all.findIndex((other) => sameBytes(other, code)) === i);
  if (found.length > 0) return found;
  const code = decode(crop(image, { left: 0, top: 0, width: image.width, height: image.height }));
  return code ? [code] : [];
}

interface ReadCell {
  box: Box;
  code: Uint8Array;
}

/** The codes of the cells the image falls into along the white of `dark`, but for those `known`. */
function readCells(image: RgbaImage, dark: Uint8Array, known: readonly ReadCell[]): ReadCell[] {
  return cells(dark, image.width, image.height)
    .slice(0, MAX_CELLS)
    .filter((cell) => !known.some(({ box }) => holdsCentre(box, cell)))
    .flatMap((box) => {
      const code = decodeCell(image, dark, box);
      return code ? [{ box, code }] : [];
    });
}

/** Whether both boxes show the same code; their margins may overlap those of the codes beside. */
function holdsCentre(box: Box, cell: Box): boolean {
  const x = cell.left + cell.width / 2 - box.left;
  const y = cell.top + cell.height / 2 - box.top;
  return x >= 0 && x < box.width && y >= 0 && y < box.height;
}

/**
 * One cell, four ways: as it is (jsQR binarises locally), in black and white
 * (darkMask), at half size, enlarged by half. On full-page scans at 200, 300 and 600 dpi each of the
 * first three alone missed codes, the three together none of 330 (probe 2026-11-08;
 * tests/io/qrScan.test.ts). Photos with about four pixels per module still lost a code now and then
 * (MT-35 on the Kanzlei PC, 2026-11-14: 11 of 12): jsQR samples the modules at a phase that falls
 * on their edges; enlarged by half, all 39 such codes of a sweep from 2 to 4 pixels per point were
 * read (one-off probe 2026-11-14, not a test). src/io/qr.test.ts keeps six fixed cases and one code
 * swept from 3.5 to 4.5 pixels per module.
 */
function decodeCell(image: RgbaImage, dark: Uint8Array, box: Box): Uint8Array | undefined {
  const cell = crop(image, box);
  return (
    decode(cell) ??
    decode(blackAndWhite(dark, image.width, box)) ??
    decode(halved(cell)) ??
    decode(enlarged(cell, 1.5))
  );
}

function decode(image: RgbaImage): Uint8Array | undefined {
  const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
  return code ? Uint8Array.from(code.binaryData) : undefined;
}

function crop(image: RgbaImage, box: Box): RgbaImage {
  const data = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.top + y) * image.width + box.left) * 4;
    data.set(image.data.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return { data, width: box.width, height: box.height };
}

function blackAndWhite(dark: Uint8Array, width: number, box: Box): RgbaImage {
  const data = new Uint8ClampedArray(box.width * box.height * 4).fill(255);
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      if (!dark[(box.top + y) * width + box.left + x]) continue;
      const at = (y * box.width + x) * 4;
      data[at] = data[at + 1] = data[at + 2] = 0;
    }
  }
  return { data, width: box.width, height: box.height };
}

/** Every 2 × 2 pixels averaged into one grey pixel. */
function halved(image: RgbaImage): RgbaImage {
  const width = Math.floor(image.width / 2);
  const height = Math.floor(image.height / 2);
  const data = new Uint8ClampedArray(width * height * 4);
  const luminance = (x: number, y: number) => {
    const at = (y * image.width + x) * 4;
    return (
      0.299 * (image.data[at] ?? 255) +
      0.587 * (image.data[at + 1] ?? 255) +
      0.114 * (image.data[at + 2] ?? 255)
    );
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const grey =
        (luminance(2 * x, 2 * y) +
          luminance(2 * x + 1, 2 * y) +
          luminance(2 * x, 2 * y + 1) +
          luminance(2 * x + 1, 2 * y + 1)) /
        4;
      const at = (y * width + x) * 4;
      data[at] = data[at + 1] = data[at + 2] = grey;
      data[at + 3] = 255;
    }
  }
  return { data, width, height };
}

/** The image larger by `factor`, in grey, each pixel interpolated between its four neighbours. */
function enlarged(image: RgbaImage, factor: number): RgbaImage {
  const width = Math.round(image.width * factor);
  const height = Math.round(image.height * factor);
  const grey = new Float64Array(image.width * image.height);
  for (let i = 0; i < grey.length; i++) {
    grey[i] =
      0.299 * (image.data[i * 4] ?? 255) +
      0.587 * (image.data[i * 4 + 1] ?? 255) +
      0.114 * (image.data[i * 4 + 2] ?? 255);
  }
  const at = (x: number, y: number) => grey[y * image.width + x] ?? 255;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(image.height - 1, Math.max(0, (y + 0.5) / factor - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(image.height - 1, y0 + 1);
    const dy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(image.width - 1, Math.max(0, (x + 0.5) / factor - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(image.width - 1, x0 + 1);
      const dx = sx - x0;
      const value =
        at(x0, y0) * (1 - dx) * (1 - dy) +
        at(x1, y0) * dx * (1 - dy) +
        at(x0, y1) * (1 - dx) * dy +
        at(x1, y1) * dx * dy;
      const to = (y * width + x) * 4;
      data[to] = data[to + 1] = data[to + 2] = value;
      data[to + 3] = 255;
    }
  }
  return { data, width, height };
}

/** The luminance of every pixel. */
function greyOf({ data, width, height }: RgbaImage): Float32Array {
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i++) {
    grey[i] =
      0.299 * (data[i * 4] ?? 255) +
      0.587 * (data[i * 4 + 1] ?? 255) +
      0.114 * (data[i * 4 + 2] ?? 255);
  }
  return grey;
}

/**
 * 1 for a dark pixel, 0 otherwise. Dark is measured against the paper around the pixel: on a dim or
 * half-shaded photo the paper itself lies below the mid-grey (audit 2026-12-23), so each block takes
 * its brightest pixel as the paper. At a shadow's edge the darker neighbour block counts. A block
 * without any paper (ink, a dark table) is measured against half the brightest of the image instead,
 * so it stays dark. On paper darker than about 197 the limit lies below the mid-grey, so pale print
 * there may be missed (readQrCodes therefore also cuts at the mid-grey).
 */
function darkMask(grey: Float32Array, width: number, height: number): Uint8Array {
  const side = Math.max(1, Math.ceil(Math.min(width, height) / PAPER_BLOCKS));
  const columns = Math.ceil(width / side);
  const rows = Math.ceil(height / side);
  const paper = new Float32Array(columns * rows);
  let brightest = 0;
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor(y / side) * columns;
    for (let x = 0; x < width; x++, i++) {
      const luminance = grey[i] ?? 255;
      const block = row + Math.floor(x / side);
      if (luminance > (paper[block] ?? 0)) paper[block] = luminance;
      if (luminance > brightest) brightest = luminance;
    }
  }
  const limits = paper.map((_, block) => {
    const [column, row] = [block % columns, Math.floor(block / columns)];
    let around = brightest;
    for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
      for (let c = Math.max(0, column - 1); c <= Math.min(columns - 1, column + 1); c++) {
        around = Math.min(around, paper[r * columns + c] ?? brightest);
      }
    }
    return DARK_SHARE * Math.max(around, brightest / 2);
  });
  const mask = new Uint8Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor(y / side) * columns;
    for (let x = 0; x < width; x++, i++) {
      mask[i] = (grey[i] ?? 255) < (limits[row + Math.floor(x / side)] ?? MID_GREY) ? 1 : 0;
    }
  }
  return mask;
}

/** Content bands separated by white runs at least `minGap` long (projection profile). */
function bands(profile: readonly number[], minGap: number): [number, number][] {
  const result: [number, number][] = [];
  let start = -1;
  let white = 0;
  profile.forEach((count, i) => {
    if (count > 0) {
      if (start < 0) start = i;
      white = 0;
    } else if (start >= 0) {
      white++;
      if (white >= minGap) {
        result.push([start, i - white]);
        start = -1;
        white = 0;
      }
    }
  });
  if (start >= 0) result.push([start, profile.length - 1 - white]);
  return result;
}

/**
 * Cuts the image into cells along white rows, then white columns within each row band, and trims
 * each cell to its own dark rows.
 */
function cells(dark: Uint8Array, width: number, height: number): Box[] {
  const minGap = Math.max(4, Math.round(Math.min(width, height) * 0.012));
  const rows = Array.from({ length: height }, (_, y) => {
    let count = 0;
    for (let x = 0; x < width; x++) count += dark[y * width + x] ?? 0;
    return count;
  });
  const boxes: Box[] = [];
  for (const [top, bottom] of bands(rows, minGap)) {
    const columns = Array.from({ length: width }, (_, x) => {
      let count = 0;
      for (let y = top; y <= bottom; y++) count += dark[y * width + x] ?? 0;
      return count;
    });
    for (const [left, right] of bands(columns, minGap)) {
      // The cell's own dark rows: a code shorter than its row (the last, smaller one) would keep the
      // row's height and fail the square check (audit 2026-11-14: it was never read from a scan).
      const darkRow = (y: number) => {
        for (let x = left; x <= right; x++) if (dark[y * width + x]) return true;
        return false;
      };
      let cellTop = top;
      while (cellTop < bottom && !darkRow(cellTop)) cellTop++;
      let cellBottom = bottom;
      while (cellBottom > cellTop && !darkRow(cellBottom)) cellBottom--;
      const w = right - left + 1;
      const h = cellBottom - cellTop + 1;
      // Codes are roughly square and not tiny; text lines and specks are skipped.
      if (w < 21 || h < 21 || w > h * 1.6 || h > w * 1.6) continue;
      const margin = Math.round(Math.max(w, h) * 0.1);
      const x0 = Math.max(0, left - margin);
      const y0 = Math.max(0, cellTop - margin);
      boxes.push({
        left: x0,
        top: y0,
        width: Math.min(width, right + margin + 1) - x0,
        height: Math.min(height, cellBottom + margin + 1) - y0,
      });
    }
  }
  return boxes;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Renders matrices onto one white RGBA image (tests, previews) with the printed gaps. */
export function rasterize(
  matrices: readonly boolean[][][],
  scale: number,
  columns = matrices.length,
): RgbaImage {
  const size = Math.max(...matrices.map((m) => m.length));
  const cell = size + QR_GAP_MODULES;
  const rows = Math.ceil(matrices.length / columns);
  const width = (columns * cell + QR_GAP_MODULES) * scale;
  const height = (rows * cell + QR_GAP_MODULES) * scale;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  matrices.forEach((matrix, i) => {
    const originX = ((i % columns) * cell + QR_GAP_MODULES) * scale;
    const originY = (Math.floor(i / columns) * cell + QR_GAP_MODULES) * scale;
    matrix.forEach((row, r) =>
      row.forEach((isDark, c) => {
        if (!isDark) return;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const at = ((originY + r * scale + dy) * width + originX + c * scale + dx) * 4;
            data[at] = 0;
            data[at + 1] = 0;
            data[at + 2] = 0;
          }
        }
      }),
    );
  });
  return { data, width, height };
}
