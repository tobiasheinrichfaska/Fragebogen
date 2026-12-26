// The build step that puts pdf.js's picture decoders into the single file, on the installed version
// of pdf.js: an update that changes the places it touches must fail here and in the build. That the
// scans are read with it: tests/io/scanFormats.test.ts and tests/e2e/scan.spec.ts.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { decoderNotices, DECODER_FILES, withBundledDecoders, WORKER_FILE } from './pdfDecoders';

const PACKAGE = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const worker = readFileSync(join(PACKAGE, '..', WORKER_FILE), 'utf8');

describe('withBundledDecoders', () => {
  it('leaves nothing in the worker that is loaded from an address by its name', () => {
    expect(worker).toMatch(/\bimport\(/);
    const code = withBundledDecoders(worker);
    expect(code).not.toMatch(/\bimport\(/);
    for (const file of DECODER_FILES) {
      expect(code).toContain(`from "../../wasm/${file}";`);
      expect(readFileSync(join(PACKAGE, 'wasm', file), 'utf8')).toMatch(/export default \w+;\s*$/);
    }
  });

  it('passes the warnings on where the reader listens', () => {
    expect(withBundledDecoders(worker)).toMatch(
      /function warn\((\w+)\)\{globalThis\.pdfjsWarning\?\.\(\1\);/,
    );
  });

  it.each([
    [
      'the decoders are loaded in another way',
      worker.replace('this._noWasmFilename}`', 'this._other}`'),
    ],
    ['a decoder has another name', worker.replace('jbig2_nowasm', 'jbig2_other')],
    ['there is a further decoder', `${worker}class X{_noWasmFilename="jxl_nowasm_fallback.js"}`],
    ['the warnings go another way', worker.replace('function warn(', 'function caution(')],
  ])('refuses an update where %s', (_, code) => {
    expect(code).not.toBe(worker);
    expect(() => withBundledDecoders(code)).toThrow(/^pdf\.js /);
  });
});

describe('decoderNotices', () => {
  it('carries the licences of both decoders as one HTML comment', () => {
    const notices = decoderNotices(join(PACKAGE, 'wasm'));
    expect(notices).toMatch(/^<!--[\s\S]*-->$/);
    expect(notices.indexOf('-->')).toBe(notices.length - 3);
    for (const part of ['The PDFium Authors', 'Universite catholique de Louvain', 'Apache']) {
      expect(notices).toContain(part);
    }
  });
});
