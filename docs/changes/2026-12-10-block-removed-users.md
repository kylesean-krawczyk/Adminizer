# CHG-0004: Removed and deactivated people can't sign in or create organizations

| | |
|---|---|
| Status | Done |
| Risk | High: changes who can sign in, and changes sign-in accounts in the database |
| Branch | chg-0004-block-removed-users |
| Pull request(s) | https://github.com/kylesean-krawczyk/Adminizer/pull/41 |
| Opened | 2026-12-10 |

## Plain English
Each person in Adminizer has two records:
- a **sign-in account**, kept by Supabase's sign-in service (email and password);
- an **Adminizer profile**, which says which organization they belong to, their role, and whether they're active.

When an admin **deletes** someone in Member Management, Adminizer archives and clears their profile: no organization, marked inactive. But the sign-in account is left alone, so the person can still sign in. With no organization, Adminizer then shows them "Create an organization", and that works.

When an admin **deactivates** someone, their profile is marked inactive, but they can still sign in, and older parts of Adminizer still let them read their organization's information.

After this change:
1. **Deleted and deactivated people can't sign in at all.** When a profile is marked inactive, Adminizer also locks their sign-in account (Supabase calls this a "ban"). Reactivating someone unlocks it. This also applies to people who were already deleted or deactivated before this change.
2. **If an inactive person is somehow still signed in**, Adminizer shows "Your access has been removed. Contact your administrator." and a Sign out button, and nothing else.
3. **Only super admins can create organizations.** A "super admin" is the top-level role above an organization's master admin. Anyone else without an organization sees "You're not part of an organization yet. Ask your administrator for an invitation."
4. **The database enforces it, not just the screen.** The database step that creates organizations will:
   - refuse anyone who isn't a signed-in, active super admin;
   - only act on the caller's own account;
   - no longer accept a request to make someone a super admin.
5. **The "Sign up" link is removed from the sign-in page.** New people join through an invitation link, which still lets them create their account.

## Why
Reported by the owner on 2026-12-10. A test user deleted the day before could still sign in to the live site and was offered "Create an organization".

While checking, I confirmed on a local test copy of the database (never on production) that:
- a deleted user can create an organization and become its master admin;
- any signed-in user can do the same **on behalf of someone else's account**, as long as that account has no organization;
- an attempt to become a **super admin** this way fails, because another database rule only allows the roles master_admin, admin and user. So nobody can reach Redemption's information this way. The risk is stray organizations and removed people regaining a foothold.

## Risk
- **Locking out the wrong person.** The lock applies to every profile marked inactive. Before running the migration, the snapshot lists exactly whose sign-in will be locked, so you can check it.
- **New organizations:** after this change, only a super admin can create one. If no one is a super admin, no new organization can be created until someone is made one. That's fine for Redemption today; the snapshot shows who the super admins are.
- **Someone already signed in** when they're deactivated keeps access for up to 1 hour, until their current sign-in expires. Supabase can't cut that short, but the Adminizer screens will block them right away.
- **Invitations must keep working.** The invitation page creates accounts directly, so removing the Sign up link doesn't affect it. Tested on dev before production.

## What was touched
- Screens / features:
  - sign-in page (the Sign up link is removed);
  - a new "access removed" screen;
  - the organization setup screen (super admins only);
  - Member Management delete, deactivate and reactivate (no visible change).
- Code files:
  - `src/components/Auth/LoginForm.tsx`: sign-in only, with "Ask your administrator for an invitation". A locked account gets the message "Your access to Adminizer has been removed".
  - `src/components/Auth/AccountAccessGate.tsx` (new): after sign-in, checks the person's profile. If they're inactive, it shows the "access removed" screen; if they have no organization and aren't a super admin, it shows the "ask for an invitation" screen. Both screens have only a Sign out button.
  - `src/components/Auth/AuthGuard.tsx`: uses the new check; the sign-up mode is removed.
  - `OrganizationSetup.tsx` is unchanged: only super admins can now reach it.
- Database: `supabase/migrations/20261210120000_block_removed_users.sql`, with `supabase/rollbacks/20261210120000_block_removed_users.snapshot.sql`, `...rollback.sql`, and database tests in `supabase/tests/20261210120000_block_removed_users.seed.sql` and `.test.sql` (local test database only):
  - replaces `create_organization_with_admin` with the stricter version;
  - adds a rule that locks or unlocks the sign-in account whenever a profile's active status changes;
  - locks the sign-in accounts of people who are already inactive.
