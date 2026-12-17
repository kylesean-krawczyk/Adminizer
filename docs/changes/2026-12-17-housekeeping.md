# CHG-0006: Housekeeping: AI key out of the browser, working code checker, leftover files removed

| | |
|---|---|
| Status | Done |
| Risk | Low for the code; the file deletion is permanent, but the owner confirmed all production data is test data |
| Branch | chg-0006-housekeeping |
| Pull request(s) | https://github.com/kylesean-krawczyk/Adminizer/pull/49 |
| Opened | 2026-12-17 |

## Plain English
Three clean-up items found during earlier phases.

### 1. The AI key is in the dev site's browser app (urgent)
Any Netlify setting whose name starts with `VITE_` is copied into the app that runs in people's browsers, where anyone can read it. The **dev** Netlify site has `VITE_ANTHROPIC_API_KEY` set, for all deploy contexts. The app's build settings also copy it in on purpose. So the key is very likely readable by anyone who opens the dev site, and could be used to run up charges on the Anthropic account.

The open-lock icon next to it in Netlify means it isn't marked as a secret. That only affects who can see it in the Netlify dashboard. Marking it secret would **not** fix this, because the `VITE_` name is what puts it in the browser app.

Meanwhile, the AI features (the Sales Analytics AI dialog and the chat assistant) don't work at all. They call a server program, `anthropic-proxy`, that doesn't exist in the project. The key is only used to show a "key found" message.

**Fix:**
- **You, now, before any code change:**
  1. In the Anthropic Console (console.anthropic.com → API keys), **delete** that key. Old copies of the dev site stay online at Netlify's per-deploy addresses, so removing the setting alone isn't enough; only deleting the key makes those copies useless.
  2. In Netlify (dev site → Site configuration → Environment variables), delete `VITE_ANTHROPIC_API_KEY`.
- **Code (me):**
  - remove the key from the build settings (`vite.config.ts`);
  - remove the "key found" check (`src/services/aiService.ts`), so the AI features say plainly that they aren't set up yet;
  - add a build guard: if anyone sets `VITE_ANTHROPIC_API_KEY`, `VITE_OPENAI_API_KEY`, or any `VITE_` setting containing `SECRET` or `SERVICE_ROLE`, the build **stops** with an explanation instead of publishing the key.
- **Later, as its own phase:** making the AI features work needs a server program that holds the key in a Netlify setting with no `VITE_` prefix, serves signed-in people only, and has a spending limit. Not part of this change.

### 2. The code checker (`npm run lint`) can't start
A "linter" scans code for common mistakes. Ours fails at start-up:
- its settings file was written for ESLint 9, but ESLint 8 is installed;
- it also tries to check Markdown, CSS and JSON files with add-ons that aren't set up.

**Fix:**
- upgrade ESLint to version 9;
- rewrite the settings to check only the app's code: JavaScript and TypeScript, the React rules and the React hooks rules;
- run it and record how many issues it finds as a starting point.

Existing issues will be reported as warnings, so the checker runs without blocking anything. They get fixed gradually, as code is touched. No app behaviour changes, and I'll add the checker to the list of checks in `CLAUDE.md`.

### 3. 23 leftover files in production storage
These are files uploaded June–July 2025 that have no matching entry in Adminizer's documents list, so Adminizer never shows them:
- 18 PDFs;
- 2 PNG images;
- 1 Word document;
- 2 CSVs and 1 Excel file (possibly donor data).

They sit in Supabase Storage (production, `documents` bucket), which has been private since the earlier security work.

You confirmed on 2026-12-17 that all production data so far is test data, and that losing it is fine.

**Fix (you, in the Supabase dashboard; deleting is permanent):** delete exactly these 23 files, then re-run the check query and expect 0 rows. Files that *do* appear in Adminizer are left alone.

## Why
Open items from the Legal & Compliance work (2026-12-03), raised before starting Phase 5. Item 1 became urgent when the key was found set on the dev site (2026-12-17).

## Risk
- **AI key:** no working feature uses it, so nothing breaks. The build guard could stop a deploy if someone adds a forbidden `VITE_` setting; that's the point.
- **Code checker:** tooling only; the app itself doesn't change. Upgrading ESLint changes development packages, not what runs in browsers.
- **Files:** deletion is permanent. You confirmed the data is test data. The list is recorded below, and the check query proves nothing else was touched.

## What was touched
- Code files:
  - `vite.config.ts`: key removed; build guard added;
  - `src/services/aiService.ts`: "key found" check removed;
  - `eslint.config.js`: rewritten;
  - `package.json` and `package-lock.json`: ESLint 9, unused lint add-ons removed;
  - `CLAUDE.md`: lint added to the checks.
  - `.env.example`: the `VITE_ANTHROPIC_API_KEY` placeholder replaced by a warning note (it held placeholder text, not a key).
