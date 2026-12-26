// A scan of the QR pages in the built app, in the picture formats of office scanners (audit
// 2026-12-26): black and white (CCITT G4, JBIG2) and JPEG 2000 were an empty page, because pdf.js
// loads the code for them from an address and the app has none. In all three engines, from file://
// and at an https address, and without a violation of the Content-Security-Policy.
// The scans are described in tests/fixtures/scans/README.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { APP, expectQuiet, openApp, openHosted, press } from './app';

const scan = (name: string) => fileURLToPath(new URL(`../fixtures/scans/${name}`, import.meta.url));
const FORMATS = ['qr-ccitt-g4.pdf', 'qr-jbig2.pdf', 'qr-jpeg2000.pdf'];

async function openFile(page: Page, app: Locator, path: string): Promise<void> {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    press(app, 'Datei öffnen'),
  ]);
  await chooser.setFiles(path);
}

async function expectRead(app: Locator): Promise<void> {
  await expect(app.locator('.banner').filter({ hasText: 'Geprüft:' })).toContainText('QR-Codes');
  await expect(app.getByRole('heading', { name: 'Wer füllt jetzt aus?' })).toBeVisible();
}

for (const name of FORMATS) {
  test(`the scan ${name} is read from file://`, async ({ page }) => {
    const { found, app } = await openApp(page);
    await openFile(page, app, scan(name));
    await expectRead(app);
    await expectQuiet(page, found);
  });

  test(`the scan ${name} is read at the hosted address`, async ({ page }) => {
    const { app, quiet } = await openHosted(page, APP);
    await openFile(page, app, scan(name));
    await expectRead(app);
    await quiet();
  });
}

test('a picture that cannot be read is named, with what to do', async ({ page }, testInfo) => {
  const bytes = readFileSync(scan('qr-jpeg2000.pdf'));
  const start = bytes.indexOf('stream', bytes.indexOf('/JPXDecode'));
  bytes.fill(0x20, start + 8, start + 4000);
  const damaged = testInfo.outputPath('scan.pdf');
  writeFileSync(damaged, bytes);

  const { found, app } = await openApp(page);
  await openFile(page, app, damaged);
  await expect(app.getByRole('alert')).toContainText(
    'Die App kann das Bild auf Seite 1 dieser PDF nicht lesen. Das liegt am Bildformat des Scans',
  );
  await expectQuiet(page, found);
});

// The reason stood there in English, as the browser, pdf.js or the decoder gave it.
test('a file that cannot be read says why and what to do, in German', async ({
  page,
}, testInfo) => {
  const { found, app } = await openApp(page);
  for (const [name, content, reason] of [
    ['foto.heic', '\0\0\0\x18ftypheic\0\0\0\0mif1heic', 'Das Foto ist im Format HEIC gespeichert'],
    ['foto.jpg', 'kein Bild', 'Die Datei ist kein Bild, das dieser Browser öffnen kann'],
    ['kaputt.pdf', '%PDF-1.7 kaputt', 'Die PDF ist beschädigt oder unvollständig.'],
    ['fremd.json', '{"name":"x"}', 'Die Datei stammt wohl aus einem anderen Programm.'],
  ] as const) {
    const path = testInfo.outputPath(name);
    writeFileSync(path, content);
    await openFile(page, app, path);
    const alert = app.getByRole('alert');
    await expect(alert).toContainText(reason);
    await expect(alert).not.toContainText(/Error|Exception|unknown|expected/);
  }
  await expectQuiet(page, found);
});
