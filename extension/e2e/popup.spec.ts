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

test('More settings change the open page and go back', async ({ context, setData, openPopup }) => {
  await setData(undefined);
  const site = await context.newPage();
  await site.goto('https://site.test/');
  const popup = await openPopup('https://site.test/');
  await popup.getByRole('button', { name: 'More settings' }).click();
  await expect(popup.getByRole('heading', { name: 'More settings' })).toBeVisible();
  await expectNoAxeViolations(popup);

  const text = site.locator('#text');
  await popup.getByRole('group', { name: 'Space between lines' }).getByRole('button', { name: '2' }).click();
  await expect.poll(() => text.evaluate((element) => getComputedStyle(element).lineHeight)).toBe(
    await text.evaluate((element) => `${parseFloat(getComputedStyle(element).fontSize) * 2}px`),
  );
  await popup.getByRole('group', { name: 'Space between letters and words' }).getByRole('button', { name: 'Most' }).click();
  // Linked spacing at its most: 0.5 em between letters and 1 em between words (5, 6.2).
  const spacing = await text.evaluate((element) => {
    const style = getComputedStyle(element);
    return { size: parseFloat(style.fontSize), letter: style.letterSpacing, word: style.wordSpacing };
  });
  await expect.poll(() => text.evaluate((element) => getComputedStyle(element).letterSpacing)).toBe(`${spacing.size * 0.5}px`);
  await expect.poll(() => text.evaluate((element) => getComputedStyle(element).wordSpacing)).toBe(`${spacing.size}px`);
  await popup.getByRole('group', { name: 'Letter thickness' }).getByRole('button', { name: 'Thickest' }).click();
  // 800 on the 100 to 900 scale: an outline of 0.06 em.
  await expect.poll(() => text.evaluate((element) => getComputedStyle(element).webkitTextStrokeWidth)).toBe(`${spacing.size * 0.06}px`);
  await popup.getByRole('group', { name: 'Font' }).getByRole('button', { name: 'Verdana' }).click();
  await expect.poll(() => text.evaluate((element) => getComputedStyle(element).fontFamily)).toContain('Verdana');
  await popup.getByRole('group', { name: 'Line length' }).getByRole('button', { name: 'Short' }).click();
  await expect.poll(() => text.evaluate((element) => getComputedStyle(element).maxWidth)).not.toBe('none');
  // The chosen option is marked for screen readers, and its name shows next to the heading.
  const length = popup.getByRole('group', { name: 'Line length' });
  await expect(length.getByRole('button', { name: 'Short' })).toHaveAttribute('aria-pressed', 'true');
  await expect(length.locator('.current')).toHaveText('Short');

  const alignLeft = popup.getByRole('switch', { name: 'No justified text' });
  await alignLeft.click();
  await expect(alignLeft).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => text.evaluate((element) => getComputedStyle(element).textJustify)).toBe('none');

  await popup.getByRole('button', { name: 'Back' }).click();
  await expect(popup.getByRole('switch', { name: 'On this site' })).toBeVisible();
});

test('keeps keyboard focus when moving between the two screens', async ({ setData, openPopup }) => {
  await setData(undefined);
  const popup = await openPopup('https://site.test/');
  const more = popup.getByRole('button', { name: 'More settings' });
  await more.focus();
  await more.press('Enter');
  await expect(popup.getByRole('heading', { name: 'More settings' })).toBeFocused();
  await popup.getByRole('button', { name: 'Back' }).press('Enter');
  await expect(popup.getByRole('button', { name: 'More settings' })).toBeFocused();
});

