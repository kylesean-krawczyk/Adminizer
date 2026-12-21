# CHG-0007: Status cards for PCI compliance and the Arizona Corporation Commission (Phase 5)

| | |
|---|---|
| Status | Done |
| Risk | Medium: one new table, a new private file area and two new columns on an existing table. All additions; nothing is removed from the database. |
| Branch | chg-0007-status-cards (work), chg-0007-close (this close-out) |
| Pull request(s) | Work into `main`: https://github.com/kylesean-krawczyk/Adminizer/pull/53 · Release into `production-redemption`: https://github.com/kylesean-krawczyk/Adminizer/pull/55 · Wrong-direction release, no files changed (see Deviation 2): https://github.com/kylesean-krawczyk/Adminizer/pull/54 |
| Opened | 2026-12-17 |

## Plain English
Legal & Compliance gets two "status cards": boxes on the page that show at a glance whether something is up to date.

### A. PCI Compliance card
PCI means the card-payment security rules that apply because the church takes gifts by card (through Pushpay).

- **Status is worked out, not typed in.** The card reads the two compliance items that are already linked to it: **PCI quarterly scan** and **PCI annual attestation**. The card shows the worse of the two:
  - **Current**: both are due more than 90 days from now;
  - **Due Soon**: one is due within 90 days;
  - **Overdue**: one is past its due date;
  - **Needs date**: an item has no due date yet.

  The card also shows the next due date and who owns that item. Change an item's due date and the card changes too. These are the same items that already send the email and bell reminders, so the card and the reminders always agree.
- **A button to open the scan vendor's website.** The address comes from the tool list. An admin types it in with the existing Edit tool screen, because we don't have it yet.
- **How-to resources.** A small list under the card holds Pushpay's PCI guidance PDFs (uploaded into a private file area and opened through short-lived links, like compliance documents) and/or web links. Anyone who can see Legal & Compliance can open them. Only admins can add or remove them.
- **No live vendor data.** The card doesn't claim to talk to the scan vendor. That would only be added if you confirm a vendor connection exists.

### B. Arizona Corporation Commission card
This follows the audit recommendation: **one source of truth**, the existing **"Annual Arizona report"** compliance item.

- **Replaces the old "Corporate Status Dashboard" widget.** That widget saved everything in each person's own browser.
- **The card reads from the compliance item and saves through it.** The card always shows:
  - **Annual report status:** Current / Due Soon / Overdue, worked out from the item's due date, as everywhere else. The old widget's own 30-day rule goes away.
  - **Annual report due date.** This is the compliance item's date, so the Phase 4 reminders already cover it.
  - **Standing on Arizona Corporate Status:** Active / Inactive / Not in good standing / Unknown, plus the **date it was last checked**. Someone looks it up on the Commission's public business search and records it on the card.
  - **The organization's real name**, instead of the fixed "Redemption Church Flagstaff".
  - **A button to open the Commission's website**, and a **"Search entity status"** button that opens the public business search (`https://arizonabusinesscenter.azcc.gov/businesssearch`, no login needed).
- **Who can update it:** admins, plus the item's owner and backup owner. These are the same people who can already edit the item.
- **No live lookup from the Commission's site.** It has no public data feed, and its business details are protected by reCAPTCHA (a "prove you're human" check), so an automatic lookup would mean getting around that check. We won't do that.
- **"Arizona Corporation Commission" moves into the tool list** as a status card, like E-Verify did in Phase 2. The old hard-coded link card, which spelled it "Corporate", is removed.

## Why
- Phase 5 of the build plan.
- The audit of the Arizona card found five problems:
  1. its details lived only in one browser;
  2. the organization name was fixed in the code;
  3. it sent no reminders;
  4. it duplicated the "Annual Arizona report" item;
  5. the portal name was misspelled.

## Risk
- **New database pieces.** If a security rule is wrong, someone without Legal & Compliance access could see a resource. The test list checks this with a user who has no Legal access.
- **Old browser-only details on the Arizona card are not carried over.** You confirmed all production data so far is test data (2026-12-17). Anyone who typed real details into the old card would re-enter them on the new card.
- **The cards depend on the linked items.** If someone unlinks a PCI item from the tool, the card stops counting it. The card says "No linked compliance items" rather than showing Current.

## What was touched
- **Screens / features:**
  - Operations Center → Legal & Compliance: the new PCI and Arizona cards;
  - the Department Tools list;
  - the Arizona widget is removed.
