# CHG-0005: People who were removed can be invited back

| | |
|---|---|
| Status | Live; waiting for the owner's final approval to close |
| Risk | Medium: changes how invitations are accepted, and can unlock a sign-in account |
| Branch | chg-0005-reinvite-removed-people |
| Pull request(s) | https://github.com/kylesean-krawczyk/Adminizer/pull/45 |
| Opened | 2026-12-17 |

## Plain English
Since CHG-0004, when someone is deleted or deactivated, their sign-in account is kept but **locked**. If an admin later invites that person back, the invitation can't be accepted: the invitation page tries to create a **new** account for their email, and Supabase refuses because one already exists.

After this change:
1. **Accepting an invitation works for people who were removed.** The person opens the invitation link and chooses a new password, as usual. A server step:
   - checks the invitation is valid;
   - checks their existing account was locked by Adminizer;
   - sets the new password, unlocks the account and adds them back to the organization with the invited role.

   Their name comes back from the deletion archive, instead of showing "Deleted User".
2. **Accounts that aren't locked are never touched.** If the email belongs to someone who is already active, the page says "You already have an account. Sign in instead." The password is not changed. An invitation link can't be used to take over an active person's account.
3. **New people work as before.** The page creates their account exactly as it does today.
4. **The invitation page shows its errors.** Today, if accepting fails while someone else is signed in on the same browser, the page hides the error and opens that person's dashboard. That's what happened in your test. Now:
   - errors are always shown;
   - if someone else is signed in, the page says "You're signed in as …" and offers to sign them out first.

## Why
Found by the owner while testing CHG-0004 on the live site (2026-12-10): a deleted test user was re-invited and couldn't accept. No data was changed by that attempt.

## Risk
- **Unlocking the wrong account:** the server only unlocks accounts that are all three of:
  - on Adminizer's own lock list (from CHG-0004);
  - the exact email the invitation was sent to;
  - holding a valid, unused, unexpired invitation.

  Anyone who receives the invitation email could already accept a normal invitation, so this is the same trust as today.
- **New-person invitations must keep working:** that path doesn't change, and it's tested on dev.
- **No database changes.** It uses the existing invitation-acceptance step and the CHG-0004 lock rule, which unlocks someone when their profile becomes active again. Undo is reverting the code.

## What was touched
- Screens / features: the invitation page (`/invite/...`). No change to Member Management.
- Code files:
  - `netlify/functions/accept-invitation.ts` (new): the server step for returning people. It uses the server key (`SUPABASE_SERVICE_ROLE_KEY`, already set on both sites).
  - `netlify/lib/invitations/acceptInvitation.ts` (new): the checks, kept separate so they can be tested; plus a test file.
  - `src/hooks/useRealUserManagement.ts`: accepting asks the server step first, then uses today's path for new people.
  - `src/components/UserManagement/InviteAcceptPage.tsx`: always show errors, and the "signed in as someone else" notice.
  - `package.json`, `tsconfig.netlify.json`: include the new tests and function in the checks.
- Database: none.
- Settings: none.

## Plan
1. Write the server step:
   1. Look up the invitation by its token: it must exist, be unused and be unexpired.
   2. Look for an existing account with that email, among current profiles and the deletion archive, and confirm the account's email with Supabase.
   3. Then, depending on what it finds:
      - **No account:** answer "new person", and the page continues as today.
      - **An account that is not on Adminizer's lock list:** answer "You already have an account. Sign in instead." Nothing is changed.
      - **A locked account:** set the chosen password, accept the invitation for that account (which makes the profile active and, through CHG-0004, unlocks the sign-in), restore their name from the deletion archive, and mark the archive entry as restored.
2. Update the invitation page and the accept code: try the server step, then sign the person in. Always show errors, and offer to sign out whoever else is signed in.
3. Automated tests:
   - new person;
   - removed person (unlocked, joined, name restored);
   - active person (refused, nothing changed);
   - invalid, used or expired invitation;
   - a password that's too short;
   - email mismatch.
