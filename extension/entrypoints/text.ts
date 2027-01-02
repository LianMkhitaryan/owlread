// Text stage on every page and frame (architecture 6.2, 7). Listed in the manifest by wxt.config.ts.
// It is a plain script, not a WXT content script, because WXT's content-script context sends events
// into every page that name the extension, so pages could detect Owlread or fake those events.
// The stylesheet comes from the manifest and stays inert until this script sets the root attribute
// and the values, so pages where Owlread is off or changes nothing carry no trace of it.
// Content scripts only read storage; they never write it.
import 'virtual:owlread-text.css';
import { layersFor, resolveSettings, ROOT_ATTRIBUTE, textStyle, type TextStyle } from '@owlread/engine';
import { browser } from 'wxt/browser';
import { findReadingPlace } from '../lib/anchor';
import { createPageFont, FALLBACK_CSS, FONT_FAMILY } from '../lib/fonts';
import { createShadowStyles } from '../lib/shadow';
import { onDataChanged, readData } from '../lib/storage';

const NO_CHANGE: TextStyle = { features: [], variables: {} };
// Marks Owlread's values element, so a newer copy of this script (after an update) can remove a stale one.
const VALUES_ATTRIBUTE = 'data-owlread-values';
// A page that keeps removing Owlread's changes wins: the watcher stops instead of fighting it (6.5).
// Each limit is [repairs, within milliseconds]; the second catches a slow but endless fight.
const REPAIR_LIMITS: readonly (readonly [number, number])[] = [
  [10, 1_000],
  [30, 10_000],
];
const REPAIR_WINDOW = Math.max(...REPAIR_LIMITS.map(([, within]) => within));

/**
 * The host whose per-site settings apply. about:blank and about:srcdoc frames inherit their creator's
 * origin, so a site's off switch reaches them. Sandboxed frames with a real address use that address;
 * local files have no host and get the profile only. null for data: and other documents without an
 * address: those are left alone.
 */
function frameHost(): string | null {
  if (self.origin !== 'null') return new URL(self.origin).hostname;
  return ['http:', 'https:', 'file:'].includes(location.protocol) ? location.hostname : null;
}

/** Runs a step that must never stop the settings from applying; undefined if it throws. */
function safely<T>(step: () => T): T | undefined {
  try {
    return step();
  } catch {
    return undefined;
  }
}

const sameStyle = (a: TextStyle, b: TextStyle): boolean =>
  a.features.join(' ') === b.features.join(' ') && JSON.stringify(a.variables) === JSON.stringify(b.variables);

