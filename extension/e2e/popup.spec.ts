// The popup (architecture 9): its controls change open pages live, its notices, and automated axe
// checks in light and dark mode.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, owlreadTrace, storedData, test, textZoom } from './fixtures';

/** WCAG 2.2 AA and axe best practices (9). */
async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
}

test('the size buttons and the site switch change the open page', async ({ context, setData, openPopup }) => {
  await setData(undefined);
  const site = await context.newPage();
  await site.goto('https://site.test/');
  const popup = await openPopup('https://site.test/');

  await expect(popup.getByRole('heading', { name: 'site.test' })).toBeVisible();
  await popup.getByRole('button', { name: 'Larger text' }).click();
  await popup.getByRole('button', { name: 'Larger text' }).click();
  await expect(popup.locator('output')).toHaveText('120%');
  await expect.poll(() => textZoom(site)).toBe('1.2');

  const toggle = popup.getByRole('switch', { name: 'On for this site' });
  await toggle.uncheck();
  await expect.poll(() => owlreadTrace(site)).toEqual({ attribute: null, values: 0 });
  await toggle.check();
  await expect.poll(() => textZoom(site)).toBe('1.2');
});

test('the slider works from the keyboard and keeps focus at the limit', async ({ setData, openPopup }) => {
  await setData(storedData(380));
  const popup = await openPopup('https://site.test/');
  await popup.getByRole('slider').press('ArrowRight');
  await expect(popup.locator('output')).toHaveText('390%');

  const larger = popup.getByRole('button', { name: 'Larger text' });
  await larger.focus();
  await larger.press('Enter');
  await larger.press('Enter');
  await expect(popup.locator('output')).toHaveText('400%');
  await expect(larger).toBeFocused();
  await expect(larger).toHaveAttribute('aria-disabled', 'true');
});

test('shows when the whole domain is off', async ({ setData, openPopup }) => {
  await setData(storedData(100, [{ host: 'site.test', wholeDomain: true, enabled: false }]));
  const popup = await openPopup('https://news.site.test/');
  await expect(popup.getByRole('switch')).not.toBeChecked();
  await expect(popup.getByText('Turned off for the whole domain.')).toBeVisible();
  await expectNoAxeViolations(popup);
});

test('saves no site from a private window', async ({ worker, setData, openPopup }) => {
  await setData(undefined);
  const popup = await openPopup('https://site.test/', { incognito: true });
  const toggle = popup.getByRole('switch');
  await expect(toggle).toBeDisabled();
  // A disabled box can't be clicked, so send the change from script: the popup's own check must stop it.
  await toggle.evaluate((input: HTMLInputElement) => {
    input.checked = false;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // A size change still saves (it is not per-site), which also shows the popup was able to save.
  await popup.getByRole('button', { name: 'Larger text' }).click();
  await expect.poll(async () => worker.evaluate(async () => (await chrome.storage.local.get('data')).data !== undefined)).toBe(true);
  const stored = await worker.evaluate(async () => (await chrome.storage.local.get('data')).data as { sites?: unknown[] } | undefined);
  const sites = stored?.sites ?? [];
  expect(sites).toEqual([]);
});

test('says so on pages Owlread cannot change', async ({ setData, openPopup }) => {
  await setData(undefined);
  for (const url of ['chrome://settings/', 'https://chromewebstore.google.com/detail/x']) {
    const popup = await openPopup(url);
    await expect(popup.getByRole('heading', { name: 'This page' })).toBeVisible();
    await expect(popup.getByRole('switch')).toHaveCount(0);
    await expectNoAxeViolations(popup);
    await popup.close();
  }
});

test('locks the controls when the data is from a newer Owlread', async ({ worker, setData, openPopup }) => {
  await setData({ schemaVersion: 999 });
  const popup = await openPopup('https://site.test/');
  await expect(popup.getByRole('alert')).toContainText('newer version of Owlread');
  await expectNoAxeViolations(popup);
  const larger = popup.getByRole('button', { name: 'Larger text' });
  await expect(larger).toHaveAttribute('aria-disabled', 'true');
  await larger.click({ force: true });
  // The size changes on screen before any save starts, so an unchanged value means no save began.
  await expect(popup.locator('output')).toHaveText('100%');
  expect(await worker.evaluate(async () => (await chrome.storage.local.get('data')).data)).toEqual({ schemaVersion: 999 });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no axe violations in ${colorScheme} mode`, async ({ setData, openPopup }) => {
    await setData(undefined);
    const popup = await openPopup('https://site.test/');
    await popup.emulateMedia({ colorScheme });
    await expectNoAxeViolations(popup);
  });
}
