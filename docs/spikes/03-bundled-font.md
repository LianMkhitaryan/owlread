# Spike 3: bundled font without an extension address
Date: Jan 2, 2027.

## Verdict
Pass. The background keeps the font's bytes in storage, and the content script adds them to the page
with `FontFace`, so no extension address reaches the page. Used for Atkinson Hyperlegible (6.2).

## Setup
A throwaway extension outside the repo: the background read its own woff2 files (Latin subsets, regular
and bold, about 11 KB each) and stored them base64 in storage.local; the content script built
`new FontFace(family, bytes)` and added it to `document.fonts`. Chromium (Playwright) on a local page;
Firefox 162 (WebDriver) on example.com.

## Exit criteria
| Check | Chromium | Firefox 162 |
|---|---|---|
| Text drawn in the bundled font | Pass: rendered as AtkinsonHyperlegible-Regular (DevTools protocol) | Pass: faces loaded, `document.fonts.check` true, computed family Atkinson |
| No extension address visible to the page (resource timing, markup) | Pass: 0 | Pass: 0 |
| Content script only reads storage | Pass | Pass |

## Other findings
- The page can see the family name in `document.fonts` while the font is in use, like Owlread's other
  page changes; it is removed when another font is chosen.
- Firefox's per-install extension address is why `web_accessible_resources` and `url()` were ruled out.

## Limits of this spike
Latin and Latin-extended only. Italic styles not bundled (browsers slant the regular face). First paint
on a page may show the fallback font (Verdana) until the bytes load; a Verdana stand-in sized to Atkinson's
metrics was added later so that lines don't re-wrap.
