# CHG-0002: Expiration notifications (Phase 4)

| | |
|---|---|
| Status | Live on production with sending on; last check (7:00 scheduled run) on 2026-12-10 |
| Risk | Medium: sends real emails to staff and adds two database tables; no existing data is changed |
| Branch | chg-0002-expiration-notifications |
| Pull request(s) | https://github.com/kylesean-krawczyk/Adminizer/pull/35 |
| Opened | 2026-12-09 |

## Plain English
Every morning at 7:00 Arizona time, Adminizer checks every compliance item (the Phase 3 list of policies, filings and certifications) and reminds the right people before anything expires or comes due.

- **The item's owner** gets an email and an in-app notification:
  - 90, 60, 30, 14 and 7 days before the due date;
  - on the due date itself;
  - once it's overdue: the day after the due date, then once a week until someone updates the date.
- **Once an item is overdue,** its **backup owner** gets the same reminders, and **admins** get one summary email listing the overdue items.
- **Each reminder is sent once.** Adminizer keeps a log of every message. If the job runs twice in one day, nothing is sent twice. When someone renews an item and puts in a new date, the reminders start over for the new date.
- **The bell icon at the top of Adminizer** shows a count of your unread reminders. It opens a list of the items you own, most urgent first.
- **Admins get a "Send test notification" button.** Pick an item and a person, and a real (clearly marked test) email and in-app message go out immediately, so delivery can be checked without waiting for a date.
- **Practice mode ("dry run"):** with a switch turned on in Netlify, the job writes down what it *would* send but sends nothing. It starts in practice mode on both sites.

The email is short and plain. It gives the item, its department, the due date, the days remaining (or days overdue), who the backup owner is, and a button that opens the item in Adminizer.

## Why
Phase 3 shows status on screen, but only if someone looks. Phase 4 makes sure the owner, and then the backup owner and admins, are told in time.

## Choice of scheduler: Netlify scheduled function
A **scheduler** is the thing that starts the job every morning. The two options:

| | Netlify scheduled function (chosen) | Supabase pg_cron + edge function |
|---|---|---|
| How it reaches production | Ships with the code through the usual pull requests and Netlify deploys | Edge functions must be deployed separately to each Supabase project by hand, plus database cron setup |
| Dev vs production | Automatic: the dev site uses the dev database, the live site uses production (set up last week) | Must be set up twice, separately |
| Existing pieces | Netlify already sends the invitation emails through Resend; the same key and sender address are reused | A Supabase invitation function also exists, but nothing schedules it |
| Limits | A run must finish within 30 seconds: plenty for one organization's items | Longer limits, not needed |

The schedule is set in UTC (world time): 14:00 UTC is 7:00 in Arizona, which has no daylight saving.

## Risk
- **Wrong or extra emails to real staff.** Reduced by: starting in practice mode; the log that blocks repeats; and testing with the test button and on dev before turning sending on.
- **A missed day** (for example a Netlify outage). The next run catches up: it sends the most recent reminder that is due and hasn't been sent, never a backlog of old ones.
- **A secret key** is needed on the server: the Supabase "service role" key, a master key that can read all data. It goes only in Netlify's environment settings, never in the app people download, in records or in the code. The browser never sees it.
- **The existing bell is currently broken**: it reads a table (`ai_notifications`) that was never created, so it shows nothing. This change gives the bell real content.

## What was touched
- **Screens:**
  - **The bell in the top bar** (rebuilt): an unread count, a "My items" tab (items you own or back up, most urgent first) and a "Reminders" tab (your reminders, with mark-as-read).
  - **Compliance item details, admins only:** a "Notifications" section with **Send test notification** and the item's full reminder history.
  - **Compliance list, admins only:** a **Run reminders now** button, which shows what was sent (or, in practice mode, what would have been sent).
  - **Direct links:** `/compliance/<item>` opens the item on its department page, or explains that the person has no access.
