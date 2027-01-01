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

  await expect(popup.getByText('site.test')).toBeVisible();
  await popup.getByRole('button', { name: 'Larger' }).click();
  await popup.getByRole('button', { name: 'Larger' }).click();
  await expect(popup.locator('output')).toHaveText('120%');
  await expect.poll(() => textZoom(site)).toBe('1.2');

  const toggle = popup.getByRole('switch', { name: 'On this site' });
  await toggle.uncheck();
  await expect.poll(() => owlreadTrace(site)).toEqual({ attribute: null, values: 0 });
  await toggle.check();
  await expect.poll(() => textZoom(site)).toBe('1.2');
});

test('the size slider makes big jumps, from the keyboard too', async ({ setData, openPopup }) => {
  await setData(storedData(100));
  const popup = await openPopup('https://site.test/');
  const slider = popup.getByRole('slider', { name: 'Text size' });
  await slider.press('End');
  await expect(popup.locator('output')).toHaveText('400%');
  await slider.press('ArrowLeft');
  await expect(popup.locator('output')).toHaveText('390%');
});

test('the size buttons work from the keyboard and keep focus at the limit', async ({ setData, openPopup }) => {
  await setData(storedData(380));
  const popup = await openPopup('https://site.test/');
  const larger = popup.getByRole('button', { name: 'Larger' });
  await larger.focus();
  await larger.press('Enter');
  await expect(popup.locator('output')).toHaveText('390%');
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
  // The switch is only marked disabled, so a forced click reaches it: the popup's own check must stop it.
  await toggle.click({ force: true });
  // A size change still saves (it is not per-site), which also shows the popup was able to save.
  await popup.getByRole('button', { name: 'Larger' }).click();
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
  const larger = popup.getByRole('button', { name: 'Larger' });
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

// Site access (9, 10): users can withhold it, and the popup offers to allow it again.
test.describe('site access', () => {
  const ALL_SITES_CHECK = ['contains', { origins: ['<all_urls>'] }];
  const ALL_SITES_REQUEST = ['request', { origins: ['<all_urls>'] }];
  const calls = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { calls: unknown[][] }).calls);

  test('offers to allow every site, then reloads only when asked', async ({ setData, openPopup }) => {
    await setData(undefined);
    const popup = await openPopup(null, { allSites: false, grant: true });
    await expect(popup.getByText('Owlread can’t reach this page.', { exact: false })).toBeVisible();
    await expectNoAxeViolations(popup);
    await popup.getByRole('button', { name: 'Allow on all sites' }).click();
    await expect(popup.getByRole('status').filter({ hasText: 'Access allowed' })).toBeVisible();
    // Nothing reloads on its own, so nothing typed on the page is lost.
    expect(await calls(popup)).toEqual([ALL_SITES_CHECK, ALL_SITES_REQUEST]);
    // The same button, now Reload page, keeps keyboard focus.
    const reload = popup.getByRole('button', { name: 'Reload page' });
    await expect(reload).toBeFocused();
    await expectNoAxeViolations(popup);
    await reload.click();
    await expect.poll(() => calls(popup)).toEqual([ALL_SITES_CHECK, ALL_SITES_REQUEST, ['reload', 7], ['close']]);
  });

  test('says so when the user refuses, and reloads nothing', async ({ setData, openPopup }) => {
    await setData(undefined);
    const popup = await openPopup(null, { allSites: false, grant: false });
    await popup.getByRole('button', { name: 'Allow on all sites' }).focus();
    await popup.keyboard.press('Enter');
    await expect(popup.getByRole('status').filter({ hasText: 'Not allowed' })).toBeVisible();
    await expect(popup.getByText('Owlread can’t reach this page.', { exact: false })).toHaveCount(0);
    expect(await calls(popup)).toEqual([ALL_SITES_CHECK, ALL_SITES_REQUEST]);
    // Focus stays on the button, and a second try asks again.
    const allow = popup.getByRole('button', { name: 'Allow on all sites' });
    await expect(allow).toBeFocused();
    await allow.press('Enter');
    await expect.poll(() => calls(popup)).toEqual([ALL_SITES_CHECK, ALL_SITES_REQUEST, ALL_SITES_REQUEST]);
    await expect(popup.getByRole('status').filter({ hasText: 'Not allowed' })).toBeVisible();
  });

  test('offers nothing on a browser page when Owlread has access to every site', async ({ setData, openPopup }) => {
    await setData(undefined);
    const popup = await openPopup(null, { allSites: true });
    await expect(popup.getByText('Browser pages and add-on stores are off limits.', { exact: false })).toBeVisible();
    await expect(popup.getByRole('button', { name: 'Allow on all sites' })).toHaveCount(0);
    expect(await calls(popup)).toEqual([ALL_SITES_CHECK]);
  });
});
