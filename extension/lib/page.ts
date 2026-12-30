// What the current tab is, for the popup's per-site switch (architecture 9).
import { normaliseHost } from '@owlread/engine';
import { browser } from 'wxt/browser';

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
 * The active tab's page. Its address is only visible with site access, so a missing address means a
 * browser page, or a site the user hasn't allowed Owlread on (10). Both look the same from here, so
 * without access to every site the popup offers to allow it.
 */
export async function currentPage(): Promise<Page> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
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

/** Asks the browser for access to every site, from a click in the popup. Returns whether it was granted. */
export const allowAllSites = (): Promise<boolean> => browser.permissions.request({ origins: ALL_SITES });

/** Reloads the tab so the text stage runs there; only when the user asks, so nothing typed is lost. */
export const reloadTab = (tabId: number): Promise<void> => browser.tabs.reload(tabId);
