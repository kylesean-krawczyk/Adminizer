# Phase 6 findings: security review and replication check (2026-12-21)

This is the review of everything built in Phases 1–5, done before any change. It goes with Change Record CHG-0009 (`docs/changes/2026-12-21-hardening-and-replication.md`), which lists what will be fixed.

**Severity levels**
- **High:** someone could see or change data they shouldn't, right now. Fix before anything else.
- **Medium:** a real gap that needs a mistake, an unusual action or an older part of the app to become a problem. Fix in this phase.
- **Low:** worth knowing; safe to leave for later.

**Updated 2026-12-23** with what was learned while fixing: M5 is resolved, M2 and M6 are corrected, and M8 and M9 are new.

**Summary:** no High findings. 9 Medium findings: 8 fixed in CHG-0009, and M5 turned out fine. 10 Low findings: L1 fixed, the rest recommended for later. The fixes take effect once the CHG-0009 migrations have run and the new version is deployed. The audit log (item 2 of Phase 6) is new work, not a finding.

## What was checked and is fine

| Area | Result |
|---|---|
| RLS (database row rules) on every new table | On for all 8 tables added in Phases 1–5: `user_department_access`, `tool_registry`, `compliance_items`, `compliance_documents`, `notification_log`, `user_notifications`, `tool_resources`, `account_locks`. Signed-out visitors (`anon`) have no access to any of them. Each rule limits rows to the user's own organization, and department tables use `has_department_access()`. |
| Status view | `compliance_items_with_status` runs "as the person asking" (`security_invoker`), so the item rules above still apply through it. |
| Storage buckets | `compliance-documents` and `tool-resources` are private, with a 25 MB limit and an allowed-file-types list enforced by Supabase itself (not just the screen). Files can only be read if their database record is visible to you. |
| Signed links (temporary download links) | Compliance documents and tool resources: 5 minutes. |
| Secrets in the browser app | None. The only keys in the code and the committed settings files are the Supabase "anon" (public) keys; I decoded them and they carry the `anon` role, not the master key. The service-role key is only read inside Netlify functions. The CHG-0006 build guard is in place. |
| Admin-only actions | Enforced by the database, not just hidden buttons: adding/editing/removing tools, creating/deleting compliance items, changing owners or the admin-only flag (a database trigger blocks non-admins), adding/removing how-to resources, deleting compliance documents, changing department access. The Netlify functions (`compliance-notifications-admin`, `send-invitation-email`) check on the server that the caller is an active admin. |
| Upload checks on Phase 3 and 5 | File type and size are checked in the screen **and** by the bucket. Files go into an `<organization>/<item or tool>/` folder, which the storage rules check. |
| Owners must have access | A database check refuses an owner or backup owner who can't see the item's department. |

## Medium findings

**M1. Document Center uploads have no size or file-type limit.** The older Document Center (not the Phase 3 compliance documents) uses the `documents` bucket, which was created without limits. The screen's file picker suggests file types, but dragging a file in, or calling Supabase directly, accepts any file of any size up to Supabase's project limit, including web pages that could run code when opened. **Fix:** set a 25 MB limit and an allowed-types list on the bucket (same list as compliance documents), and check the file in the screen before uploading.

**M2. Deleting a Document Center file removes the file first, then the list entry.** If the second step fails, the list keeps an entry whose file is gone. This is one way the "broken documents" on the live site (open item 5) can happen. **Fix:** remove the list entry first, then the file, and show an error if either step fails. *Correction (2026-12-23): the first version said Phase 5 how-to resources already did this correctly. They don't; see M8. The production snapshot shows 5 document entries but only 1 stored file, so 4 entries on the live site are already broken.*

**M3. The Document Center viewer uses 1-hour links and falls back to a public link.** Everywhere else uses 5 minutes. The fallback to a "public" link is left over from when the bucket was public; it now just shows a broken viewer instead of an error. **Fix:** 5-minute links, no fallback, a clear error message.

**M4. Document Center entries with no organization are open to every signed-in user, in every organization.** The `documents` rules still allow rows whose organization is blank, and they let anyone signed in **create** such a row. Such a row can then be read, changed and deleted by anyone with an account. Known since Phase 0 and left alone then. The app always fills in the organization, so this needs someone to go around the app. **Fix:** a migration that changes the four `documents` rules to require the user's own organization (and an active account). The snapshot script first counts rows with no organization; if any exist, I'll stop and ask before applying.

**M5. The function that decides "is this person an admin" is not in the code repository.** `user_is_admin()` is used in more than 30 rules, but it was created by hand in Supabase at some point, so I can't confirm from the code that it (a) only counts active accounts and (b) only counts admins of the user's own organization. Removed people are already locked out of signing in (CHG-0004), so the risk is small, but it is the most important rule in the app. **Fix:** the snapshot script prints its definition on dev and production. If it's correct, I'll add it to the repository as-is so it's tracked. If it isn't, I'll write that under Deviations and ask before changing it. **Resolved (2026-12-23):** your snapshots show the same definition on dev and production, and it only counts active admins. No fix was needed; it's now tracked in the audit log migration.

