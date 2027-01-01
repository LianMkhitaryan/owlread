// Text styles inside open shadow roots, from the content script only (architecture 7): no script runs
// in the page's own world. Only while Owlread changes the page: roots on elements already there once
// the page has loaded, again twice shortly after (for elements defined late), and on elements the page
// adds after loading. Finding roots means touching every element, so it runs in short slices while
// the browser is idle and never blocks the page (11). Closed roots can't be reached.
import { shadowTextCss, TEXT_CONTAINERS, type TextFeature } from '@owlread/engine';

export interface ShadowStyles {
  /** Styles every open root for these features; none removes Owlread from every root. */
  update: (features: readonly TextFeature[]) => void;
  /** Removes sheets left by an older copy of this script (after an update), found by their variables. */
  removeStale: () => void;
}

// Scans after load for custom elements defined late, in milliseconds.
const LATE_SCANS = [2_000, 10_000];
// Idle slices end with this much idle time left; a slice forced by a busy page runs at most this long.
const SLICE_RESERVE = 1;
const FORCED_SLICE = 3;
const IDLE_TIMEOUT = 1_000;
// A page that never finishes loading (a hanging image or tracker) starts this long after parsing.
const START_FALLBACK = 2_000;
// Custom elements found before their definition loads are checked again this often, this many times.
const UNDEFINED_CHECK_EVERY = 2_000;
const UNDEFINED_CHECKS = 30;
// Past this many waiting change batches (a background tab), they are dropped for one full scan.
const MAX_RECORD_BATCHES = 200;

/** The element above this one in the flat tree: its slot, its parent, or its shadow root's host. */
const flatParent = (element: Element): Element | null =>
  element.assignedSlot ?? element.parentElement ?? (element.parentNode instanceof ShadowRoot ? element.parentNode.host : null);

/** Inside a text container that is already zoomed, so zooming again would compound. */
function insideContainer(host: Element): boolean {
  for (let element: Element | null = host; element; element = flatParent(element)) {
    if (element.matches(TEXT_CONTAINERS)) return true;
  }
  return false;
}

type Scope = Element | Document | ShadowRoot;

const pushChildren = (stack: Element[], parent: ParentNode): void => {
  for (let child = parent.lastElementChild; child; child = child.previousElementSibling) stack.push(child);
};

/** Every open shadow root in scope, at once; for turning Owlread off and for stale sheets. */
function forEachRoot(scope: Scope, visit: (root: ShadowRoot) => void): void {
  const stack: Element[] = [];
  if (scope instanceof Element) stack.push(scope);
  else pushChildren(stack, scope);
  for (let element = stack.pop(); element; element = stack.pop()) {
    const root = element.shadowRoot;
    if (root) {
      visit(root);
      pushChildren(stack, root);
    }
    pushChildren(stack, element);
  }
}

const isOwlreadSheet = (sheet: CSSStyleSheet): boolean =>
  Array.from(sheet.cssRules).some((rule) => rule.cssText.includes('--owlread-'));

