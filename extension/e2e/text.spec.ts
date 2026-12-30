// The text stage on real pages: settings apply live, frames follow the site, and the off switch
// leaves no trace (architecture 6.2, 7, rule 1).
import type { Page } from '@playwright/test';
import { expect, owlreadTrace, storedData, test, textZoom } from './fixtures';

// The content script sends no signal when it decides to do nothing, so the 300 ms wait is a
// heuristic. expectAlive then shows it was running on the same page: it sets a size the earlier
// data never had, so a style applied late by mistake can't pass for it.
async function expectUntouched(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  expect(await owlreadTrace(page)).toEqual({ attribute: null, values: 0 });
  expect(await textZoom(page)).toBe('1');
}

async function expectAlive(page: Page, setData: (data: unknown) => Promise<void>): Promise<void> {
  await setData(storedData(200));
  await expect.poll(() => textZoom(page)).toBe('2');
}

test('applies the profile text size and follows changes live', async ({ context, setData }) => {
  await setData(storedData(150));
  const page = await context.newPage();
  await page.goto('https://site.test/');
  await expect.poll(() => textZoom(page)).toBe('1.5');

  await setData(storedData(200));
  await expect.poll(() => textZoom(page)).toBe('2');
});

test('styles an about:blank frame like its page', async ({ context, setData }) => {
  await setData(storedData(150));
  const page = await context.newPage();
  await page.goto('https://site.test/');
  const frame = page.frameLocator('#blank');
  await expect.poll(() => frame.locator('p').evaluate((element) => getComputedStyle(element).zoom)).toBe('1.5');
});

test('leaves no trace on a site that is switched off, including its frames', async ({ context, setData }) => {
  await setData(storedData(150, [{ host: 'site.test', enabled: false }]));
  const page = await context.newPage();
  await page.goto('https://site.test/');
  await expectUntouched(page);
  const frame = page.frames()[1]!;
  expect(await owlreadTrace(frame)).toEqual({ attribute: null, values: 0 });
  await expectAlive(page, setData);
  await expect.poll(() => textZoom(frame)).toBe('2');
});

test('a whole-domain off switch covers subdomains', async ({ context, setData }) => {
  await setData(storedData(150, [{ host: 'site.test', wholeDomain: true, enabled: false }]));
  const page = await context.newPage();
  await page.goto('https://news.site.test/');
  await expectUntouched(page);
  await expectAlive(page, setData);
});

test('changes nothing when every setting is at its default', async ({ context, setData }) => {
  await setData(undefined);
  const page = await context.newPage();
  await page.goto('https://site.test/');
  await expectUntouched(page);
  await expectAlive(page, setData);
});
