// The picture decoders of pdf.js inside the single file (audit 2026-12-26): pdf.js loads the code
// for black-and-white scans (CCITT G4, JBIG2) and JPEG 2000 from an address of its own. The app is
// one file without connections, so such a scan of the QR pages showed an empty page. The build puts
// pdf.js's own JavaScript versions of the decoders (`*_nowasm_fallback.js`) into its worker code and
// points the one place that loads them there. No WebAssembly, so the Content-Security-Policy stays
// as it is. The build also passes pdf.js's warnings on to the reader, which could not tell a picture
// left out from an empty page. Every step throws when an update of pdf.js changes those places.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The worker file the app imports (src/ui/pdfActions.ts), below node_modules: the „legacy“ build, for
 * browsers a year or two old.
 */
export const WORKER_FILE = 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';

/** pdf.js's own names of its decoders without WebAssembly, in its folder `wasm`. */
export const DECODER_FILES: readonly string[] = [
  'jbig2_nowasm_fallback.js',
  'openjpeg_nowasm_fallback.js',
];

/** Their licences, which ask to go with every copy. */
export const LICENSE_FILES: readonly string[] = [
  'LICENSE_JBIG2',
  'LICENSE_PDFJS_JBIG2',
  'LICENSE_OPENJPEG',
  'LICENSE_PDFJS_OPENJPEG',
];

/** import(`${WasmImage.#wasmUrl}${this._noWasmFilename}`), with the comments for bundlers. */
const LOAD =
  /\bimport\(\s*(?:\/\*[^*]*\*\/\s*)*`\$\{WasmImage\.#[\w$]+\}\$\{this\._noWasmFilename\}`\s*\)/g;
const WARN = /\bfunction warn\((\w+)\)\s*\{/g;
const NAMED = /\b_noWasmFilename\s*=\s*"([^"]*)"/g;

/**
 * The worker code of pdf.js with its decoders as static imports from `folder` (relative to the
 * worker file, so the bundler finds them), and with every warning also given to
 * `globalThis.pdfjsWarning` where src/io/pdfReader.ts has set it.
 */
export function withBundledDecoders(code: string, folder = '../../wasm/'): string {
  for (const [what, pattern] of Object.entries({
    'loads its picture decoders': LOAD,
    'defines its warnings': WARN,
  })) {
    const places = [...code.matchAll(pattern)].length;
    if (places !== 1) throw new Error(`pdf.js ${what} in ${places} places instead of 1`);
  }
  const named = [...code.matchAll(NAMED)].map((match) => match[1] ?? '').sort();
  if (named.join() !== [...DECODER_FILES].sort().join()) {
    throw new Error(`pdf.js names other picture decoders than expected: ${named.join(', ')}`);
  }
  const imports = DECODER_FILES.map(
    (file, i) => `import * as bundledDecoder${i} from ${JSON.stringify(folder + file)};\n`,
  );
  const table = DECODER_FILES.map((file, i) => `${JSON.stringify(file)}: bundledDecoder${i}`);
  const changed = code
    .replace(LOAD, () => 'Promise.resolve(bundledDecoders[this._noWasmFilename])')
    .replace(WARN, (start, message) => `${start}globalThis.pdfjsWarning?.(${message});`);
  return `${imports.join('')}const bundledDecoders = { ${table.join(', ')} };\n${changed}`;
}

/** The licences as an HTML comment for the built page. */
export function decoderNotices(wasmFolder: string): string {
  const texts = LICENSE_FILES.map((file) => {
    const text = readFileSync(join(wasmFolder, file), 'utf8').trim();
    if (text.includes('--')) throw new Error(`${file} cannot stand in an HTML comment`);
    return `${file}\n\n${text}`;
  });
  return `<!--\nPicture decoders of pdf.js in this file (pdfjs-dist, folder wasm).\n\n${texts.join('\n\n')}\n-->`;
}
