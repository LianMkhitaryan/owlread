# Security and privacy

Source: architecture rules 2 and 3, sections 6.3, 7, 10 and 16. Any miss here is "must".

## No network (rule 2)
- No fetch, XHR, WebSocket, EventSource, sendBeacon, importScripts or remote URLs outside extension/lib/colour.
- No analytics, telemetry, error reporting services or remote fonts and scripts.
- Stylesheet fetch (6.3): only in the background worker; only URLs found as `<link rel=stylesheet>` in the sender's own tab and frame (sender.tab, sender.frameId); http and https only; `credentials: 'omit'`; text/css only; at most 2 MB; 10-second timeout.

## Untrusted input (10.1)
- Page content is never inserted as HTML: no innerHTML, outerHTML, insertAdjacentHTML, document.write, DOMParser on page data. Build DOM nodes.
- No eval, new Function, setTimeout or setInterval with strings, or remote code.
- Every runtime message: sender checked (own extension id, expected tab or frame) and shape validated before use.
- The main-world script (7) only reports that a shadow root exists; it never receives settings or controls behaviour, and its events carry no data that is trusted.
- Imported settings files and storage data are validated and clamped; unknown fields dropped.
- CSS built from settings: values are numbers or fixed keywords, so no CSS injection from strings.

## Privacy (rule 3, 5, 6.7, 10.1)
- Settings stay in storage.local; sync only after the consent check.
- Nothing logs or stores page content or URLs; diagnostics hold error codes only, hostname only if the user ticks it.
- Private windows: per-site changes go to storage.session only.
- Per-site zoom records only sites the user chose (6.1).

## Permissions and manifest (10, 16)
- No new permission without need in this PR; no `tabs` permission unless approved.
- Extension page CSP stays default and strict.
- Firefox manifest keeps data_collection_permissions "none".

## CI and repo (10.3)
- Workflow permissions stay read-only; actions pinned to full commit SHAs.
- No secrets, tokens or keys in code, tests or fixtures.
- Security lint rules not weakened or bypassed.
- Saved copies of real sites are not committed (11).
