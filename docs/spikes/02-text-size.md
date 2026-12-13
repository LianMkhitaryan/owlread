# Spike 2: How to make text bigger

Before the text stage is built (6.1, 6.2). Date: Dec 14, 2026.
Spike code is throwaway and not in this repo (architecture 15).

## Verdict
**Use CSS `zoom` on the outermost text containers, from one static stylesheet with a CSS variable for the size.**
- It applies before first paint: no flash (rule 4).
- Line height and spacing grow with the text, so lines never overlap.
- Nested containers don't compound.
- No new page scrollbar on any tested site.

It misses text outside text containers, mostly site interface (navigation, footers, buttons, timestamps). Accepted for now; the top-20 site tests (11) show where this hurts.

## Methods compared
Text scaled 1.5 times. For each visible element with its own text, the effective size after applying (font size times CSS zoom) is compared with its size before. "On target" means within 8% of 1.5 times.

| Method | On target | Too big | Problems |
|---|---|---|---|
| `font-size: 150%` on text containers | 0 to 80% | up to 62% | Nested containers compound |
| Root font size (`html`) | 0 to 100% | 0 | No effect on sites sized in px (BBC, Hacker News, Apple: 0%) |
| Measure each element in a script, set px | 100% | 0 | Lines overlap where the site sets a fixed line height (BBC: 97 to 99% of elements); needs the DOM, so it runs after first paint and on every page change |
| **`zoom` on outermost text containers** | **87 to 100% on article and docs pages; 45 to 56% on BBC** | **0** | Misses text outside the container list, mostly site interface |
| `zoom`, plus a script that zooms leftover text | 100% | 0 | Also enlarges interface boxes: new horizontal scrollbar on MDN |

Text containers: p, li, dd, dt, td, th, blockquote, figcaption, caption, h1 to h6, label, pre, summary, legend.
Selector: `:is(<containers>):not(:is(<containers>) *)`.

### Results for `zoom` per site (Chromium; Firefox the same within 1 point)

| Site | Text elements | On target | New page scrollbar | New clipped elements |
|---|---|---|---|---|
| Wikipedia article | 2,183 | 97% | no | 0 |
| MDN docs page | 1,553 | 99% | no | 0 |
| Guardian front page | 537 | 97% | no | 0 |
| GitHub repo page | 575 | 91% | no | 1 |
| Hacker News | 283 | 100% | no | 0 |
| GOV.UK browse page | 79 | 87% | no | 0 |
| Python docs | 216 | 97% | no | 0 |
| W3C WAI page | 216 | 96% | no | 0 |
| Apple home page | 457 | 94% | no | 0 |
| BBC News front page | 263 | 56% | no | 0 |
| BBC 404 page | 144 | 45% | no | 0 |

What `zoom` missed (sampled on BBC, GitHub and GOV.UK): navigation links, footer links, buttons, cookie banners, timestamps, labels such as "Advertisement", and GitHub's file list. Article body text was covered on every page that had one.

## Strict content security policy
GOV.UK sends `style-src 'self'`, which blocks inline styles. A test extension added styles in four ways from a content script at document_start:
1. a `<style>` element;
2. adoptedStyleSheets;
3. a stylesheet listed in the manifest;
4. a CSS variable set with `style.setProperty` on the root element.

**All four worked on GOV.UK, GitHub and Wikipedia, in Chromium and Firefox.** Only styles added by page scripts were blocked.

## Speed
Own script time and the browser's extra style and layout work, page with the extension minus page without. Median of 5 page loads, Chromium, CDP metrics over load plus 3 s.

| Page | Own script | Extra style and layout | Base style and layout |
|---|---|---|---|
| Wikipedia article | 0.3 ms | 8 ms | 89 ms |
| MDN docs page | 0.3 ms | about 0 ms (within noise) | 81 ms |
| Guardian front page | 0.4 ms | 8 ms | 79 ms |
| GitHub repo page | 0.4 ms | 17 ms | 75 ms |
| Python docs | 0.3 ms | 3 ms | 32 ms |

- **At page load, Owlread's own script time is under 0.5 ms**, far inside the 5 ms limit (11).
- **The browser's extra style and layout work is 0 to 17 ms.** It is caused by bigger text and can't be removed.
- Changing the size on a page that is already open re-lays out the page once: 15 to 50 ms on large pages, in both browsers.

## Setup
- Chromium 158.0.8127.18 (Playwright, headless). Firefox 159 (Playwright) and Firefox 160 (Selenium, for the extension test). Viewport 1280 by 900.
- 11 live pages, one load per method for accuracy; 5 loads each for speed.
- Speed and content-security tests used bare MV3 test extensions; accuracy tests applied the same CSS from a page script with the page's content security policy bypassed.

## Limits of this spike
- Live sites change between runs (ads, A/B tests): treat numbers as rough sizes.
- Speed measured in Chromium only.
- Not tested: iframes, shadow roots, private windows, right-to-left text, vertical writing modes.
- Not tested: page scripts that measure positions (sticky headers, virtual lists) seeing zoomed sizes.
- A site's own `zoom` on a text container is replaced, not multiplied.
- Extra container rules for text in `div` elements (for example with `:has()`) were not tried.
- Two sites blocked automated browsers and one showed only a cookie banner; all three were left out.

## Architecture updates (approved Dec 14, 2026)
1. Text size: CSS `zoom` on the outermost text containers, from one static stylesheet with a CSS variable (6.2).
2. Text outside text containers, mostly site interface, may stay unscaled; the top-20 site tests show where this hurts (6.2, 11).
3. The 5 ms text-stage limit covers Owlread's own script time per page load; the browser's extra style and layout work is reported next to it, with no limit for now (11).
