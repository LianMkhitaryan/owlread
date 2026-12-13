# Style and clean code

## Scope and size (architecture 15, CLAUDE.md)
- One topic per PR; matches one step of architecture 15 where it applies.
- About 300 changed lines at most, generated files excluded.
- No unrelated refactors, renames or formatting churn.
- PR title follows Conventional Commits (16); PR body is 3 to 5 short lines.

## Structure (architecture 3, 4)
- Engine code (packages/engine) is pure TypeScript: no browser or extension APIs, no DOM.
- Settings-to-CSS logic lives in the engine, not in the extension.
- Files are in the places section 4 lists (entrypoints, lib/storage, lib/messaging, lib/colour).
- Dark Reader is used only through the ColourEngine adapter (6.3).
- Site fixes are data, loaded through SiteFixesSource (6.5).

## Readability
- Clear names; no abbreviations a new contributor would not know.
- Small functions with one job; no deep nesting where an early return works.
- No dead code, commented-out code, debug logging or leftover TODOs without context.
- No duplication of logic that already exists in the engine or lib/.
- Comments explain why, not what; architecture references like "(6.3)" where a rule drives the code.
- TypeScript: no `any` without a reason; no non-null `!` that hides a real null case; exported types for public engine APIs.

## Consistency
- Matches the surrounding code style and existing patterns.
- Lint passes with no new disables; any `eslint-disable` has a reason.
- User-facing strings go through i18n files (13), in plain English.
- UI text follows the evidence labels (6.6) and preset naming (5).

## Dependencies (10.2)
- No new dependency without a reason in the PR; prefer none.
- Exact versions; lockfile committed.
