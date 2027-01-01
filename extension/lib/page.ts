// What the current tab is, for the popup's per-site switch (architecture 9).
import { normaliseHost } from '@owlread/engine';
import { browser, type Browser } from 'wxt/browser';

/**
 * A website with a host, a local file, a page Owlread may reach once the user allows it, or a page
 * Owlread can't change. private: the tab is in a private window, whose per-site changes belong in
 * session storage (5).
 */
export type Page =
  | { kind: 'site'; host: string; private: boolean }
  | { kind: 'file' }
  | { kind: 'no-access'; tabId: number }
  | { kind: 'unreachable' };

/** Every site, as declared in the manifest's host_permissions (10). */
const ALL_SITES = ['<all_urls>'];

function isEdge(): boolean {
  const data = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData;
  return data?.brands.some((item) => item.brand === 'Microsoft Edge') ?? navigator.userAgent.includes('Edg/');
}

// Web pages where the browser never runs extension scripts: its own add-on stores and, in Firefox,
// Mozilla's protected sites. Chrome builds also run in Edge.
const RESTRICTED =
  import.meta.env.BROWSER === 'firefox'
    ? [
        'accounts-static.cdn.mozilla.net',
        'accounts.firefox.com',
        'addons.cdn.mozilla.net',
        'addons.mozilla.org',
        'api.accounts.firefox.com',
        'content.cdn.mozilla.net',
        'discovery.addons.mozilla.org',
        'install.mozilla.org',
        'oauth.accounts.firefox.com',
        'profile.accounts.firefox.com',
        'support.mozilla.org',
        'sync.services.mozilla.com',
      ]
    : [
        'chromewebstore.google.com',
        'chrome.google.com/webstore',
        // Only Edge blocks its own store; in Chrome it is a normal site.
        ...(isEdge() ? ['microsoftedge.microsoft.com/addons'] : []),
      ];

const isRestricted = (url: URL): boolean =>
  RESTRICTED.some((entry) => {
    const [host, path] = entry.split('/', 2);
    return url.hostname === host && (path === undefined || url.pathname.startsWith(`/${path}`));
  });

/**
 * The tab the popup is for: the active tab, or, when the popup was opened in a tab of its own
 * (popup.html?tab=<id>), the tab it was opened from. After a browser restart a restored settings tab
 * may point at another tab with that id; it always shows that tab's site, so nothing changes unseen.
 */
export function targetTabId(): number | undefined {
  const id = Number(new URLSearchParams(location.search).get('tab'));
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

async function targetTab(): Promise<Browser.tabs.Tab | undefined> {
  const id = targetTabId();
  if (id !== undefined) return browser.tabs.get(id).catch(() => undefined);
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/**
 * The target tab's page. Its address is only visible with site access, so a missing address means a
 * browser page, or a site the user hasn't allowed Owlread on (10). Both look the same from here, so
 * without access to every site the popup offers to allow it.
 */
export async function currentPage(): Promise<Page> {
  const tab = await targetTab();
  const url = tab?.url ? URL.parse(tab.url) : null;
  if (!tab) return { kind: 'unreachable' };
  if (!url) {
    const allowed = await browser.permissions.contains({ origins: ALL_SITES });
    return !allowed && tab.id !== undefined ? { kind: 'no-access', tabId: tab.id } : { kind: 'unreachable' };
  }
  if (url.protocol === 'file:') return { kind: 'file' };
  const host = ['http:', 'https:'].includes(url.protocol) && !isRestricted(url) ? normaliseHost(url.hostname) : undefined;
  return host ? { kind: 'site', host, private: tab.incognito } : { kind: 'unreachable' };
}

/**
 * Opens the popup in a tab of its own, next to the tab it is for, when it doesn't fit the browser's
 * popup window (9), for example at 200% zoom. A settings tab already open for that tab is shown again
 * instead, where the browser can find it (runtime.getContexts). Not from private windows: there the
 * browser would open it in a normal window, showing a private tab's site there. Returns whether it did.
 */
export async function openInTab(): Promise<boolean> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || tab.incognito) return false;
  const url = `${browser.runtime.getURL('/popup.html')}?tab=${tab.id}`;
  const contexts = await browser.runtime.getContexts?.({ contextTypes: [browser.runtime.ContextType.TAB], documentUrls: [url] }).catch(() => []);
  const open = contexts?.find((context) => context.tabId !== -1);
  if (open) {
    await browser.tabs.update(open.tabId, { active: true });
    // It may have been moved to another window: bring that window forward too.
    if (open.windowId !== -1) await browser.windows.update(open.windowId, { focused: true }).catch(() => {});
    return true;
  }
  await browser.tabs.create({ url, index: tab.index + 1, openerTabId: tab.id });
  return true;
}

/** Asks the browser for access to every site, from a click in the popup. Returns whether it was granted. */
export const allowAllSites = (): Promise<boolean> => browser.permissions.request({ origins: ALL_SITES });

/** Reloads the tab so the text stage runs there; only when the user asks, so nothing typed is lost. */
export const reloadTab = (tabId: number): Promise<void> => browser.tabs.reload(tabId);
