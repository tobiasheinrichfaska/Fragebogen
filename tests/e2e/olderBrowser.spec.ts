// A browser of 2024 or 2025 (an iPhone on iOS 17 or 18, say) lacks functions the current build of
// pdf.js uses; the app has to bring them along, or no PDF can be read there (found 2026-12-26).
import { expect, test } from '@playwright/test';
import { download, expectQuiet, openTestApp, press } from './app';

/** Takes away what Safari 17 does not have. */
const forget = () => {
  const gone: [object, string[]][] = [
    [Map.prototype, ['getOrInsert', 'getOrInsertComputed']],
    [WeakMap.prototype, ['getOrInsert', 'getOrInsertComputed']],
    [Math, ['sumPrecise']],
    [Promise, ['try', 'withResolvers']],
    [Uint8Array, ['fromBase64', 'fromHex']],
    [Uint8Array.prototype, ['toBase64', 'toHex', 'setFromBase64', 'setFromHex']],
    [URL, ['parse']],
    [Set.prototype, ['union', 'intersection', 'difference', 'isSubsetOf', 'isDisjointFrom']],
    [Array, ['fromAsync']],
    [globalThis, ['Iterator']],
  ];
  const iterator = Object.getPrototypeOf(Object.getPrototypeOf([].values())) as object;
  gone.push([iterator, ['map', 'filter', 'take', 'drop', 'some', 'every', 'find', 'toArray']]);
  for (const [owner, names] of gone) {
    for (const name of names) Reflect.deleteProperty(owner, name);
  }
};

test('a PDF is written and read in a browser without the newest functions', async ({
  page,
}, testInfo) => {
  await page.addInitScript(forget);
  const { found, app } = await openTestApp(page, 'sofortmeldung-vollstaendig');
  expect(await page.evaluate(() => 'withResolvers' in Promise || 'sumPrecise' in Math)).toBe(false);
  const pdf = await download(page, app, 'PDF erstellen', testInfo.outputPath('vollstaendig.pdf'));
  await press(app, 'Fragebogen schließen');
  await press(app, 'Eingänge zusammenführen');
  await app.locator('input[type=file]').first().setInputFiles(pdf.path);
  await expect(app.locator('ul.inbox > li')).toHaveCount(1);
  await expectQuiet(page, found);
});