- Database: none. The 23 storage files are deleted by you in the dashboard.
- Settings: dev Netlify `VITE_ANTHROPIC_API_KEY` deleted by you. The Anthropic key is deleted in the Anthropic Console by you.

## Plan
1. **You:** delete the Anthropic key in the Anthropic Console, and the `VITE_ANTHROPIC_API_KEY` setting on the dev Netlify site. Tell me when it's done (don't send the key).
2. **Me:**
   1. remove the key from the build and the "key found" check;
   2. add the build guard, and prove it stops a build;
   3. confirm the built app contains no `sk-ant` text.
3. **Me:**
   1. upgrade ESLint and rewrite its settings;
   2. run it and record the starting count;
   3. add it to `CLAUDE.md`.
4. **Checks:** type checks, all automated tests, the build, and the linter.
5. **You:** delete the 23 files in Supabase Storage (production → Storage → `documents` → `documents/` folder, matching the names below), then re-run the query and confirm 0 rows. Optionally run the same query on the dev database too.
6. Pull request into `main`, dev check (the site deploys, the AI dialog says "not set up"), then release with a promotion pull request.

## Decisions I made (say if you want any changed)
- **The AI features stay off** until a proper server program is built as its own phase.
- **The build guard blocks only the paid AI keys and anything named SECRET or SERVICE_ROLE.** The free economic-data keys (`VITE_FRED_API_KEY`, `VITE_BEA_API_KEY`) aren't blocked, because they're low risk. None are set today.
- **Existing lint issues are warnings, not failures,** so the checker runs without blocking work.

## Database changes
None. The storage files are deleted through the Supabase dashboard.
- **What data changes:** the 23 production storage files below are permanently deleted.
- **Backup:** none taken, by the owner's decision on 2026-12-17 (test data only).

**The 23 files** (all in production bucket `documents`, folder `documents/`):

| Uploaded | File | Type | Size |
|---|---|---|---|
| 2025-06-18 | 1750264113780-medx825fhhi.pdf | PDF | 222 KB |
| 2025-06-18 | 1750264422954-fijou48sbwo.png | PNG | 25 KB |
| 2025-06-18 | 1750264687452-qfkl5m67hrb.pdf | PDF | 10,000 KB |
| 2025-06-18 | 1750278413069-8qm3rg8jjey.docx | Word | 156 KB |
| 2025-06-18 | 1750278768152-thc1npom3y.pdf | PDF | 1,877 KB |
| 2025-07-03 | 1751582983321-pmrx24annfh.pdf | PDF | 136 KB |
| 2025-07-03 | 1751582984050-w1ojr341gjo.pdf | PDF | 69 KB |
| 2025-07-03 | 1751582984563-uo3zf76hend.pdf | PDF | 52 KB |
| 2025-07-03 | 1751582984930-covoig4ugf7.pdf | PDF | 66 KB |
| 2025-07-03 | 1751582985312-sk0mxw37s6s.pdf | PDF | 60 KB |
| 2025-07-16 | 1752683820269-s9eyo1jsl3s.pdf | PDF | 1,689 KB |
| 2025-07-16 | 1752684024107-4qql3g1z11i.pdf | PDF | 10,000 KB |
| 2025-07-16 | 1752684368963-3fqf871ntlh.pdf | PDF | 7,509 KB |
| 2025-07-16 | 1752684540113-t8hhj2x54g.pdf | PDF | 71 KB |
| 2025-07-16 | 1752684541143-585l261gcn.png | PNG | 1,560 KB |
| 2025-07-16 | 1752684585139-jptre2dnk58.pdf | PDF | 2,117 KB |
| 2025-07-16 | 1752684696510-ggp4jbt22zd.pdf | PDF | 247 KB |
| 2025-07-16 | 1752685228384-s3sj86vdk9e.pdf | PDF | 91 KB |
| 2025-07-16 | 1752685641506-fvpqhfoixho.pdf | PDF | 297 KB |
| 2025-07-16 | 1752685736635-v6g82mxx2u.pdf | PDF | 260 KB |
| 2025-07-24 | 1753373383069-hvnetwspfzr.csv | CSV | 13 KB |
| 2025-07-24 | 1753375865766-t25k89e0nu.csv | CSV | 13 KB |
| 2025-07-24 | 1753375981732-b4pztguaah.xlsx | Excel | 781 KB |

**Check query** (read-only; expect 0 rows afterwards):
```sql
select o.name from storage.objects o
where o.bucket_id = 'documents'
  and not exists (select 1 from public.documents d where d.file_path = o.name);
```

## Owner's steps, done 2026-12-17
- **Anthropic key:** it was already disabled in the Anthropic Console (marked "legacy"). The owner deleted it there, and deleted `VITE_ANTHROPIC_API_KEY` from the dev Netlify site. Because the key was already disabled, it couldn't have been used even if someone copied it from the dev site.
- **The 23 files:** deleted by the owner in Supabase Storage (production). The check query now returns **0 rows**.

