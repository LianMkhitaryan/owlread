---
name: owlread-docs
description: Writing standards for Owlread docs, PR descriptions, commit messages, changelog entries and spike notes. Use before writing or editing anything in docs/, README.md, SECURITY.md, CHANGELOG.md, a PR body or a commit message in this repo.
---

# Owlread writing standards

Apply these rules to every text that lands in the repo or on GitHub.
docs/architecture.md is the source of truth; never contradict it, and never change it without the maintainer's OK.

## 1. Professional and impersonal (hard rule)
- No personal information: no names of people, emails, usernames, local paths (`/Users/...`), machine names or account details.
- No references to how the text was produced: no chats, conversations, AI agents, "earlier runs", "as discussed", "we just found".
- Refer to roles: "the maintainer", "testers", "users".
- State facts and decisions neutrally. Say what was measured and decided, not who said what.
- Public repo: write as if any user, reviewer or store reviewer will read it.

## 2. Style
- Plain words, short sentences, short lines. Lists over paragraphs.
- Bold only the key point of a line, sparingly.
- Absolute dates: "Dec 13, 2026", never "today" or "last week".
- Point to architecture sections in brackets: "(6.3)", "(rule 2)", "(10.1)".
- Numbers with units and how they were measured: "112 KB minified", "median of 5 runs".
- English only in v1. British spelling for "colour" (as in the codebase); otherwise be consistent with the surrounding text.
- No filler, no marketing words ("revolutionary", "seamless", "powerful").

## 3. Claims and wording about vision
- Use the evidence labels from architecture 6.6: Supported, Comfort option (evidence pending), Preference.
- Never claim a comfort option makes reading faster, fixes, treats or diagnoses anything.
- No medical claims, no prescription language (diopters, "corrects").
- Name presets by effect, never by condition (5). One neutral line such as "Some people with keratoconus start here" is the limit.
- Cite a source for every research claim (author, year).

## 4. Honest results
- Report failures as plainly as passes. A limit that was missed says "Fail", with the number.
- List what was not tested under "Limits".
- Mark anything not re-checked as such.
- A decision records its date, what was decided and where it is recorded (section 14).

## 5. Templates

### Commit message (Conventional Commits, 16)
```
<type>: <short summary, lower case, no full stop>

<2 to 5 lines: what and why>
```
Types: feat, fix, docs, chore, test, refactor, perf, ci.

### PR description (CLAUDE.md: 3 to 5 short lines)
```
- What changed (and which step of architecture 15, if any).
- Why.
- How it was tested.
- Anything open or needing the maintainer's OK.
```

### Spike or findings note (docs/spikes/NN-name.md)
```
# Spike N: <topic>
Step <n> of the order of work (architecture 15). Date: <date>.

## Verdict
## Setup
## Exit criteria        (table: check, limit, result per browser, pass/fail)
## Other findings
## Limits of this spike
## Proposed architecture updates (need the maintainer's OK)
```

### Architecture change
- Edit the affected section in place, keep it short.
- Add a line to section 14: `Approved (<date>), from <source>: <decision> (<section>).`
- Keep other sections consistent (search for the old value, such as a limit, and update every mention).

### CHANGELOG entry (release PRs only)
```
## <version> - <date>
### Added / Changed / Fixed
- <user-facing change in plain words>
```

## 6. Self-check before finishing
- [ ] No personal info, local paths or references to chats or agents.
- [ ] Matches docs/architecture.md; no unapproved architecture change.
- [ ] Dates absolute; sections referenced; numbers have units.
- [ ] Claims follow 6.6; no medical or "faster" promises.
- [ ] Failures and limits stated plainly.
- [ ] Short lines, plain words, lists.