- **Code files:**
  - new `src/components/ToolRegistry/StatusCardPanel.tsx`: status, next due date, owner and, for the Arizona card, the standing check;
  - new `src/components/ToolRegistry/ToolResourcesList.tsx`: the how-to resources list;
  - new `src/services/toolResourcesService.ts`;
  - new `src/utils/statusCard.ts` (worst status wins) and its tests, `tests/statusCard.test.ts`;
  - `src/components/ToolRegistry/RegistryToolCard.tsx` and `RegistryToolsSection.tsx`: status cards show the panel, the resources and the website button;
  - `src/services/complianceService.ts`: linked items, saving the checked standing, and a signal so the cards refresh as soon as an item changes on the page;
  - `src/types/compliance.ts`, `src/types/departmentTools.ts`;
  - `src/components/Operations/OperationsPage.tsx`: old widget and misspelled link card removed;
  - deleted `src/components/Operations/CorporateStatusWidget.tsx`;
  - `package.json`: new check `npm run test:status-cards`.
- **Database:**
  - migration `supabase/migrations/20261217120000_status_cards.sql`;
  - snapshot `supabase/rollbacks/20261217120000_status_cards.snapshot.sql`;
  - rollback `supabase/rollbacks/20261217120000_status_cards.rollback.sql`.

  The compliance status view is re-created with the same definition so that it includes the two new fields.
- **Settings (Netlify, Supabase, GitHub):** none. No new secrets.

## Plan
1. Write the migration:
   - **New table `tool_resources`:** one row per PDF or web link, tied to a tool. Its security rules:
     - **Read:** people in the organization who can access the tool's department (`has_department_access`).
     - **Add / remove:** admins only.
     - **Super admins:** everything.
     - **People who aren't signed in:** nothing.
   - **New private file area (bucket) `tool-resources`:** PDFs only, 25 MB limit. Files are stored as `<organization>/<tool>/<file>`. They open through short-lived signed links, with the same read rule as the table.
   - **Two new optional fields on `compliance_items`:** `external_status` (for example "Active") and `external_status_checked_on` (a date). Owners and backups may edit them, like other item details.
   - **For every organization:**
     - add "Arizona Corporation Commission" to the Legal tool list (status card, `https://ecorp.azcc.gov/`);
     - link the "Annual Arizona report" item to it, only if that item isn't already linked to something else.
   - A verification block at the end.
2. Write the snapshot script (the backup record) and the rollback script (the undo).
3. Build the status-card logic and its tests.
4. Build the card screens and the resources list.
5. Remove the old widget and the misspelled link card.
6. Run all checks: type checks, reminder tests, invitation tests, lint, build.
7. Test by hand on local dev, then open a pull request to `main`.

## Database changes
- **What data changes:**
  - one new empty table;
  - one new empty private bucket;
  - two new empty columns on `compliance_items`;
  - one new tool-list row per organization;
  - "Annual Arizona report" gets linked to that tool.

  No existing data is changed or removed.
- **Backup confirmed:**
  - dev: the owner ran the snapshot and saved its output on 2026-12-19, before the migration;
  - production: the owner ran the snapshot on 2026-12-21, before the migration.
- **Migration file(s):** `20261217120000_status_cards.sql`. Run order:
  1. its snapshot;
  2. the migration;
  3. its verification block.

  Dev first, then production.
- **Undo steps:** first empty the `tool-resources` bucket in Storage, then run the rollback script. It:
  1. removes the bucket's file rules and the resources table;
  2. removes the Arizona tool row, which unlinks the Arizona item automatically;
  3. removes the bucket. It stops, and undoes nothing, if files are still in it;
  4. drops the two columns and re-creates the status view exactly as before.

## Deviations
1. **2026-12-19: the entity search link was wrong** (found by the owner in hand testing; fix requested by the owner).
   - The "Search entity status" button pointed to the old eCorp address, which now leads to a business login page.
   - It now opens the public search, which needs no login: `https://arizonabusinesscenter.azcc.gov/businesssearch`.
   - The standing box's heading is now "Standing on Arizona Corporate Status" instead of "Standing on eCorp" (owner's wording, 2026-12-19). The Arizona Business Center is only one part of the Corporation Commission, so the heading doesn't name it.
   - Code only; no database change.
   - Also found while checking `https://arizonabusinesscenter.azcc.gov/businessinfo` for the owner: the site's business details are protected by reCAPTCHA (a "prove you're human" check). This confirms a live automatic lookup isn't possible without getting around that check, which we won't do. Recording the standing by hand stays the right approach.
   - The tool's own website link in the database is still `https://ecorp.azcc.gov/`. It forwards to the Arizona Business Center home page, so it works. An admin can change it with the tool's Edit button; no migration is needed.
2. **2026-12-21: the first release pull request went the wrong way.**
   - Pull request #54 merged `production-redemption` **into** `main` instead of the other way round, so the live site didn't change.
   - It changed no files: it carried only the merge records of earlier releases, which `main` already had.
   - Fixed by pull request #55, which merged `main` into `production-redemption`. Both were merged by the owner.
   - **Lesson:** in a release pull request, "base" is `production-redemption` and "compare" is `main`.