export function createShadowStyles(): ShadowStyles {
  // One sheet with every feature and one without size, for roots inside an already zoomed container.
  const full = new CSSStyleSheet();
  const withoutSize = new CSSStyleSheet();
  const ours = (sheet: CSSStyleSheet): boolean => sheet === full || sheet === withoutSize;
  let features = '';
  let active = false;
  let observer: MutationObserver | undefined;
  let timers: ReturnType<typeof setTimeout>[] = [];

  // Adds the right sheet, or swaps it when the host moved in or out of a container, or puts it back
  // when the page replaced the root's sheets. Roots aren't kept, so removed components can be freed.
  const adopt = (root: ShadowRoot): void => {
    // Watched even when it already has the sheet (it may have kept it while Owlread was off).
    observer?.observe(root, { childList: true, subtree: true });
    const sheet = insideContainer(root.host) ? withoutSize : full;
    const sheets = root.adoptedStyleSheets;
    if (sheets.includes(sheet) && !sheets.some((item) => ours(item) && item !== sheet)) return;
    root.adoptedStyleSheets = [...sheets.filter((item) => !ours(item)), sheet];
  };

  // Custom elements not defined yet: their roots come with the definition, without a DOM change.
  let undefinedElements = new Set<Element>();
  let undefinedChecks = 0;
  let undefinedTimer: ReturnType<typeof setTimeout> | undefined;
  const checkUndefined = (): void => {
    undefinedTimer = undefined;
    undefinedChecks++;
    for (const element of undefinedElements) {
      if (!element.isConnected) undefinedElements.delete(element);
      else if (element.matches(':defined')) {
        undefinedElements.delete(element);
        enqueue(element);
      }
    }
    if (undefinedChecks >= UNDEFINED_CHECKS) undefinedElements = new Set();
    else if (undefinedElements.size > 0) undefinedTimer = setTimeout(checkUndefined, UNDEFINED_CHECK_EVERY);
  };
  const noteUndefined = (element: Element): void => {
    if (!element.localName.includes('-') || element.matches(':defined')) return;
    undefinedElements.add(element);
    undefinedChecks = 0;
    undefinedTimer ??= setTimeout(checkUndefined, UNDEFINED_CHECK_EVERY);
  };

  // Idle work: scopes still to walk, and the walk in progress.
  let queue: Scope[] = [];
  const stack: Element[] = [];
  let idleHandle: number | undefined;

  // A method, so its name survives minifying: the speed check finds idle-time work by it (11).
  const idle = {
    owlreadIdleWork(deadline: IdleDeadline): void {
      idleHandle = undefined;
      try {
        walk(deadline);
      } finally {
        // Always continue later, even if one root threw.
        schedule();
      }
    },
  };
  const walk = (deadline: IdleDeadline): void => {
    const end = deadline.didTimeout ? performance.now() + FORCED_SLICE : Infinity;
    const hasTime = (): boolean => (deadline.didTimeout ? performance.now() < end : deadline.timeRemaining() > SLICE_RESERVE);
    while (hasTime()) {
      const element = stack.pop();
      if (!element) {
        if (records.length > 0) {
          takeRecords();
          continue;
        }
        const scope = queue.shift();
        if (!scope) return;
        // An element the page removed while it waited is skipped.
        if (scope instanceof Element) {
          if (scope.isConnected) stack.push(scope);
        } else pushChildren(stack, scope);
        continue;
      }
      const root = element.shadowRoot;
      if (root) {
        try {
          adopt(root);
        } catch {
          // One root that can't be styled (for example moved to another document) never stops the walk.
        }
        pushChildren(stack, root);
      } else noteUndefined(element);
      pushChildren(stack, element);
    }
  };
  function schedule(): void {
    if (idleHandle === undefined && (stack.length > 0 || queue.length > 0 || records.length > 0)) {
      idleHandle = requestIdleCallback(idle.owlreadIdleWork, { timeout: IDLE_TIMEOUT });
    }
  }
  const enqueue = (scope: Scope): void => {
    queue.push(scope);
    schedule();
  };

  // Change records wait for idle time untouched, so the page's own work pays nothing for them; a
  // page rebuilding itself many times in a row is then walked once, and removed elements are skipped.
  let records: MutationRecord[][] = [];
  const onMutations = (batch: MutationRecord[]): void => {
    if (records.length >= MAX_RECORD_BATCHES) {
      records = [];
      if (!queue.includes(document)) queue.push(document);
    } else records.push(batch);
    schedule();
  };
  // Each added subtree once: skip elements whose ancestor was added too.
  const takeRecords = (): void => {
    const added = new Set<Element>();
    for (const batch of records) for (const record of batch) for (const node of record.addedNodes) if (node instanceof Element) added.add(node);
    records = [];
    for (const node of added) {
      let ancestor = node.parentElement;
      while (ancestor && !added.has(ancestor)) ancestor = ancestor.parentElement;
      if (!ancestor) queue.push(node);
    }
  };

  // While the page is parsed, its additions are covered by the scan at load; the observer starts
  // then, so parsing a large page isn't walked node by node (11).
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
  const onLoad = (): void => {
    if (observer) return;
    window.removeEventListener('load', onLoad);
    document.removeEventListener('DOMContentLoaded', onParsed);
    if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
    observer = new MutationObserver(onMutations);
    observer.observe(document, { childList: true, subtree: true });
    enqueue(document);
    timers = LATE_SCANS.map((delay) => setTimeout(() => enqueue(document), delay));
  };

  // A timer, not only an event: document.open() removes event listeners, but not timers.
  function onParsed(): void {
    fallbackTimer ??= setTimeout(onLoad, START_FALLBACK);
  }

  const start = (): void => {
    active = true;
    if (document.readyState === 'complete') onLoad();
    else {
      window.addEventListener('load', onLoad);
      if (document.readyState === 'interactive') onParsed();
      else document.addEventListener('DOMContentLoaded', onParsed);
    }
  };

  const stop = (): void => {
    active = false;
    observer?.disconnect();
    observer = undefined;
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    records = [];
    if (idleHandle !== undefined) cancelIdleCallback(idleHandle);
    idleHandle = undefined;
    queue = [];
    stack.length = 0;
    if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
    if (undefinedTimer !== undefined) clearTimeout(undefinedTimer);
    undefinedTimer = undefined;
    undefinedElements = new Set();
    window.removeEventListener('load', onLoad);
    document.removeEventListener('DOMContentLoaded', onParsed);
    // At once, so turning Owlread off takes effect everywhere straight away.
    forEachRoot(document, (root) => {
      try {
        if (root.adoptedStyleSheets.some(ours)) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((item) => !ours(item));
      } catch {
        // Skip a root that can't be changed; the others still lose the sheet.
      }
    });
  };

  return {
    update(next) {
      // Re-parsed only when the features change; values come from the page's root variables.
      const key = next.join(' ');
      if (key !== features) {
        features = key;
        full.replaceSync(shadowTextCss(next));
        withoutSize.replaceSync(shadowTextCss(next.filter((feature) => feature !== 'size')));
      }
      if (next.length === 0) {
        if (active) stop();
      } else if (!active) start();
    },
    removeStale() {
      forEachRoot(document, (root) => {
        const kept = root.adoptedStyleSheets.filter((sheet) => ours(sheet) || !isOwlreadSheet(sheet));
        if (kept.length !== root.adoptedStyleSheets.length) root.adoptedStyleSheets = kept;
      });
    },
  };
}
