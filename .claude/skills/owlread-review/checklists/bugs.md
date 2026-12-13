# Bugs, behaviour and tests

## Logic
- Off-by-one, wrong units (em vs px, percent vs factor), wrong defaults, missing clamps (5).
- Null and undefined cases: missing settings, missing body at document_start, detached nodes.
- Async: unawaited promises, races between storage.onChanged and the initial read, listeners that never return a reply.
- Every stage has apply, update and remove; remove leaves the page exactly as before (6).
- One failing stage does not stop the others; errors go to diagnostics (6.5, 6.7).

## Never break pages (rule 1, 6.5)
- Styles are tagged and fully removable; turning a site off restores it, including zoom (6.1).
- Text stage changes text containers only, not layout boxes; icon fonts are skipped (6.2).
- MutationObserver is batched and cannot loop on its own changes (7).
- Works in all frames and about:blank; theme only in top and same-site frames (6.3).
- Forced colours: theme stage stays off (6.3).
- No visible flash: changes apply at or before first paint (rule 4, 7).
- Kill switch counts failures correctly (6.5).

## Browsers
- Chrome, Edge and Firefox differences handled (see docs/spikes for known ones, such as Firefox zoom settings and adopted stylesheets).
- MV3 service worker is stateless: no state kept in memory between events (8).
- Missing site access is detected and reported, never a silent failure (10).

## Settings and storage (5)
- Layer order: defaults, preset, profile, per-site override.
- Migrations are pure, tested from every released schemaVersion.
- Sync rules: per-item keys, updatedAt and device id, tombstones, per-site cap.

## Tests (11, CLAUDE.md rule 3)
- New engine code has Vitest tests; engine coverage stays at or above 90%.
- Tests cover edge cases and failure paths, not only the happy path.
- End-to-end tests for page changes where the step calls for them.
- Tests are deterministic: no real network, no timing guesses without a reason.
- Performance budgets (11) not made worse without a stated reason.
