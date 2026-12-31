# Spike 1: Dark Reader and Firefox checks

Step 3 of the order of work (architecture 15). Date: Dec 13, 2026.
Spike code is throwaway and not in this repo (rule from architecture 15).

## Verdict
**Fails the 50 ms speed limit on real pages. Decision (Dec 13, 2026): keep Dark Reader behind the ColourEngine adapter, with a real-page speed budget instead** (architecture 6.3): median extra main-thread work over the top-20 site tests under 400 ms per page load. The fallback theme is not built for now.
Everything else passes: size, coverage of script-added styles (except gap 1), memory, Firefox checks.
Two gaps to handle in the theme steps (9, 10) if Dark Reader stays: Firefox adopted stylesheets, and Dark Reader's messaging patch.

## Speed on real pages (Chromium)
The "theme stage" timing in the first table runs from script start until the page looks dark, so it includes the browser loading and parsing the page. This section measures Dark Reader's own cost instead: extra main-thread time (CDP TaskDuration over load plus 4 s), page with the extension minus page without, median of 5. A control extension with Dark Reader removed (same measuring code) gives the overhead to subtract.

| Page | With Dark Reader | Control | Dark Reader's own cost |
|---|---|---|---|
| Small test article | +69 ms | not run | about 35 ms (script only) |
| Big test page | +205 ms | +55 ms | about 150 ms |
| Wikipedia article | +338 ms | +101 ms | about 240 ms |
| MDN docs page | +400 ms | +98 ms | about 300 ms |
| Guardian front page | +716 ms | +356 ms | about 360 ms (noisy) |
| BBC News front page | +209 ms | not run | about 80 ms (script only, estimate) |
| GitHub repo page | +1,265 ms | not run | about 450 ms (script only, estimate) |

All 7 pages were themed in 5 of 5 runs. Live sites vary between runs (ads, A/B tests), so treat these as rough sizes, not exact numbers.
**Dark Reader costs about 150 to 450 ms of main-thread work per page load on real sites: 3 to 9 times the 50 ms limit.**
Firefox has no matching measurement hook; its local timings were slower than Chrome's (first table).

## Setup
- Dark Reader 4.9.135 from npm (MIT; latest on npm, released Nov 6, 2026; GitHub is at 4.9.137).
- A bare MV3 extension: Dark Reader in an isolated-world content script (document_start, all frames, about:blank), a main-world probe script, and a background worker that fetches cross-origin stylesheets with the 6.3 limits.
- Permissions: storage and all-sites host access only. **No tabs permission.**
- Local test pages: a reference article (2 KB of CSS, plus a cross-origin stylesheet, CSSOM insertRule, a late insertRule and adoptedStyleSheets), a heavy page (500 KB HTML, 2,000 rules) and a page with 30 same-origin iframes.
- Chromium 1254 (Playwright, headless). Firefox 160 (Selenium, headless). Median of 5 runs (3 for iframes).

## Exit criteria (6.3)

| Check | Limit | Chrome | Firefox | Result |
|---|---|---|---|---|
| Added size | under 300 KB | 112 KB minified, 37 KB gzip | same | Pass |
| Time to dark, small test article | under 50 ms | 17 ms | 13 to 18 ms | See note |
| Time to dark, big test page | under 50 ms | 126 to 129 ms | about 210 ms | Fail |
| Dark Reader's own cost, real pages | under 50 ms | about 150 to 450 ms | not measured | **Fail** |
| Themed before first paint | (rule 4) | 5/5 on every page | 5/5 on every page | Pass |
| Cross-origin stylesheet (via background fetch) | covered | yes | yes | Pass |
| CSSOM insertRule, also 500 ms after load | covered | yes | yes | Pass |
| adoptedStyleSheets | covered | yes | **no** | Gap 1 |
| Memory, 30 iframes | under 15 MB extra | +13.3 MB (12.6 to 25.9 MB JS heap) | not measured | Pass, tight |

## Firefox checks

| Check | Finding |
|---|---|
| Site access at install | Granted in the test install (temporary add-on). A real signed install is not tested; re-check at the first AMO upload. |
| Main-world script | Works (content_scripts world: MAIN), same as Chrome. |
| Per-site zoom | Per-origin is already Firefox's default. Calling setZoomSettings with scope per-origin throws, so skip that call on Firefox. setZoom carries over to new tabs of the same site, not to other sites. **Gap 3:** a zoom reset did not reach an already-open tab of the same site; handle it in step 8. |
| End-to-end tool | **Selenium (selenium-webdriver) with installAddon works.** web-ext was not needed. |

## Other findings
- **No tabs permission needed.** setZoom, getZoom and sender.tab all work without it, in both browsers (10).
- **Pre-style (7) made no measurable difference** here: the theme was in place before first paint either way. The test pages were local and fast, so this says nothing about slow pages. Keep the pre-style and measure it again in step 9 on real sites.
- **Gap 1, adopted stylesheets on Firefox:** our content script can see them (length 1, in both worlds), but Dark Reader leaves them light. Next step: check how Dark Reader's own Firefox extension handles them, or add a small fix in the adapter.
- **Gap 2, messaging patch:** the npm build replaces chrome.runtime.sendMessage and onMessage.addListener in our content script world, and replies to our own messages were dropped. Work-around used: keep a bound copy of sendMessage before Dark Reader loads. The adapter (step 9) must isolate this and test it.
- Promise replies from browser.runtime.onMessage were seen to fail on Chrome 157 (not re-checked); the classic sendResponse with return true works in both browsers.

## Limits of this spike
Headless browsers. Memory, coverage and Firefox checks used local pages only, with same-origin iframes. Firefox memory and real-site speed not measured. Whether real pages were themed before first paint was not measured (local pages were). 6.3 did not define "the reference page"; the small test article alone is not representative, so the real-page table is the basis for the decision.

## Proposed architecture updates (need the maintainer's OK)
1. 11: Firefox end-to-end tool is Selenium. (Superseded Dec 31, 2026: WebDriver BiDi with Node's built-in WebSocket, no packages; see architecture 14.)
2. 10: no tabs permission (confirmed).
3. 6.1: on Firefox, skip setZoomSettings; per-origin is the default.
4. 6.3: pin Dark Reader 4.9.135 and list gaps 1 and 2 as work for step 9. (The speed budget is already approved and recorded in 6.3.)