test('shows a value set elsewhere as such, and every option can still be chosen', async ({ worker, setData, openPopup }) => {
  const data = storedData(100);
  Object.assign(data.profiles[0]!.settings.text, { weight: 500, lineHeight: 1.6, font: 'atkinson' });
  await setData(data);
  const popup = await openPopup('https://site.test/');
  await popup.getByRole('button', { name: 'More settings' }).click();
  const thickness = popup.getByRole('group', { name: 'Letter thickness' });
  await expect(thickness).toContainText('Custom');
  await expect(thickness.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(popup.getByRole('group', { name: 'Space between lines' })).toContainText('Custom');
  const font = popup.getByRole('group', { name: 'Font' });
  await expect(font.getByRole('button', { name: 'Atkinson' })).toHaveAttribute('aria-pressed', 'true');
  await font.getByRole('button', { name: 'Site’s own' }).click();
  await expect.poll(() =>
    worker.evaluate(async () => {
      const stored = (await chrome.storage.local.get('data')).data as { profiles: { settings: { text: { font?: string } } }[] };
      return stored.profiles[0]?.settings.text.font;
    }),
  ).toBe('site');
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
  await popup.getByRole('button', { name: 'More settings' }).click();
  await expect(popup.getByRole('group', { name: 'Font' }).getByRole('button', { name: 'Verdana' })).toHaveAttribute('aria-disabled', 'true');
  await expect(popup.getByRole('switch', { name: 'No justified text' })).toHaveAttribute('aria-disabled', 'true');
  await popup.getByRole('group', { name: 'Font' }).getByRole('button', { name: 'Verdana' }).click({ force: true });
  await popup.getByRole('button', { name: 'Back' }).click();
  await larger.click({ force: true });
  // The size changes on screen before any save starts, so an unchanged value means no save began.
  await expect(popup.locator('output')).toHaveText('100%');
  expect(await worker.evaluate(async () => (await chrome.storage.local.get('data')).data)).toEqual({ schemaVersion: 999 });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no axe violations in ${colorScheme} mode, on both screens`, async ({ setData, openPopup }) => {
    await setData(undefined);
    const popup = await openPopup('https://site.test/');
    await popup.emulateMedia({ colorScheme });
    await expectNoAxeViolations(popup);
    await popup.getByRole('button', { name: 'More settings' }).click();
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

// Full-tab fallback (9): a popup bigger than the browser's popup window opens in a tab of its own.
test.describe('full tab', () => {
  test('opens in a tab of its own, for the same page, when it does not fit', async ({ context, extensionId, setData }) => {
    await setData(undefined);
    const popup = await context.newPage();
    // Smaller than the popup's content, as the popup window is at 200% zoom.
    await popup.setViewportSize({ width: 400, height: 300 });
    await popup.addInitScript(() => {
      const calls: unknown[][] = [];
      (window as unknown as { calls: unknown[][] }).calls = calls;
      chrome.tabs.query = (async () => [{ id: 7, index: 3, url: 'https://site.test/', incognito: false }]) as unknown as typeof chrome.tabs.query;
      chrome.tabs.create = (async (properties: unknown) => void calls.push(['create', properties])) as unknown as typeof chrome.tabs.create;
      window.close = () => void calls.push(['close']);
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect
      .poll(() => popup.evaluate(() => (window as unknown as { calls: unknown[][] }).calls))
      .toEqual([['create', { url: `chrome-extension://${extensionId}/popup.html?tab=7`, index: 4, openerTabId: 7 }], ['close']]);
  });

  test('stays a popup in a private window, where a tab would open in a normal window', async ({ context, extensionId, setData }) => {
    await setData(undefined);
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 400, height: 300 });
    await popup.addInitScript(() => {
      const calls: unknown[][] = [];
      (window as unknown as { calls: unknown[][] }).calls = calls;
      chrome.tabs.query = (async () => [{ id: 7, index: 3, url: 'https://site.test/', incognito: true }]) as unknown as typeof chrome.tabs.query;
      chrome.tabs.create = (async (properties: unknown) => void calls.push(['create', properties])) as unknown as typeof chrome.tabs.create;
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.locator('html[data-measured]')).toHaveCount(1);
    expect(await popup.evaluate(() => (window as unknown as { calls: unknown[][] }).calls)).toEqual([]);
  });

  test('stays a popup when it fits', async ({ setData, openPopup }) => {
    await setData(undefined);
    const popup = await openPopup('https://site.test/');
    await expect(popup.getByRole('switch', { name: 'On this site' })).toBeVisible();
    // The popup marks the page once it has checked its size.
    await expect(popup.locator('html[data-measured]')).toHaveCount(1);
    expect(await popup.evaluate(() => (window as unknown as { calls: unknown[][] }).calls)).toEqual([]);
  });

  test('in its own tab, works for the tab it was opened from', async ({ context, extensionId, worker, setData }) => {
    await setData(undefined);
    const site = await context.newPage();
    await site.goto('https://site.test/');
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'https://site.test/*' }))[0]?.id);
    const settings = await context.newPage();
    await settings.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
    await expect(settings.getByText('site.test')).toBeVisible();
    await settings.getByRole('button', { name: 'Larger' }).click();
    await expect.poll(() => textZoom(site)).toBe('1.1');
    await settings.getByRole('switch', { name: 'On this site' }).click();
    await expect.poll(() => owlreadTrace(site)).toEqual({ attribute: null, values: 0 });

    // The tab moves to another site meanwhile. The switch saves nothing for the old site...
    await site.goto('https://other.test/');
    await settings.getByRole('switch', { name: 'On this site' }).click();
    await expect(settings.getByText('other.test')).toBeVisible();
    const stored = await worker.evaluate(async () => (await chrome.storage.local.get('data')).data as { sites: { host: string; settings: { enabled?: boolean } }[] });
    expect(stored.sites.map((item) => [item.host, item.settings.enabled])).toEqual([['site.test', false]]);
    // ...and shown again, the settings follow the tab. (Playwright keeps pages always visible and
    // focused, so the focus a real tab switch brings is sent here.)
    await site.goto('https://site.test/');
    await settings.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(settings.getByText('site.test')).toBeVisible();
  });

  test('ignores a tab id that is not a tab', async ({ context, extensionId, setData }) => {
    await setData(undefined);
    const settings = await context.newPage();
    await settings.goto(`chrome-extension://${extensionId}/popup.html?tab=999999`);
    await expect(settings.getByRole('heading', { name: 'This page' })).toBeVisible();
    await expect(settings.getByRole('switch', { name: 'On this site' })).toHaveCount(0);
  });
});