4. Checks: type checks, build, all automated tests.
5. Dev hand checks:
   - delete a test member, re-invite them, accept with a new password: they're back, with their name;
   - re-invite an active member: "sign in instead";
   - invite a brand-new address: works as before;
   - open an invitation while signed in as yourself: the "signed in as …" notice.
6. Release to production with a promotion pull request.

## Decisions I made (say if you want any changed)
- **The returning person chooses a new password** on the invitation page. Their old password isn't kept.
- **They come back with the invited role** (user or admin), not their old role.
- **Department access is left as it is.** I'll check on dev whether deleting someone clears their department access. Either way, the admin should review it in Member Management after the person returns, as for any new member.

## Database changes
None.

## Deviations
None.

## Tests and checks
Run on 2026-12-17:

| Check | Command | Result |
|---|---|---|
| App type check | `npx tsc --noEmit -p .` | Pass, no errors |
| Function type check (now includes `accept-invitation`) | `npm run typecheck:functions` | Pass |
| Invitation checks (CHG-0003's 12, plus 8 new) | `npm run test:invitations` | **20 of 20 pass** |
| Reminder checks | `npm run test:reminders` | 17 of 17 pass |
| Build | `npm run build:development` | Pass; no service key in the browser app (0 matches) |
| Function package for Netlify | bundled with esbuild | Pass |
| Invitation page in the browser (local, made-up link) | | Shows "Invalid Invitation"; no new errors |

**The 8 new automated tests cover:**
- a removed person is brought back: their password is set, they're unlocked and back in the organization, their email and name are restored, and the archive is marked restored;
- an email with underscores or capitals matches exactly;
- a brand-new person gets "new", and nothing changes;
- an active account is never touched ("Sign in instead", password unchanged);
- an archive entry whose sign-in email has since changed is ignored;
- an unknown, used or expired invitation is refused without changes;
- a malformed link or a bad password is refused;
- if the unlock rule didn't run, the account is unlocked directly.

**Dev site, 2026-12-17 (run by the owner):** #44 and #45 merged into `main`.

| Check | Result |
|---|---|
| 1. Returning person: deleted, re-invited, accepted with a new password | **Pass** |
| 2. Active person: "Sign in instead" | **Pass** |
| 3. New person | **Pass** |
| 4. Opened while signed in as someone else: "You're signed in as …" notice | **Pass** |
| Department access of the returning person | Their old department access was **not** brought back. The departments selected for the new invitation are what they get. This matches the decision above: the admin chooses departments again, as for any new member. |

**Production, 2026-12-17 (run by the owner):** released with [#47](https://github.com/kylesean-krawczyk/Adminizer/pull/47). All checks passed on the live site, including re-inviting the deleted test user and the "You're signed in as …" notice shown for a fresh invitation opened in the admin's browser.

## How to check by hand
On the **dev** site, after merging:
1. **Returning person:**
   1. Delete a test member in Member Management.
   2. Invite their email again.
   3. Open the link in a private window and choose a new password.

   Expect: they're signed in, they show in Member Management under their old name, and their role matches the invitation. Check their department access.
2. **Active person:** invite the email of someone who is already active, then open the link. Expect: "You already have an Adminizer account. Sign in instead". Their password still works.
3. **New person:** invite a brand-new address and accept it. Expect: it works as before.
4. **Signed in as someone else:** open an invitation link in a browser where you're signed in as your admin. Expect: "You're signed in as …" with a Sign out button, and no jump to your dashboard.

## Undo steps
1. Revert the pull request's merge commit on `main`, and on `production-redemption` if promoted. Anyone already brought back stays back; that's expected.

## Approvals
- Plan approved by owner: 2026-12-17 ("implement chg-0005"), including the three decisions above
- Merge approved by owner: 2026-12-17 (the owner merged #45 into `main` for dev testing)
- Released to production: 2026-12-17 ([#47](https://github.com/kylesean-krawczyk/Adminizer/pull/47))
- Change closed by owner: (pending)
