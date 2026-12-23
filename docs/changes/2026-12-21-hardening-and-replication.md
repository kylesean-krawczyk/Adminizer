# CHG-0009: Hardening, audit log and Finance readiness (Phase 6)

| | |
|---|---|
| Status | Testing |
| Risk | Medium: two database migrations, one of which tightens the Document Center's access rules |
| Branch | chg-0009-hardening |
| Pull request(s) | https://github.com/kylesean-krawczyk/Adminizer/pull/57 |
| Opened | 2026-12-21 |

## Plain English
Phase 6 makes what we built in Phases 1–5 safer and easier to run, and checks that Finance can use it next.

What you'd notice:
- **A new "Audit log" page for admins.** It lists sensitive actions: who uploaded, replaced or deleted a document; who changed an item's owner or backup owner; who gave or took away someone's department access; who changed someone's role or deactivated them; who added or removed a tool's how-to resource. Each line shows who, what, when and on what. Nobody, including admins, can edit or delete lines from the screen.
- **The Document Center gets the same protections as compliance documents:** a 25 MB limit, an allowed-file-types list, 5-minute view links, and deletes that can no longer leave "broken" entries behind.
- **"Connect" buttons for QuickBooks and similar tools become plain website links.** The code behind them was never set up and was built in a way the security rules forbid.
- **Clearer screens:** loading, empty and error messages, and phone-sized layouts, checked on each Phase 1–5 screen.
- **A short admin guide** in the repository: inviting people with department access, adding a tool, adding a compliance item, assigning owners, and what reminders to expect.

Terms used:
- *RLS (row level security):* rules inside the database that decide who can see or change each row.
- *Trigger:* a rule that runs inside the database whenever a row changes. The audit log uses triggers, so actions are recorded even if someone goes around the app.
- *Signed link:* a temporary download link that stops working after a few minutes.

## Why
The Phase 6 instructions (2026-12-21): security review, audit log, screens pass, admin documentation, and a check that the Legal & Compliance setup can be reused for Finance. The review is in `docs/reviews/2026-12-21-phase-6-findings.md`: no High findings, 7 Medium, 8 Low.

## Risk
- **Document Center rule change (M4):** if any documents exist with no organization, they'd disappear from view after the change. The snapshot script counts them first; if the count isn't 0, I stop and ask.
- **Bucket limits (M1):** a file type someone has uploaded before might be refused next time. Existing files are untouched. The snapshot lists the file types already in the bucket, so the allowed list can include them.
- **Audit triggers:** a mistake in a trigger could block the action it records (for example, saving an owner). Each trigger is written so a logging problem never blocks the real action, and they're tested on dev first.
- **Who notices:** admins and anyone using the Document Center. Worst case: an upload or a save fails with an error until the rollback script runs.

## What was touched
- Screens / features: Document Center (upload, view, delete), Accounting page and other pages with "Connect" buttons, Compliance and Tool sections (messages, phone layout), new Audit log page for admins, admin navigation.
- Code files (estimate): `src/hooks/useRealDocuments.ts`, `src/components/DocumentViewer.tsx`, `src/components/DocumentUpload.tsx`, `src/components/DocumentEditor.tsx`, `src/components/Operations/OperationsPage.tsx`, `src/components/Compliance/ComplianceSection.tsx`, `src/components/Compliance/RunRemindersButton.tsx`, other Phase 1–5 components as the screens pass finds, new `src/services/auditLogService.ts`, new `src/components/AuditLog/AuditLogPage.tsx`, the router and admin menu, new pure helper `src/utils/auditLog.ts` with `tests/auditLog.test.ts`, `.env.development` (comment only), `package.json` (new test command).
- Database:
  - `supabase/migrations/20261222120000_audit_log.sql`
  - `supabase/migrations/20261222130000_document_center_hardening.sql`
  - each with a snapshot and a rollback script in `supabase/rollbacks/`
- Docs: new `docs/admin-guide.md`, the findings report, `docs/CHANGELOG.md` at close.
- Settings (Netlify, Supabase, GitHub): none.

## Plan
1. **Read-only check first (M5).** The snapshot script for the audit migration prints the definition of `user_is_admin()`. You run it on dev and production and paste me the output. If it only counts active admins of your own organization, I add it to the repository unchanged. If not, I write a Deviation and ask before touching it.
2. **Audit log migration** (`20261222120000_audit_log.sql`):
   - New table `audit_log`: organization, who did it (and their email at the time), action, what it was done to (type, id, readable name), the before/after details that matter, and when.
   - RLS: admins of the organization (and super admins) can read their organization's rows. No one can add, change or delete rows from the app; only the database triggers write.
   - Triggers on: compliance document added (upload or new version) and deleted; Document Center document added, replaced and deleted; how-to resource added and removed; compliance item owner or backup owner changed, admin-only flag changed, item deleted; tool owner changed; department access given and removed; a person's role changed, or deactivated/reactivated.
   - No existing data changes. Nothing is back-filled: the log starts when the migration runs.
