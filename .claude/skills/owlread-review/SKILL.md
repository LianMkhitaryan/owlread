---
name: owlread-review
description: Multi-agent code review for Owlread. Runs three reviewers in parallel (style and clean code, security, bugs and tests) against the repo's architecture rules, then a verifier that tries to disprove each finding. Use when asked to review a PR, a branch or local changes in this repo. Arguments: optional PR number or branch; optional --fix to apply confirmed fixes.
---

# Owlread code review

Review a change against docs/architecture.md and CLAUDE.md. Report findings; do not edit code unless `--fix` is given.

## 1. Pick the target
- PR number given: `gh pr diff <n>` and `gh pr view <n> --json title,body,baseRefName,files`.
- Branch given: `git diff develop...<branch>`.
- Nothing given: current branch against develop, plus uncommitted changes (`git diff develop...HEAD` and `git diff HEAD`).
- Save the diff to a file in the scratchpad so every agent reads the same text.
- If the diff is empty, say so and stop.

## 2. Run the automatic checks
Run from the repo root and keep the output for the report:
`pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` if the script exists.
If pnpm is not on PATH, use `npx -y pnpm@<version>` with the version from `packageManager` in package.json.
A failing check is always a "Must fix" finding.

## 3. Run three reviewers in parallel
Start all three Agent calls in one message. Give each one:
- the diff file path and the list of changed files;
- its checklist: `checklists/style.md`, `checklists/security.md` or `checklists/bugs.md` (in this skill's folder);
- the instruction to read docs/architecture.md and CLAUDE.md first, and to read whole changed files, not only the diff;
- the output format below.

Do not give a reviewer your own opinion of the change; let it read the code.

Finding format (one per finding):
```
- file:line
  severity: must | should | nit
  rule: <checklist item or architecture section>
  problem: <one line>
  scenario: <concrete input or state that goes wrong>
  fix: <one line>
```
Each reviewer returns "No findings" when it finds nothing. Reviewers report only issues in changed code, plus existing bugs the change makes worse.

## 4. Verify
Start one verifier agent with the diff, the changed files and all findings.
For each finding it must try to disprove it by reading the code, and answer CONFIRMED, PLAUSIBLE or REJECTED with one line of evidence.
Drop REJECTED findings. Merge duplicates, keeping the highest severity.

## 5. Report
Short, in this order:
1. Automatic checks: pass or fail per command.
2. **Must fix**: bugs, security gaps, broken architecture rules, failing checks.
3. **Should fix**: unclear code, missing tests, risky patterns.
4. **Nit**: small style points.
5. One-line verdict: ready to merge, or what blocks it.

Each finding: `file:line`, one-line problem, one-line fix, and PLAUSIBLE if not fully confirmed.
If the change touches docs, also check them with the `owlread-docs` self-check.

## 6. Fix (only with --fix)
Apply only CONFIRMED must and should findings, rerun step 2, and list what was fixed and what was skipped.
Never change docs/architecture.md, CI permissions or security lint rules without the maintainer's OK.