## Tests and checks
2026-12-17, on branch `chg-0007-status-cards`, before the migration was run anywhere:
- `npx tsc --noEmit -p .`: passed.
- `npm run typecheck:functions`: passed.
- `npm run test:reminders`: 17 of 17 passed.
- `npm run test:invitations`: 20 of 20 passed.
- `npm run test:status-cards` (new): 7 of 7 passed. These tests cover:
  - Current → Due Soon → Overdue as the scan date moves;
  - Needs date;
  - no linked items;
  - the Arizona item's states.
- `npm run lint`: 0 errors, 381 warnings. That's 3 fewer than the known 384, because the old widget is gone.
- `npm run build:development`: built.
- Local dev server: starts. The sign-in page shows no new errors. Hand tests wait for the migration on dev.

2026-12-19, dev database (`qjmlvvniouypfdlidpgr`):
- The owner ran the migration and its verification block.
- Verification 4, storage rules: 3 rows (read, upload, delete), as expected.
- Verification 4, `tool_resources` rules: 4 rows (select, insert, delete, super admin), as expected. Confirmed by the owner.
- Owner decision: the PCI and Arizona compliance items stay visible to everyone with Legal & Compliance access (not admin-only), so everyone sees the same card status.
- Hand tests: all 8 checks under "How to check by hand" passed (owner, 2026-12-19). This includes checks 1–8 after the search-link and heading fixes (Deviation 1).

2026-12-20: pull request #53 was merged into `main` (dev site).

2026-12-21, production database (`abgtunvbbtlhsjphsvqq`) and release:
- The owner ran the snapshot, the migration and the verification block. All verification results were as expected.
- Released to the live site by pull request #55 (`main` into `production-redemption`), merged by the owner.
- Final checks, on branch `chg-0007-close` (the same code as `main` and `production-redemption`):
  - `npx tsc --noEmit -p .`: passed (exit 0).
  - `npm run typecheck:functions`: passed (exit 0).
  - `npm run test:reminders`: 17 of 17 passed.
  - `npm run test:invitations`: 20 of 20 passed.
  - `npm run test:status-cards`: 7 of 7 passed.
  - `npm run lint`: 0 errors, 381 warnings.
  - `npm run build:development`: built.
- Live site check by the owner: done, all checks passed (owner, 2026-12-21).

## How to check by hand
1. **PCI card changes with the dates.** Open Legal & Compliance as an admin.
   - Set "PCI quarterly scan" due 200 days out and "PCI annual attestation" 300 days out → the PCI card shows **Current**.
   - Change the scan to 30 days out → **Due Soon**, with that date and its owner.
   - Change it to yesterday → **Overdue**.
2. **PCI launch link.** Edit the PCI tool and add the vendor's website → an "Open" button appears and opens it in a new tab.
3. **PCI resources.**
   - Upload a PDF → it opens.
   - Add a web link → it opens.
   - As a non-admin with Legal access, you can open both but see no Add or Remove buttons.
4. **Arizona card.**
   - It shows your organization's real name, the annual report status and due date from the "Annual Arizona report" item, and the website and "Search entity status" buttons.
   - "Search entity status" opens the public business search, with no login page.
   - The standing box is headed "Standing on Arizona Corporate Status".
   - Change the item's due date → the card changes.
   - Record "Active", checked today → you see it with today's date.
   - Reload on another computer → it's still there.
5. **Department access.** Sign in as a user without Legal & Compliance access → neither card nor any resource is visible. Opening a resource's address directly also fails.
6. **Reminders still work.** Admin → "Send test notification" still works, and the Arizona item still appears in reminders.
7. **Fallback (replaces the "lookup is blocked" test, as there is no live lookup).**
   - With no "Standing" recorded yet, the Arizona card says "Not checked yet" and "Last checked: —". The rest of the page works normally.
   - If the linked items can't be loaded (for example with the network off in the browser's developer tools), each card says "Status unavailable: could not load the linked compliance items" instead of breaking the page.
8. **No linked items.** Temporarily unlink both PCI items (edit each one → Linked tool: none) → the PCI card says "No linked items". It does not say Current. Link them again afterwards.

## Undo steps
1. Revert pull request #55 on `production-redemption` (the live site) and #53 on `main` (the dev site). #54 changed no files and needs no undo.
2. In Supabase Storage, empty the `tool-resources` bucket (download anything you want to keep first).
3. Run `supabase/rollbacks/20261217120000_status_cards.rollback.sql` in the Supabase SQL editor, then its check query at the end: dev first, then production.
4. Recorded standings on the Arizona card are lost. The compliance items, their dates, owners and documents stay.

## Decisions for the owner (answered 2026-12-17)
1. **Change number:** Phase 5 is CHG-0007; the Dashboard crash fix becomes CHG-0008. Approved.
2. **Who adds resources:** admins only. Approved.
3. **Arizona standing choices:** fixed list: Active / Inactive / Not in good standing / Unknown. Approved.

## Approvals
- Plan approved by owner: 2026-12-17
- Merge approved by owner: 2026-12-21 (the owner wrote: "The live site has been checked, the /close-change command implies all checks were made.")