**M6. Leftover "Connect" (OAuth) code would put vendor secrets in the browser.** "Connect" buttons appear on the Google, Slack, Mailchimp, Gusto and YouTube cards, and for QuickBooks on the admin "OAuth" page. *(Correction: the first version said the QuickBooks card itself showed the button.)* The code behind it (`src/lib/oauth.ts`) is designed to read the vendor's *client secret* into the browser and to keep the vendor's access tokens in a table the browser reads. It doesn't work today (nothing is set up), but it is exactly what the Master Context rules forbid, and Finance is the next department. **Fix:** show these tools as plain website links, as for other tools, so nothing can start that flow. A real QuickBooks connection, if wanted, becomes its own phase with a server function, after you confirm the vendor API.

**M7. Non-admins see nothing when compliance items fail to load.** If loading fails, an admin sees the error, but a non-admin's Compliance section silently disappears, which looks like "you have nothing". **Fix:** show non-admins a short error message too. (Part of the screens pass, item 3.)

**M8 (new, 2026-12-23). Removing a how-to resource leaves its PDF in storage.** The entry goes, but the storage rule for reading the file needed that entry, so the file delete quietly did nothing. The leftover file is private and nobody can open it from the app, but it isn't really deleted. Confirmed on a test database with the project's own rules: 0 files deleted before the fix, 1 after. **Fix:** admins can read files in their own organization's folder, which lets the delete work. Files already left behind are listed by the second snapshot script as `orphan_file`; nothing removes them automatically.

**M9 (new, 2026-12-23). Every wide page ran off the side of a phone.** Leftover starter styling let the app grow as wide as its widest table: 753 pixels for Documents on a 375-pixel phone, so buttons and columns were off screen. **Fix:** one style rule for the whole app, and a top bar that shrinks. Tables now scroll sideways inside their own box.

## Low findings (recommend deferring)

| # | Finding | Recommendation |
|---|---|---|
| L1 | `.env.development` still has a comment telling people to add `VITE_ANTHROPIC_API_KEY`, the opposite of the CHG-0006 rule. | **Fix now** (comment only, no behavior). |
| L2 | `VITE_FRED_API_KEY` and `VITE_BEA_API_KEY` (free government economic-data keys) would be published in the browser if set. The build guard doesn't catch them. | Defer to the AI/economic-data phase. Adding them to the guard now could stop a Netlify build if they're set there. |
| L3 | A person who is deactivated keeps their current sign-in token for up to about an hour (sessions are ended and refreshing is blocked by CHG-0004). | Defer. It's a Supabase setting (token lifetime); shorter means more frequent refreshes. |
| L4 | If an owner (non-admin) uploads a compliance file and saving its record fails, the file stays in storage, private and unlisted, because only admins can delete files. | Defer to the optional "check for broken documents" admin tool. |
| L5 | Item owners (non-admins) can change dates, the "does not expire" box and the linked tool. That's by design, but it means an owner can stop reminders. | No change; the new audit log will record it. |
| L6 | The Arizona "Standing" box is chosen by tool name (`CHECKED_STANDING_TOOLS`). Renaming the tool hides it. | Defer; documented in the admin guide. |
| L7 | The organization logo upload accepts SVG files into a public bucket. Shown as an image, so scripts in it don't run. Outside Phases 1–5. | Defer. |
| L8 | The committed `.env.development` points at an old Supabase project. Your local `.env.development.local` and the Netlify settings override it, so nothing uses it. | Defer; tidy up with the next settings change. |
| L9 | "Open in Office Online" in the document viewer sends that document's temporary link to Microsoft so it can display the file. Only happens when someone clicks it. | Defer; decide whether you want to keep the button. |
| L10 | Someone who goes around the app and overwrites a Document Center file directly in storage leaves no audit line. Replacing it through the app is recorded. | Defer. |

## Replication: can Finance use the registry and compliance items with no code changes?

**Short answer: yes for the database and the two sections; a few screen and data items assume Legal.** The tool registry, compliance items, status cards, how-to resources, reminders and RLS all take the department as a value, and nothing in them is tied to Legal. The reminder job and email labels already know every department name. Finance is already in the list of departments people can be given access to.

What currently assumes Legal & Compliance, or would trip up Finance:

1. **Finance exists twice.** There's "Finance & Accounting" in Departments (`finance-accounting`, page `/department/finance-accounting`) and "Accounting" in the Operations Center (`accounting`, page `/operations/accounting`). Tools and items belong to exactly one of them and only show on that page. **Decided (2026-12-21): `accounting`**, in the Operations Center.
2. **Bill.com, QuickBooks Online and Live Your Parable are hard-coded cards** on the Accounting page, the way E-Verify was before Phase 2. Adding them to the registry without removing the hard-coded cards would show each twice. Moving them is a small code change for the Finance phase.
3. **All starter data is Legal-only.** The seeded tools (E-Verify, PCI, Brotherhood Mutual, Arizona) and the 12 starter compliance items were added only for `legal`. Finance starts empty, which is correct, but any Finance starter items would be added by an admin in the app or by a seed migration.
4. **The "Standing" box on status cards** only appears for the Arizona tool (L6). A Finance status card shows status and due date but no "checked by hand" box.
5. **PCI Compliance sits in Legal** even though it's about payments. If you'd rather it show under Finance, an admin can change the tool's department; its linked items would also need moving.
6. **"Parable"** was shown as "Live Your Parable". Confirmed and renamed to "Parable".
7. **Vendor connections:** Bill.com and QuickBooks have APIs, but per the rules nothing will claim live data until you confirm the vendor API and we build a server function. Until then they're launch links.

Proof step in CHG-0009: on the **dev** database only, I'll add a test tool and a test compliance item to the chosen Finance department through the app, check the card, status, badges and a practice reminder run, then delete them.
