// Keeps the reader's place when text settings change (architecture 6.2): the character under the
// reader stays where it was on screen. The browser's own scroll anchoring doesn't cover this, because
// the anchor element itself changes size.

// Where the reader is assumed to be: a third of the way down the window, across its middle.
const READING_LINE = 1 / 3;
const PROBE_X = [0.5, 0.35, 0.65];
// When the line falls between paragraphs, look a little above and below it.
const PROBE_Y_OFFSETS = [0, -24, 24, -48, 48];

/** Restores the place found by findReadingPlace; call it right after the change. */
export type RestorePlace = () => void;

interface TextPoint {
  node: Text;
  offset: number;
}

/** The text under a point: caretPositionFromPoint in Firefox and newer Chrome, caretRangeFromPoint before that. */
function textAt(x: number, y: number): TextPoint | undefined {
  const position = document.caretPositionFromPoint?.(x, y);
  if (position) return position.offsetNode instanceof Text ? { node: position.offsetNode, offset: position.offset } : undefined;
  const range = document.caretRangeFromPoint?.(x, y);
  return range?.startContainer instanceof Text ? { node: range.startContainer, offset: range.startOffset } : undefined;
}

/** One character as a range, whose box moves with the text when sizes change. */
function characterRange({ node, offset }: TextPoint): Range | undefined {
  if (node.length === 0) return undefined;
  const start = Math.min(offset, node.length - 1);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + 1);
  return range;
}

/**
 * Scrolls vertically by itself. <body> doesn't when its overflow passes to the window, which happens
 * while <html> has overflow visible; with <html> overflow hidden, <body> is a scroller of its own.
 */
function scrollsVertically(element: Element, style: CSSStyleDeclaration): boolean {
  if (element === document.body && getComputedStyle(document.documentElement).overflowY === 'visible') return false;
  return ['auto', 'scroll', 'overlay'].includes(style.overflowY) && element.scrollHeight > element.clientHeight;
}

/**
 * Every box that can scroll this text into place, innermost first: scrolling ancestors, then the
 * page. Empty when the text sits in a fixed or sticky box that doesn't scroll itself (a header, a
 * modal or a chat widget): such text doesn't move with the page, so it can't hold the reader's place.
 * A fixed overlay that scrolls (a post opened over a feed) keeps its own scroller. Rare cases where
 * such text still moves with the page (a fixed box inside a transformed ancestor, a sticky box not
 * stuck yet) are skipped too; the other probe points are tried instead.
 */
function scrollersFor(text: Text): Element[] {
  const scrollers: Element[] = [];
  for (let element = text.parentElement; element && element !== document.documentElement; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (scrollsVertically(element, style)) scrollers.push(element);
    if (style.position === 'fixed' || style.position === 'sticky') return scrollers;
  }
  if (document.scrollingElement) scrollers.push(document.scrollingElement);
  return scrollers;
}

/** A scroller's top on screen; the page's own scroller is the window, whose top is 0. */
const boxTop = (scroller: Element): number => (scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top);

/**
 * Puts the text back, one scroller at a time from the innermost: each scrolls by how far the text
 * moved within it, so a scroller only undoes changes inside it, and the page takes the rest.
 */
function restoreIn(scrollers: readonly Element[], range: Range, before: { text: number; boxes: number[] }): void {
  scrollers.forEach((scroller, index) => {
    const moved = range.getBoundingClientRect().top - boxTop(scroller) - (before.text - before.boxes[index]!);
    // Instant, so a page's smooth-scroll setting doesn't animate it.
    if (Math.abs(moved) >= 1) scroller.scrollBy({ top: moved, behavior: 'instant' });
  });
}

/**
 * Notes the character on the reading line and its height on screen. Returns undefined while the page
 * is still loading (no layout is read then), when every box around the text is at its top, or when
 * no text is there.
 */
export function findReadingPlace(): RestorePlace | undefined {
  if (document.readyState === 'loading') return undefined;
  const line = window.innerHeight * READING_LINE;
  for (const offset of PROBE_Y_OFFSETS) {
    for (const x of PROBE_X) {
      const point = textAt(window.innerWidth * x, line + offset);
      const range = point && characterRange(point);
      if (!point || !range) continue;
      const scrollers = scrollersFor(point.node);
      if (!scrollers.some((scroller) => scroller.scrollTop > 0)) continue;
      const before = { text: range.getBoundingClientRect().top, boxes: scrollers.map(boxTop) };
      return () => {
        if (point.node.isConnected) restoreIn(scrollers, range, before);
      };
    }
  }
  return undefined;
}