export default defineUnlistedScript(() => {
  const host = frameHost();
  if (host === null) return;

  // Values live in our own <style> element, never in the page's style attribute, so the page's own
  // inline styles are never rewritten. It exists only while Owlread changes something.
  let valuesElement: HTMLStyleElement | undefined;
  const staleValues = document.querySelectorAll(`style[${VALUES_ATTRIBUTE}]`);
  for (const stale of staleValues) stale.remove();

  // In <head> once it exists, so the page's own element order is kept; before that, in <html>.
  const placeValues = (): void => {
    const parent = document.head ?? document.documentElement;
    if (valuesElement && parent && valuesElement.parentNode !== parent) parent.append(valuesElement);
  };

  // Page watcher (7): pages that rewrite <html>, replace <head> or call document.open() drop the root
  // attribute or the values element. One observer watches only those nodes, not the whole page, and
  // only while Owlread changes something; each batch of changes puts the current style back.
  let current = NO_CHANGE;
  let observer: MutationObserver | undefined;
  let watched: { root: Element | null; head: Element | null } = { root: null, head: null };
  // Times of recent repairs, for REPAIR_LIMITS.
  let repairs: number[] = [];

  const unwatch = (): void => {
    observer?.disconnect();
    observer = undefined;
    watched = { root: null, head: null };
  };

  // Observes the document (for a new <html>), the root (its attribute and children) and <head>.
  // Called after each apply, so it follows a replaced root or head.
  const watch = (): void => {
    const root = document.documentElement;
    const head = document.head;
    // document.open() removes the page's event listeners, ours included, even while nothing was
    // watched: add them again for a new root (adding the same listener twice has no effect).
    if (root !== listenedRoot) listen();
    if (observer && watched.root === root && watched.head === head) return;
    observer ??= new MutationObserver(onMutations);
    observer.disconnect();
    observer.observe(document, { childList: true });
    if (root) observer.observe(root, { attributes: true, attributeFilter: [ROOT_ATTRIBUTE], childList: true });
    if (head) observer.observe(head, { childList: true });
    watched = { root, head };
  };

  const shadows = createShadowStyles();
  const font = createPageFont();
  // An older copy of this script ran here (it left its values element): remove its shadow sheets too.
  if (staleValues.length > 0) safely(shadows.removeStale);

  const apply = (style: TextStyle): void => {
    // Only on real changes: the watcher re-applies the same style after page repairs.
    const changed = !sameStyle(style, current) || style === NO_CHANGE;
    current = style;
    const root = document.documentElement;
    // XML and SVG documents have nothing to style, so they get no watcher. Between document.open()
    // and write() there is no root yet: watch the document for the new one.
    if (!(root instanceof HTMLElement)) {
      if (root === null && style.features.length > 0) watch();
      else unwatch();
      if (changed) safely(() => shadows.update(style.features));
      return;
    }
    // Only real changes, so the watcher never sees its own writes as page changes.
    const tokens = style.features.join(' ');
    if (style.features.length > 0) {
      if (root.getAttribute(ROOT_ATTRIBUTE) !== tokens) root.setAttribute(ROOT_ATTRIBUTE, tokens);
    } else if (root.hasAttribute(ROOT_ATTRIBUTE)) root.removeAttribute(ROOT_ATTRIBUTE);

    const declarations = Object.entries(style.variables).map(([name, value]) => `${name}: ${value};`);
    if (declarations.length === 0) {
      valuesElement?.remove();
      valuesElement = undefined;
    } else {
      if (!valuesElement) {
        valuesElement = document.createElement('style');
        valuesElement.setAttribute(VALUES_ATTRIBUTE, '');
      }
      // With the bundled font chosen, its matched stand-in comes with the values (6.2).
      const fallback = style.variables['--owlread-font']?.includes(FONT_FAMILY) ? `\n${FALLBACK_CSS}` : '';
      const text = `:root { ${declarations.join(' ')} }${fallback}`;
      if (valuesElement.textContent !== text) valuesElement.textContent = text;
      placeValues();
    }
    if (style.features.length > 0) watch();
    else unwatch();
    // After the page's own styles, so a shadow-root problem never stops them (6).
    if (changed) safely(() => shadows.update(style.features));
    // The bundled font, only while it is chosen (6.2).
    if (style.variables['--owlread-font']?.includes(FONT_FAMILY)) font.add();
    else font.remove();
  };

  // True when the page dropped the attribute or the values element, or moved them.
  const needsRepair = (): boolean => {
    const root = document.documentElement;
    if (!(root instanceof HTMLElement)) return false;
    if (root.getAttribute(ROOT_ATTRIBUTE) !== current.features.join(' ')) return true;
    return valuesElement !== undefined && valuesElement.parentNode !== (document.head ?? root);
  };

  function onMutations(): void {
    if (extensionGone()) {
      cleanUpIfGone();
      return;
    }
    // Most batches are the page adding its own scripts and styles to <head>: just follow a new root or head.
    if (!needsRepair()) {
      watch();
      return;
    }
    const now = performance.now();
    repairs = [...repairs.filter((time) => now - time < REPAIR_WINDOW), now];
    if (REPAIR_LIMITS.some(([limit, within]) => repairs.filter((time) => now - time < within).length > limit)) {
      unwatch();
      return;
    }
    apply(current);
  }

  const extensionGone = (): boolean => browser.runtime?.id === undefined;
  let stopListening = (): void => {};
  // After an update or uninstall this script is orphaned and storage events stop: take every change
  // off the page (7). Nothing tells an orphaned script, so this runs when the tab is shown again; a tab
  // that stays visible keeps its styles until then. Chrome also keeps the manifest stylesheet.
  const cleanUpIfGone = (): void => {
    if (!extensionGone()) return;
    apply(NO_CHANGE);
    unwatch();
    try {
      stopListening();
    } catch {
      // The listener belongs to the removed extension; nothing left to stop.
    }
    document.removeEventListener('visibilitychange', cleanUpIfGone);
    window.removeEventListener('pageshow', onPageShow);
  };

  let started = 0;
  let applied = 0;
  const update = async (): Promise<void> => {
    const run = ++started;
    try {
      const { data } = await readData();
      // Reads can finish out of order: never let an older result replace a newer one.
      if (run < applied) return;
      applied = run;
      const next = textStyle(resolveSettings(layersFor(data, host)).settings);
      // A change while the reader is on the page keeps the text under them in view (6.2).
      const restorePlace = sameStyle(next, current) ? undefined : safely(findReadingPlace);
      apply(next);
      if (restorePlace) safely(restorePlace);
    } catch {
      // Storage unavailable or the extension removed: keep the page as it is, or clean up if gone.
      // Errors will go to the diagnostics log once it exists (6.7).
      cleanUpIfGone();
    }
  };

  // A page restored from the back/forward cache may have missed changes: read the settings again.
  const onPageShow = (event: PageTransitionEvent): void => {
    if (extensionGone()) cleanUpIfGone();
    else if (event.persisted) void update();
  };

  let listenedRoot: Element | null = null;
  function listen(): void {
    listenedRoot = document.documentElement;
    document.addEventListener('visibilitychange', cleanUpIfGone);
    window.addEventListener('pageshow', onPageShow);
  }

  void update();
  stopListening = onDataChanged(() => void update());
  listen();
});
