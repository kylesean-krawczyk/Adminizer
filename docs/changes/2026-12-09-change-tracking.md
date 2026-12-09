# CHG-0001: Set up change tracking

| | |
|---|---|
| Status | Testing (awaiting merge approval) |
| Risk | Low: adds documentation and instructions only; no app code, database or settings change |
| Branch | chg-0001-change-tracking |
| Pull request(s) | https://github.com/kylesean-krawczyk/Adminizer/pull/33 |
| Opened | 2026-12-09 |

## Plain English
From now on, every change to Adminizer starts with a written Change Record: a short document in `docs/changes/` that says, in plain English, what will change, why, how risky it is, and how to undo it. The owner approves the plan before any work starts, and approves again before it is merged (combined into the main code). A one-line summary of each change goes into the Release Log (`docs/CHANGELOG.md`).

Two shortcuts make this routine in Claude Code:
- `/start-change <what you want>` opens a new record, creates its branch (a separate copy of the code to work in) and asks for plan approval.
- `/close-change` runs the checks, finishes the record, adds the Release Log line and asks for merge approval.

## Why
The owner requested a change tracking strategy before starting the next phase, so every change is documented, approved and reversible.

## Risk
Low. Nothing the app does changes. The only effect is on how Claude Code works in this project: `CLAUDE.md` (instructions Claude Code reads every session) now requires a record before any code, migration or deploy.

## What was touched
- Screens / features: none
- Code files: none
- New files: `CLAUDE.md`, `.claude/commands/start-change.md`, `.claude/commands/close-change.md`, `docs/changes/_TEMPLATE.md`, `docs/CHANGELOG.md`, this record
- Database: none
- Settings: none

## Plan
1. Create branch `chg-0001-change-tracking` from `main`.
2. Add the three playbook files exactly as provided, plus a short "How this project works" section in `CLAUDE.md` (branches, databases, how migrations are run, which checks exist).
3. Add the record template `docs/changes/_TEMPLATE.md` (the playbook refers to it but did not include it) and the Release Log, with past work listed under "Before change tracking".
4. Open a pull request into `main`; merge after the owner approves.

## Database changes
None.

## Deviations
None.

## Tests and checks
2026-12-09: no app code changed, so no type check or build is needed. Confirmed the two commands appear in Claude Code after merge (see below).

## How to check by hand
1. After merging, open Claude Code in this project and type `/`. `start-change` and `close-change` should be listed.
2. Open `docs/CHANGELOG.md` on GitHub: this change is the top line.

## Undo steps
Revert this pull request's merge commit on `main`. Nothing else depends on it.

## Approvals
- Plan approved by owner: 2026-12-09 (owner asked for this setup with these exact files)
- Merge approved by owner: (pending)