3. **Document Center migration** (`20261222130000_document_center_hardening.sql`):
   - Bucket `documents`: 25 MB limit and an allowed-types list (the compliance list, plus any type the snapshot finds already in use).
   - The four `documents` rules: require the user's own organization and an active account; remove the "no organization" loophole.
4. **Document Center code:** check type and size before uploading; delete the list entry before the file; 5-minute view links with no public fallback; clear error messages. Saving an edited text document also updates its entry so the audit log records the replace.
5. **"Connect" buttons (M6):** show those tools as plain website links. The OAuth code stays in the repository, unused, for a future server-function phase.
6. **Audit log screen:** admin-only page with filters (action, person, date range), newest first, 50 per page, readable on a phone. Linked from the admin menu.
7. **Screens pass:** on the local dev site at desktop and phone width, go through the Legal page (tools, status cards, how-to resources, compliance items, item details), the tool registry admin page, user management and department access, and the new audit page. Fix missing loading, empty or error messages and layouts that break on a phone. Each fix gets a line in this record.
8. **Admin guide** (`docs/admin-guide.md`), in plain English.
9. **Finance proof on dev:** after you choose the Finance department (see question below), add a test tool and test compliance item there through the local app on the **dev** database, check the card, status and a practice reminder run, then delete them. Record the result.
10. **L1:** fix the misleading `.env.development` comment.
11. Run every check (type checks, the reminder, invitation and status-card tests, the new audit-log test, lint, build) and record results.
12. Pull request into `main`. You run the migrations on dev (snapshot → migration → verification), check on the dev site, then production before the release pull request.

**Not in this change (deferred):** the Low findings L2–L8; moving Bill.com, QuickBooks and Parable into the registry (Finance phase); any live vendor connection; the Dashboard crash (CHG-0008).

**Owner's answers (2026-12-21):**
- Finance department: **`accounting`** (Operations Center). Used for step 9.
- "Parable" is Live Your Parable; its correct title is **"Parable"**. See Deviations.
- Document Center deletes: **only people who have access to the document, and admins** — not everyone in the organization. See Deviations.

## Database changes
- What data changes: none to existing rows. A new table (`audit_log`) and triggers are added; the `documents` bucket gets limits; four `documents` access rules are replaced with stricter versions; `documents` gets two new, empty columns, `uploaded_by` and `file_replaced_at` (Deviations 2 and 3).
- Backup confirmed: the audit log snapshot was run on dev and production and its output pasted into the session on 2026-12-23. The Document Center snapshot still has to be run on each database before its migration.
- **Order matters:** run both migrations on a database *before* the new app version goes live there. The new version needs the new columns; the old version keeps working after the migrations.
- Migration file(s): `20261222120000_audit_log.sql`, `20261222130000_document_center_hardening.sql`
- Undo steps: run the matching rollback scripts in `supabase/rollbacks/` in reverse order (document hardening first, then audit log). The document rollback restores the four old rules and the bucket's old settings from the snapshot output. The audit rollback removes the triggers and the table (its log lines are lost; the snapshot can't keep them).

## Deviations
1. **2026-12-21, owner's instruction with the plan approval:** rename the "Live Your Parable" card on the Accounting page to "Parable". Code only (`OperationsPage.tsx`), no data.
2. **2026-12-21, owner's instruction with the plan approval:** Document Center deletes are limited to admins and people with access to the document. A Document Center document records no department or uploader, so the owner chose (2026-12-21): **the person who uploaded it, and admins.**
   - The Document Center migration adds a column `uploaded_by` to `documents`. The database fills it in with the signed-in person on upload; the app can't set it to someone else.
   - Existing documents have no uploader, so only admins can delete them.
   - The file in storage follows the same rule: only the uploader or an admin can delete it.
   - Viewing, uploading and replacing are unchanged (everyone in the organization).

Deviations 3 to 7 came up during the work (2026-12-23). They are built and tested on the branch, but nothing has been merged or run on a real database. **Approved by the owner on 2026-12-23.**