## Deviations
Small, within the plan's intent; no app behaviour changes:
1. **`.env.example`** (the sample settings file in the code) listed `VITE_ANTHROPIC_API_KEY=your_anthropic_api_key_here`, inviting people to put a key there. It's replaced with a note explaining that AI keys must never use a `VITE_` name.
2. **The checker found 2 real bugs.** I did **not** fix them here, because that would change how the app behaves. They're set to warnings with a note, for their own change:
   - **`src/components/Dashboard.tsx`:** a React "hook" runs after the page may already have returned its loading screen. React requires hooks to run in the same order every time, so the dashboard can crash with "Rendered more hooks than during the previous render" when it switches from loading to loaded.
   - **`src/utils/schemaValidator.ts`:** a "missing column" branch can never run, because the line before it already catches the same message. A missing column is reported as a missing table. This only affects a developer diagnostic, not what users see.
3. **The lint command's "no warnings allowed" setting is removed,** so the known warnings don't block it. Errors still fail it.

## Tests and checks
Run on 2026-12-17:

| Check | Command | Result |
|---|---|---|
| Build guard: a `VITE_ANTHROPIC_API_KEY` is set | build with a fake value | **Build refused**, with the explanation |
| Build guard: a `VITE_…SECRET` name is set | build with a fake value | **Build refused** |
| No key text in the built app | search `dist/` for `sk-ant`, `VITE_ANTHROPIC`, `service_role` | 0 files |
| Code checker | `npm run lint` | **Runs.** Starting point: 266 files checked, **0 errors, 384 warnings** |
| App type check | `npx tsc --noEmit -p .` | Pass |
| Function type check | `npm run typecheck:functions` | Pass |
| Invitation checks | `npm run test:invitations` | 20 of 20 pass |
| Reminder checks | `npm run test:reminders` | 17 of 17 pass |
| Build | `npm run build:development` | Pass |

**What the 384 warnings are:**
- 321 are "type is `any`": loose typing in older code;
- 34 are React effects with incomplete dependency lists;
- 11 are files that mix components and other exports;
- 10 are unused names;
- 5 are "could be const";
- 1 is an empty block;
- 2 are the bugs listed under Deviations.

None block anything.

## How to check by hand
On the **dev** site, after merging:
1. **The deploy succeeds.** The dev site's Netlify deploy finishes. This also proves no forbidden `VITE_` setting is left there.
2. **The AI dialog says it isn't set up.** Open Sales Analytics and ask the AI dialog something. Expect a polite failure, not a crash. The AI features stay off until their own phase.
3. **The rest of the site works as normal:** sign in, the dashboard, documents.

**Dev site, 2026-12-17 (run by the owner, after merging #49):**

| Check | Result |
|---|---|
| 1. Netlify deploy succeeds | **Pass** |
| 2. AI features fail politely | **Not applicable as written.** The Redemption site (church setup) shows **Donor Relations**, not Sales Analytics, and the Sales Analytics AI dialog doesn't appear there. The **AI chat assistant** opens, but its send button is greyed out ("no entry" cursor), so nothing happens. |
| 3. Rest of the site works | **Pass** |

**Why the chat is greyed out (not caused by this change):**
- The chat button only becomes active after the app saves a new chat conversation in the database.
- That save fails quietly, so the button never activates.
- Even if it worked, the chat's replies come from the AI server program (`anthropic-proxy`), which has never existed. The chat has never worked on either site.
- CHG-0006 didn't touch the chat. The chat never used the deleted key.
- Fixing it belongs to the future "AI features" phase. That phase should also hide the chat until it's set up, rather than show a greyed-out box.

**Production, 2026-12-17 (run by the owner):** released with [#51](https://github.com/kylesean-krawczyk/Adminizer/pull/51), which the owner merged because the branch protection rule requires them to. The deploy published, and the site works as normal.

**Found afterwards:** some documents still listed on the live site now show a "can't be found" error when opened, because their files were deleted in Supabase Storage directly. A document in Adminizer has two parts:
- a **list entry** (a row in the `documents` table);
- its **file** (in Storage).

Deleting in the Storage screen removes only the file; the list entry stays. The owner will delete these entries from the Adminizer dashboard, which removes both parts. It works even when the file is already gone.

**Lesson:** delete documents through Adminizer, not in Supabase directly.

## Undo steps
1. **Code:** revert the pull request's merge commit on `main`, and on `production-redemption` if promoted.
2. **AI key:** not undone; a deleted key stays deleted. Create a new key only when the server program exists, and store it in a Netlify setting **without** a `VITE_` prefix.
3. **Files:** can't be undone (permanent deletion, approved as test data).

## Approvals
- Plan approved by owner: 2026-12-17, including the three decisions above
- Merge approved by owner: 2026-12-17 ("Yes, merge it"), into `main` for dev testing
- Released to production: 2026-12-17 ([#51](https://github.com/kylesean-krawczyk/Adminizer/pull/51))
- Change closed by owner: 2026-12-17 ("Let's close it out")