- Settings: none.

## Plan
1. **Check production now (read-only).** You run one query that lists any organizations and admins created by people outside Redemption, so we know whether anything needs cleaning up. Nothing is changed.
2. **Write the migration**, with its snapshot script (it lists who will be locked and who the super admins are) and rollback script.
3. **Write database tests** on the local test copy:
   - a deleted user can't create an organization;
   - a user can't act on someone else's account;
   - only an active super admin can create one;
   - deactivating locks the sign-in, and reactivating unlocks it;
   - deleting locks it;
   - existing inactive people are locked.
4. **App changes:** the "access removed" screen, the "no organization" screen, the setup screen for super admins only, and the Sign up link removed.
5. **Checks:** type checks, build, all automated tests.
6. **Dev:** you run the snapshot, the migration and the verification queries on the dev database. Then hand checks: a deleted test user can't sign in; deactivate and then reactivate someone; an invitation still works end to end.
7. **Production:** snapshot (you check the list of who gets locked), migration, verification, then promote to `production-redemption`.

## Decisions I made (say if you want any changed)
- **Only super admins create organizations.** Adminizer serves only Redemption today, so nobody else should be able to start an organization on the live site.
- **The Sign up link is removed.** Joining is by invitation only.
- **Deactivated people are locked out too**, not only deleted ones. Today, deactivation doesn't stop someone from signing in.

## Database changes
- **What data changes:** the sign-in accounts of people whose profile is inactive get a "locked" date. Nothing else in the existing data changes. The organization-creation step is replaced by a stricter version. A new rule keeps locks in step with the active/inactive switch from now on.
- **Backup:** the snapshot output (the list of people to be locked, the super admins, and the current lock dates) is saved before each run, dev first, then production.
- **Migration file(s):** `supabase/migrations/20261210120000_block_removed_users.sql`. It adds a small `account_locks` list that remembers which sign-ins this change locked, and each account's previous lock date.
- **Undo steps:** the rollback script restores the previous organization-creation step, removes the new rule, and clears only the locks this migration added. Locks that existed before it are left as they were.

## Production check (plan step 1), 2026-12-10
The owner ran the read-only organizations query on production. Result: one organization, Redemption Flagstaff, created 2025-11-08 by the owner's account, 2 members. The deleted test user stopped at the "Create an organization" screen without creating one. **Nothing to clean up.**

