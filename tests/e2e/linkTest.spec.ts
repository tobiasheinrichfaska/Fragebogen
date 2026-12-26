// The link test page of the test build (src/build/linkTest.ts): every length arrives whole in the
// browser itself, and a link that was cut off or changed on its way is called so.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const PAGE = fileURLToPath(new URL('../../dist-test/hilfe/linktest/index.html', import.meta.url));
const ADDRESS = 'https://fragebogen.test/hilfe/linktest/index.html';

test('the link test page says which links arrived whole', async ({ page }) => {
  const html = readFileSync(PAGE);
  await page.route('**/*', (route) =>
    route.request().url().split('#')[0] === ADDRESS
      ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html })
      : route.abort(),
  );
  await page.goto(ADDRESS);
  const result = page.locator('#ergebnis');
  await expect(result).toBeHidden();
  const links = await page
    .locator('#liste a')
    .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
  expect(links.length).toBeGreaterThanOrEqual(13);

  // A fresh load each time, as from a mail.
  const open = async (url: string) => {
    await page.goto('about:blank');
    await page.goto(url);
  };
  for (const link of links) {
    await open(link);
    await expect(result).toContainText('Lesbar: Der Link ist vollständig angekommen');
  }
  await expect(page.locator('#liste li .gut')).toHaveCount(links.length);

  const long = links.find((link) => link.includes('linktest=z8000&')) ?? '';
  await open(long.slice(0, 2083));
  await expect(result).toContainText('Nicht lesbar');
  await expect(result).toContainText('Abgeschnitten nach 2.083 Zeichen');
  await expect(page.locator('li[data-id="z8000"]')).toContainText('nicht lesbar');
  await open(`${long.slice(0, 500)}*${long.slice(501)}`);
  await expect(result).toContainText('Verändert ab Zeichen 501');
  await open(`${ADDRESS}#lin`);
  await expect(result).toContainText('nicht genug, um den Testlink zu erkennen');
});

test('the public app does not carry the link test page', () => {
  const built = (path: string) =>
    existsSync(fileURLToPath(new URL(`../../dist/${path}`, import.meta.url)));
  expect(built('hilfe/index.html')).toBe(true);
  expect(built('hilfe/linktest')).toBe(false);
});