- **New server code (Netlify functions):**
  - `netlify/functions/compliance-notifications.ts`: the daily job.
  - `netlify/functions/compliance-notifications-admin.ts`: test notification and run now.
  - `netlify/lib/compliance/`:
    - `reminderRules.ts`: who gets what, and when.
    - `job.ts`: claim, send, log.
    - `email.ts`: templates and Resend.
    - `server.ts`: settings and department names.
    - Two test files.
- **App code:**
  - New: `src/services/notificationService.ts`, `src/components/Compliance/ComplianceItemLink.tsx`, `ComplianceNotificationsPanel.tsx`, `RunRemindersButton.tsx`.
  - Changed: `src/components/Notifications/NotificationCenter.tsx`, `ComplianceSection.tsx`, `ComplianceItemDetailModal.tsx`, `src/App.tsx` (the new link route).
- **Checks setup:**
  - `package.json`: `test:reminders` and `typecheck:functions`.
  - `tsconfig.netlify.json`.
  - `CLAUDE.md`: the checks list.
- **Database:** [supabase/migrations/20261209120000_create_notification_log.sql](../../supabase/migrations/20261209120000_create_notification_log.sql), plus its [snapshot](../../supabase/rollbacks/20261209120000_create_notification_log.snapshot.sql) and [rollback](../../supabase/rollbacks/20261209120000_create_notification_log.rollback.sql) scripts.
  - `notification_log`: the audit trail and "already sent" check.
  - `user_notifications`: the in-app messages, with read/unread status.
  - `claim_compliance_notification()`: reserves a reminder before it is sent. Only the server may call it.
- **Settings.** You add these in Netlify on each site; their values are never written down here.

  | Setting | What it is | Dev site | Live site |
  |---|---|---|---|
  | `SUPABASE_SERVICE_ROLE_KEY` | Supabase â†’ Project Settings â†’ API keys â†’ secret / service_role key of **that site's** database. Server only: never give it a `VITE_` prefix. | dev project's key | production project's key |
  | `COMPLIANCE_NOTIFICATIONS_DRY_RUN` | Practice mode. Anything except `false` means practice; missing also means practice. | `true` at first, `false` to test real sending | `true` until you approve |
  | `RESEND_API_KEY` | Already used by invitation emails; confirm it exists on both sites | confirm | confirm |
  | `APP_URL` | The site's own address, used for links in emails | dev site address | `https://admin.redemptionflagstaff.com` |

  For each one, set the scopes to include **Functions**.

## Plan
1. **Database migration** (dev first, then production, by you in the SQL editor, snapshot first):
   - `notification_log` with item, recipient, interval (for example `d30`, `due`, `overdue_1`, `overdue_8`), channel (`email`, `in_app`, `admin_summary`), the due date it was for, status (`sent`, `failed`, `dry_run`, `test`), and time sent.
     - A database rule makes a second "sent" row for the same item, person, interval, channel and due date impossible. That rule is the exactly-once guarantee.
     - Because the due date is part of that rule, a new due date starts a fresh cycle.
   - `user_notifications` with recipient, title, message, link, item, read time.
   - Row Level Security (the database's own access rules):
     - Users see only their own in-app notifications and can only mark them read.
     - Admins can read the whole `notification_log` for their organization.
     - Nobody can write to either table from the browser. Only the server job can.
2. **Reminder rules** (one shared piece of code used by the job and by the tests):
   - "Today" is Arizona time. The due date is the earlier of the expiration date and the next due date, the same as Phase 3's status.
   - Before the due date: the latest of 90/60/30/14/7 that has been reached and not yet sent.
   - On the due date: `due`.
   - After the due date: `overdue_1`, then `overdue_8`, `overdue_15`, and so on. Each goes to the owner and backup owner, plus one admin summary per day listing the newly escalated items.
   - Skip:
     - items marked "does not expire" or with no date;
     - people who are deactivated or no longer have access to the item's department;
     - non-admins on Admin only items.
     - Items with no owner yet are listed in the admin summary once overdue.
3. **Sending** (in this order):
   1. Claim the log row first.
   2. Send the Resend email and create the in-app notification.
   3. Mark the row `sent`.
   4. If the email fails, mark it `failed`, which lets the next day's run retry.

   In practice mode, nothing is claimed or sent; `dry_run` rows record what would have gone out.
4. **Daily job:** a Netlify scheduled function at 14:00 UTC that runs step 2 and step 3 for every organization in that site's database.
5. **Admin tools:** a signed-in, admin-checked server function for:
   - **Send test notification** (chosen item and person; subject starts with "[Test]"; logged as `test`, so it never blocks the real reminders);
   - **Run now** (runs today's job on demand, respecting practice mode).
6. **Email:** a plain, professional template with the reminder details, a link to the item, and the backup owner's name.
7. **In-app:**
   - the bell shows the unread count;
   - its list shows your items, most urgent first, then your recent reminders, with mark-as-read;
   - the item details show "Notifications sent" (admins).
8. **Checks:**
   - type check and build;
   - automated tests of the reminder rules (each interval fires exactly once; a second run the same day sends nothing; a new date resets the cycle);
   - a full dry run and real test sends on dev.
9. **End-of-phase report**, then release: `main`, dev, production migration, then promote to `production-redemption`, still in practice mode. Turn sending on only after you have read a production dry run.

## Decisions I made (say if you want any changed)
- **Overdue timing:** first overdue notice the day after the due date, then weekly. Waiting a full week for the first escalation seemed too slow.
- **Catch-up:** if an item is added with 45 days left, the owner gets the 60-day reminder right away ("45 days left"), then 30, 14 and so on. Reminders already passed are never sent late.
- **Admin summary:** goes to every active admin and master admin in the organization, once per day, only on days when an item newly becomes overdue or hits a weekly overdue step.
- **Email "from" address:** the same sender as the invitation emails.
- **Department names in emails:** your renamed names where set (for example Elder Board), otherwise the standard name.

## Database changes
- **What data changes:** two new, empty tables and one function. No existing table or row is changed.
- **Backup confirmed:** before running the migration on each database, you run the snapshot script and save its output. The output should show:
  - all three `exists` rows `false`;
  - the Phase 3 prerequisite `true`;
  - how many items currently have a due date.

  Production: (to be recorded). Dev: (to be recorded).
- **Order:** dev database first, then production, each in the Supabase SQL editor:
  1. snapshot;
  2. migration;
  3. the four verification queries at the end of the migration file. Run each one separately: the editor only shows the last query's result.
- **Undo steps:** the rollback script drops the two tables and the function. That deletes the notification history and in-app reminders only.

## Deviations
- **The bell's old content was removed.** The old bell showed "AI notifications" from a table that was never created, so it never displayed anything. The rebuilt bell shows only compliance items and reminders. The unused `NotificationCard.tsx` file is left in place, unchanged.
- **Practice mode is on by default.** If the `COMPLIANCE_NOTIFICATIONS_DRY_RUN` setting is missing, the job behaves as if it were `true`. A forgotten setting can never send emails.
- **Test notifications send for real even in practice mode.** That is their purpose: checking delivery. They are logged as `test` and never count as a reminder.
- **Added an automated test of the daily job itself,** with email and the database simulated, alongside the rule tests.
- **The pull request was merged by the owner before the merge approval was recorded here.** Recorded on 2026-12-09; the dev checks were then run on the merged code.
- **Production goes ahead before the dev 7:00 scheduled run is checked.** Asked for by the owner on 2026-12-09. Low risk: the live site starts in practice mode, so the first production scheduled run (2026-12-10, 7:00 Arizona) only logs and sends nothing. Both the dev and the production function log are checked that morning, before sending is turned on.
- **Added a "Run reminders now" button for admins.** Netlify can't start a scheduled job on demand, so without this button testing would mean waiting for 7:00 the next morning.

## Tests and checks
Run on 2026-12-09:

| Check | Command | Result |
|---|---|---|
| App type check | `npx tsc --noEmit -p .` | Pass, no errors |
| Function type check | `npm run typecheck:functions` | Pass, no errors |
| Reminder rules and daily job | `npm run test:reminders` | **17 of 17 pass** |
| Build | `npm run build:development` | Pass |
| Service key kept out of the browser app | searched the built app for `SERVICE_ROLE`, `service_role`, `sb_secret` | 0 matches |
| Functions package for Netlify | bundled both functions with esbuild, the bundler Netlify uses | Pass |
| Migration on a local copy of the production structure (Phases 1â€“3 applied first) | applied twice in a row | Pass both times |
| Database tests ([supabase/tests/20261209120000_notification_log.test.sql](../../supabase/tests/20261209120000_notification_log.test.sql), local test database only) | 30 checks | **30 of 30 pass** |
| Rollback, then re-apply | snapshot before and after | Pass: everything removed, then restored |
| Verification queries | the 4 at the end of the migration | As expected: 0/0 rows; 2 + 2 policies; browser roles SELECT only; claim function false/false/true |
| App in the browser (local, dev database, signed in as a member without Legal access) | bell; a direct link to an item they can't see | Bell opens with "You don't own any compliance items". The link shows "does not exist, or you do not have access". No new console errors. |

**The 17 automated tests cover:**
- each step 90/60/30/14/7/due/overdue, sent once over a whole countdown, each on its exact day;
- a second run the same day sends nothing;
- escalation to the backup owner, plus one admin summary listing every overdue item;
- practice mode sends nothing and logs once per day;
- a failed email is retried the next day;
- a new due date resets the cadence;
- an item added late gets only the latest step;
- skipped cases: no date, no owner, inactive person, no department access, admin-only items;
- Arizona "today".

**The 30 database checks cover:**
- the database itself refuses a duplicate send, even if the code tried;
- a failed send is retried;
- a new due date starts over;
- practice mode: logs once a day, never blocks the real send, and skips reminders already sent;
- test sends never block reminders;
- unknown steps and outside links are rejected;
- users see only their own notifications and can only mark them read;
- users can't write the log or reserve reminders;
- admins see only their own organization's log;
- signed-out visitors see nothing;
- the history is kept when an item is deleted.

**Dev database and dev site, 2026-12-09 (run by the owner):**

| Check | Result |
|---|---|
| Snapshot on the dev database | Run; output saved by the owner in their tracking Google Sheet (the backup record) |
| Migration on the dev database | Run |
| Verification queries on the dev database | **As expected** (confirmed by the owner) |
| Pull request #35 merged into `main`; dev site deployed | Done by the owner, 2026-12-09 |
| 1. Practice mode works | **Pass** |
| 2. Test notification delivered | **Pass**: one notification arrived |
| 3. Each interval triggers one message (sending turned on for dev) | **Pass**: reminder emails received |
| 4. Overdue escalation | **Pass**: the backup owner (test member) sees the overdue reminders in the bell; each admin got exactly one summary email listing both overdue items |
| 5. Running twice the same day sends nothing new | **Pass** |
| 6. Changing a due date resets the cadence | **Pass** |
| 7. History | **Pass**: one item's history shows Practice rows, then a 60-day reminder (due Jan 9, 2027: 31 days away, so the latest step reached was 60 days), then a 30-day reminder after its date moved to Jan 7, 2027. Email and in-app each logged once, status Sent |
| 8. The 7:00 Arizona scheduled run | **Pass** (owner, 2026-12-10): the scheduled function is in place on both sites and reported working; on the live site Netlify shows the next run at Dec 11, 7:00 AM |

**Production, 2026-12-09 (run by the owner):**

| Check | Result |
|---|---|
| Snapshot on the production database | Run; output saved in the owner's tracking Google Sheet (the backup record) |
| Migration on the production database | Run |
| Verification queries on the production database | **As expected**, matching dev |
| Live Netlify settings, practice mode on | Done |
| Release: `main` promoted to `production-redemption` ([#37](https://github.com/kylesean-krawczyk/Adminizer/pull/37)) | Merged 2026-12-09 |
| Practice run on the live site | **Pass**: worked as intended; reviewed by the owner |
| Sending turned on (`COMPLIANCE_NOTIFICATIONS_DRY_RUN=false`) and retested | **Pass**: notifications sent |

**Still to check:** the first 7:00 Arizona scheduled run, on 2026-12-10, in the dev and production function logs.

## How to check by hand
**Setup on dev**:
1. Run the snapshot, the migration and the verification queries on the **dev** database.
2. Add the dev site's settings from the table above. Set `COMPLIANCE_NOTIFICATIONS_DRY_RUN` to `true`.
3. Merge the pull request into `main`.
4. Wait for the dev site's deploy to finish.

**Test data:** on Legal & Compliance, give five items an owner (you) and a backup owner (the test member, who needs Legal access), with these expiration dates:
- today + 30 days;
- today + 7 days;
- today;
- yesterday;
- 8 days ago.

**Checks:**
1. **Practice mode works.** Click **Run reminders now**.
   - The window says practice mode is on and lists what would go out: owner reminders for all five; backup-owner reminders and an admin summary for the two overdue items.
   - No email arrives and the bell shows nothing new.
   - In an item's Notifications section, the rows say **Practice**.
2. **Test notification.** Open an item and click **Send test notification** to yourself.
   - An email marked [Test] arrives.
   - The bell shows a [Test] reminder.
   - Its link opens the item.
3. **Each interval triggers exactly one message.** Set `COMPLIANCE_NOTIFICATIONS_DRY_RUN=false` on the dev site, redeploy, and click **Run reminders now**.
   - You get one email per item, with the right subjects: "due in 30 days", "due in 7 days", "due today", "1 day overdue", "8 days overdue".
   - Each has the department, due date, days remaining, backup owner and an Open in Adminizer link.
4. **Overdue escalation.**
   - The backup owner gets the two overdue reminders, by email and in the bell.
   - Each admin gets **one** summary email listing both overdue items.
5. **Running twice the same day sends nothing new.** Click **Run reminders now** again. It reports "Nothing new to send today" and no email arrives.
6. **Changing a due date resets the cadence.** Change the "today + 30" item to today + 29 and run again.
   - Only that item's owner gets a new "due in 29 days" reminder.
   - Its history shows both the old and the new due date.
7. **History.** Each item's Notifications section lists every reminder, with status **Sent**.
8. **Next morning.** In Netlify â†’ Logs â†’ Functions â†’ `compliance-notifications`, the 7:00 Arizona run appears and reports nothing new, since everything was already sent.

**Production, after the dev checks pass:**
1. Production snapshot, migration and verification.
2. Live-site settings with `COMPLIANCE_NOTIFICATIONS_DRY_RUN=true`.
3. Promote `main` to `production-redemption`.
4. On the live site, click **Run reminders now** and read the practice list.
5. Only when you approve it: set `COMPLIANCE_NOTIFICATIONS_DRY_RUN=false` and redeploy.

## Undo steps
1. **Stop sending:** set `COMPLIANCE_NOTIFICATIONS_DRY_RUN=true` in Netlify and redeploy. Netlify applies changed settings on the next deploy. From then on, nothing is sent.
2. **Remove the code:** revert the pull request's merge commit on `main`, and on `production-redemption` if it was promoted.
3. **Remove the tables (optional):** run the rollback script. This deletes the notification history and in-app reminders.

## Not in this change (noticed while checking)
- The existing invitation email function on Netlify accepts requests from anyone, without checking who is signed in. It should get the same admin check as the new admin function. I suggest a separate small change, CHG-0003.

## Approvals
- Plan approved by owner: 2026-12-09
- Merge approved by owner: 2026-12-09 (the owner merged #35 into `main` and promoted it with #37)
- Sending on production approved by owner: 2026-12-09 (after reviewing the live practice run)
- Change closed by owner: (pending the 2026-12-10 scheduled-run check)
