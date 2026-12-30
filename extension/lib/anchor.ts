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
 * The element whose scroll position keeps this text in place: the nearest ancestor that scrolls
 * vertically, or the document. undefined when the text sits in a fixed or sticky box (a header, a
 * modal or a chat widget): such boxes don't move with the page, so they can't hold the reader's place.
 */
function scrollerFor(text: Text): Element | undefined {
  let scroller: Element | undefined;
  for (let element = text.parentElement; element && element !== document.documentElement; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (style.position === 'fixed' || style.position === 'sticky') return undefined;
    const scrolls = (style.overflowY === 'auto' || style.overflowY === 'scroll') && element.scrollHeight > element.clientHeight;
    if (!scroller && scrolls) scroller = element;
  }
  return scroller ?? document.scrollingElement ?? undefined;
}

/**
 * Notes the character on the reading line and its height on screen. Returns undefined while the page
 * is still loading (no layout is read then), at the top of its scroller, or when no text is there.
 */
export function findReadingPlace(): RestorePlace | undefined {
  if (document.readyState === 'loading') return undefined;
  const line = window.innerHeight * READING_LINE;
  for (const offset of PROBE_Y_OFFSETS) {
    for (const x of PROBE_X) {
      const point = textAt(window.innerWidth * x, line + offset);
      const range = point && characterRange(point);
      const scroller = point && scrollerFor(point.node);
      if (!range || !scroller || scroller.scrollTop === 0) continue;
      const before = range.getBoundingClientRect().top;
      return () => {
        if (!point.node.isConnected) return;
        const shift = range.getBoundingClientRect().top - before;
        // Instant, so a page's smooth-scroll setting doesn't animate it.
        if (Math.abs(shift) >= 1) scroller.scrollBy({ top: shift, behavior: 'instant' });
      };
    }
  }
  return undefined;
}