## Deviations
- **2026-12-10: the snapshot also saves the current "create organization" step.** The project's files contain two different versions of it. A May 2026 file has a version that would attach whoever runs it to the existing Redemption Flagstaff organization as master admin. The production copy from 2025-11-25 has the other, safer version, which the undo script restores. The snapshot's second query records exactly what each database has before the change, so undo can never bring back the wrong one. **If the dev or production snapshot shows the May version, stop and tell me before running the migration.**
- **2026-12-10: super admins can create organizations again.** The old step tried to give super admins the role "super_admin", which the database doesn't allow, so it always failed. The new step makes them the new organization's master admin and leaves their super admin status unchanged.
- **2026-12-10: a signed-in visitor with no profile at all** (which shouldn't happen, because one is created automatically at sign-up) is let into the app as before. The database still refuses them anything, because they have no organization.
- **Owner approved these three deviations on 2026-12-10.**

## Tests and checks
Run on 2026-12-10:

| Check | Command | Result |
|---|---|---|
| App type check | `npx tsc --noEmit -p .` | Pass, no errors |
| Function type check | `npm run typecheck:functions` | Pass |
| Invitation and reminder checks | `npm run test:invitations`, `npm run test:reminders` | 12 of 12 and 17 of 17 pass |
| Build | `npm run build:development` | Pass; no service key in the browser app (0 matches) |
| Migration on a fresh local copy of the production structure (Phases 1–4 applied first) | applied twice in a row | Pass both times; the second run changes nothing |
| Database tests (seed, then migration, then tests) | 34 checks | **34 of 34 pass** |
| Verification queries | the 4 at the end of the migration | 0; 0; `sync_account_lock`; false/true |
| Rollback, then re-apply | | Pass: each account gets back the lock state it had before; an earlier lock (2030) is kept; re-applying locks again |
| Sign-in page in the browser (local, dev database) | | Shows sign-in only, with "Ask your administrator for an invitation". No Sign up link |

**The 34 database checks cover:**
- people inactive before the change are locked, their sessions are ended, and any earlier lock date is remembered;
- active people are not locked and keep their sessions;
- an admin deactivating someone locks them; reactivating unlocks them, or restores their earlier lock date;
- deleting someone locks them, and they can't reactivate themselves;
- organization setup refuses: a deleted person, a person with no organization, acting on someone else's account, asking to become a super admin, an organization admin, and a super admin acting for someone else;
- a super admin can create an organization for themselves, and becomes its master admin;
- signed-out visitors can't call organization setup;
- the lock list and the lock/unlock steps can't be used from the browser.

**Dev database and dev site, 2026-12-10 (run by the owner):**

| Check | Result |
|---|---|
| Snapshot on the dev database (both queries) | Run, before the migration |
| Migration on the dev database | Run; Supabase accepted the sign-in lock |
| Verification queries | As expected |
| #40 and #41 merged into `main`; dev site deployed | Done 2026-12-10 |
| Hand checks: deleted person refused, deactivate and reactivate, invitation end to end, no Sign up link | **Pass**: "working as intended" (owner) |

**Production, 2026-12-10 (run by the owner):**

| Check | Result |
|---|---|
| Snapshot on the production database (both queries) | Run before the migration; outputs saved; "will be locked" list checked by the owner |
| Migration on the production database | Run |
| Verification queries | As expected |
| Release: `main` promoted to `production-redemption` ([#43](https://github.com/kylesean-krawczyk/Adminizer/pull/43), with CHG-0003) | Merged 2026-12-10 |
| Deleted test user signs in on the live site | **Refused**: "Your access to Adminizer has been removed" |
| Owner's own admin sign-in | **Works** as before |
| Sign-in page | No Sign up link; shows "Ask your administrator for an invitation" |

**Found while testing (not a fault of this change):** re-inviting a person who was deleted doesn't work. Their old sign-in account still exists and is locked, so the invitation page can't create a new one. The invitation page also hides its error when someone else is already signed in on the same browser, and goes to that person's dashboard instead. Nothing was changed by the failed attempt: the invitation stayed pending and the account stayed locked. To be fixed in CHG-0005.

## How to check by hand
**Dev database** (Supabase project `qjmlvvniouypfdlidpgr`):
1. Run the [snapshot](../../supabase/rollbacks/20261210120000_block_removed_users.snapshot.sql). Its two queries must be run separately; save both outputs.
   - Check the "will be locked" list: everyone on it should be someone deleted or deactivated on purpose.
   - Check query 2: if it mentions "redemption flagstaff" inside the function, stop and tell me.
2. Run the [migration](../../supabase/migrations/20261210120000_block_removed_users.sql). Expect "Success".
3. Run the 4 verification queries one at a time. Expect `0`, `0`, `sync_account_lock`, then `false` / `true`.

**Dev site, after merging:**
1. **Deleted person:** sign in as the test user you deleted. Expect the message "Your access to Adminizer has been removed".
2. **Deactivate:** as an admin, deactivate an active test member. Signing in as them shows the same message.
3. **Reactivate:** reactivate them. They can sign in and use Adminizer as before.
4. **Invitation still works:** invite a new test address, open the email link, and create the account. They land in the organization as usual.
5. **Sign-in page:** there's no Sign up link.

**Production:** snapshot (check the list), migration, verification, then promote `main` to `production-redemption` with CHG-0003.

## Undo steps
1. Run the rollback script on the database. It unlocks the people this change locked, and restores the old organization-creation step.
2. Revert the pull request's merge commit on `main`, and on `production-redemption` if promoted.

## Approvals
- Plan approved by owner: 2026-12-10 ("Let's release chg 0003 with the fix and chg 0004"), including the three decisions above
- Merge approved by owner: 2026-12-10 (the owner merged #41 into `main` after the dev migration)
- Release to production approved by owner: 2026-12-10 ("Let's release chg 0003 with the fix and chg 0004")
- Change closed by owner: 2026-12-17 ("Yes, both")