3. **The audit log records a little more than planned:** compliance items created, item dates changed, tools added or removed, and people removed. `documents` gets a `file_replaced_at` column so that replacing a file with one of the same name and size is still recorded.
4. **One file type already in use is not allowed for new uploads.** The plan said the allowed list would include any type already in the bucket. The one stored file on production is marked `application/octet-stream`, which means "unknown". Allowing that would let any kind of file in. The existing file is untouched and still opens.
5. **Fix for how-to PDFs left behind (finding M8)**, added to the Document Center migration as two extra storage rules for admins.
6. **Extra protection on Document Center entries:** the database now refuses changes to an entry's uploader, organization or file path, and refuses two entries for one file. New files go into a folder per organization and person. Without this, the "uploader only" delete rule could be worked around.
7. **Small fixes found in the screens pass:**
   - phone layout for the whole app, including the top bar (finding M9)
   - document dates showed one day early in Arizona in the document list, search, widget and email text
   - "View All Requests" in the access-requests menu opened a page that doesn't exist

## Tests and checks
All on 2026-12-23. The commands were run on the branch; the last full run is recorded at the end.

**Database, on a throwaway local Postgres (made-up data only, no real database).** It used the project's real migrations from Phase 1 on, over simplified stand-ins for the parts Supabase provides, so the hosted databases still need the by-hand checks below.
- Both migrations apply, and apply again without errors. Both rollbacks restore the old state, and the migrations then re-apply.
- Refused as intended: an entry with no organization, an entry pointing at another organization's file, uploading into a colleague's folder, changing the uploader, and moving a file.
- Someone who didn't upload a document deletes 0 rows; the uploader and an admin can delete.
- Another organization's admin and non-admins see no audit lines. Nobody can add, change or delete audit lines.
- Not tested: deleting a whole organization with the audit triggers in place.

**Screens, in a browser with made-up data (no real database).**
- Audit log: 62 lines page as 1–50 and 51–62; type and date filters work; a non-admin sees "Access Restricted".
- Document Center: an admin sees Delete on every document, a user only on their own.
- Accounting page (Finance): a test tool, two test items and the status card show correctly, with no code changes specific to Finance.
- When items fail to load, a non-admin now sees the error.
- At phone width (375 pixels) none of the 8 pages checked runs off the screen, apart from 3 pixels on the Accounting page. The Dashboard was not re-measured after the fix.

**Commands**

| Command | Result |
|---|---|
| `npx tsc --noEmit -p .` | Pass |
| `npm run typecheck:functions` | Pass |
| `npm run test:reminders` | 17 of 17 |
| `npm run test:invitations` | 20 of 20 |
| `npm run test:status-cards` | 7 of 7 |
| `npm run test:documents` (new) | 5 of 5 |
| `npm run test:audit-log` (new) | 5 of 5 |
| `npm run lint` | 0 errors, 381 warnings (same as before) |
| `npm run build:development` | Pass |

The reminder rules were also run once on a made-up Finance item: the owner gets the 30-day reminder, and once overdue the owner and admins hear about it. A backup owner without Accounting access gets nothing, as intended.

**Not done yet:** the Finance test on the real dev database (plan step 9). It needs a signed-in admin, so it's steps 8 to 10 of the by-hand list below.

## How to check by hand
On the dev site, after the dev migrations have run and the pull request is merged:

| # | Do this | You should see |
|---|---|---|
| 1 | Sign in as an admin and open **Audit Log** in the menu | The page opens; "Nothing recorded yet" the first time |
| 2 | Upload a small PDF in the Document Center, view it, then delete it | It opens, it's deleted, and the audit log has "Document uploaded" and "Document deleted" with your name |
| 3 | Try to upload a `.html` file or one over 25 MB | A message says it can't be uploaded |
| 4 | Sign in as a non-admin and open Documents | No Delete button on other people's documents; no Audit Log in the menu |
| 5 | Change an item's owner, and a user's departments | Two new audit lines showing before and after |
| 6 | Add a how-to PDF to a tool, then remove it. Run the Document Center snapshot again | No `orphan_file` row for that PDF |
| 7 | Open Operations Center > Accounting | "Parable" card, no Connect buttons |
| 8 | **Finance test:** on that page add a tool "Finance test" (Status card) and an item due in 20 days, linked to it, owned by you | The card shows "Due soon" |
| 9 | Click **Run reminders now**. Only go on if it says practice mode | Your item is listed as a 30-day reminder, and nothing is sent |
| 10 | Delete the test item and tool | Both are gone, with audit lines |
| 11 | Open the site on a phone | Pages fit the screen; wide tables scroll sideways |

## Undo steps
1. Revert the pull request in `main` (and in `production-redemption` if released).
2. On each database where the migrations ran, run `supabase/rollbacks/20261222130000_document_center_hardening.rollback.sql`, then `supabase/rollbacks/20261222120000_audit_log.rollback.sql`. The second one deletes the audit log's lines.

## Approvals
- Plan approved by owner: 2026-12-21
- Deviations 3 to 7 approved by owner: 2026-12-23
- Merge approved by owner:
