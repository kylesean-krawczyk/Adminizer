# CHG-0009: Hardening, audit log and Finance readiness (Phase 6)

| | |
|---|---|
| Status | In progress |
| Risk | Medium: two database migrations, one of which tightens the Document Center's access rules |
| Branch | chg-0009-hardening |
| Pull request(s) | (to come) |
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
- What data changes: none to existing rows. A new table (`audit_log`) and triggers are added; the `documents` bucket gets limits; four `documents` access rules are replaced with stricter versions; `documents` gets a new, empty `uploaded_by` column (Deviation 2).
- Backup confirmed: snapshot output saved on (date, to come)
- Migration file(s): `20261222120000_audit_log.sql`, `20261222130000_document_center_hardening.sql`
- Undo steps: run the matching rollback scripts in `supabase/rollbacks/` in reverse order (document hardening first, then audit log). The document rollback restores the four old rules and the bucket's old settings from the snapshot output. The audit rollback removes the triggers and the table (its log lines are lost; the snapshot can't keep them).

## Deviations
1. **2026-12-21, owner's instruction with the plan approval:** rename the "Live Your Parable" card on the Accounting page to "Parable". Code only (`OperationsPage.tsx`), no data.
2. **2026-12-21, owner's instruction with the plan approval:** Document Center deletes are limited to admins and people with access to the document. A Document Center document records no department or uploader, so the owner chose (2026-12-21): **the person who uploaded it, and admins.**
   - The Document Center migration adds a column `uploaded_by` to `documents`. The database fills it in with the signed-in person on upload; the app can't set it to someone else.
   - Existing documents have no uploader, so only admins can delete them.
   - The file in storage follows the same rule: only the uploader or an admin can delete it.
   - Viewing, uploading and replacing are unchanged (everyone in the organization).

## Tests and checks
(to come)

## How to check by hand
(to come, after the work is done)

## Undo steps
1. Revert the pull request in `main` (and in `production-redemption` if released).
2. Run the two rollback scripts, in reverse order, on each database where the migrations ran.

## Approvals
- Plan approved by owner: 2026-12-21
- Merge approved by owner:
