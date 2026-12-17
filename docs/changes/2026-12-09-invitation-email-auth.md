# CHG-0003: Only signed-in admins can send invitation emails

| | |
|---|---|
| Status | Done |
| Risk | Low: one email feature changes how it checks who is asking; no database changes |
| Branch | chg-0003-invitation-email-auth |
| Pull request(s) | https://github.com/kylesean-krawczyk/Adminizer/pull/39 |
| Opened | 2026-12-09 |

## Plain English
When an admin invites someone in Member Management, Adminizer asks a small program on Netlify (a "server function", which runs on Netlify's computers, not in the browser) to email the invitation through Resend, our email service.

Today that server function emails whatever it is given, to whoever it is told, without checking who is asking. Anyone who finds its web address could use it to send emails that look like they come from Redemption Flagstaff.

After this change:
- The function only works for a **signed-in admin**. It checks the person's sign-in with Supabase, the same way the new "Run reminders now" button does.
- It no longer trusts the details the browser sends. It looks up the invitation in the database and emails **only the address that invitation was created for**, with the organization name and role taken from the database.
- It refuses invitations that were already accepted or have expired.
- For admins, inviting someone works exactly as before. If the email can't be sent, the screen still offers the manual invitation link, as it does today.

## Why
Found while building CHG-0002 (expiration reminders). An open email sender can be abused to send spam or phishing under our name, which can also hurt delivery of our real emails, such as the new reminders.

## Risk
- **If the check is wrong, admins can't send invitation emails.** They would still get the manual link to copy and send themselves. Low impact, and we test it on dev first.
- **Super admins** (who can invite people into other organizations) must still be allowed. They are included in the check.
- No data is changed. Undo is reverting the code.

## What was touched
- Screens / features: Member Management → Invite user (no visible change for admins).
- Code files:
  - `netlify/functions/send-invitation-email.ts`: add the sign-in and admin check; look up the invitation by its token with the server key; email only the invited address.
  - `netlify/lib/invitations/sendInvitation.ts` (new): the checks and the sending, kept separate so they can be tested.
  - `netlify/lib/invitations/email.ts` (new): the invitation email's design, moved unchanged from the function, except that the expiry date is shown in Arizona time.
  - `netlify/lib/invitations/sendInvitation.test.ts` (new): 12 automated tests.
  - `src/hooks/useRealUserManagement.ts`: send the admin's sign-in token with the request, and send only the invitation's token. The organization-name lookup used only for the email is removed; the "organization exists" check stays.
  - `package.json`, `tsconfig.netlify.json`, `CLAUDE.md`: the new `npm run test:invitations` check, and the function included in the function type check.
  - `supabase/functions/send-invitation-email/`: an older copy of the same email sender written for Supabase, which the app tries first. It has the same problem. The app will stop calling it, and I'll remove the folder from the code (it stays in the project's history). See "Decisions" below.
- Database: none.
- Settings: none new. The function uses `SUPABASE_SERVICE_ROLE_KEY`, already set on both Netlify sites for CHG-0002.

## Plan
1. Update the Netlify invitation function:
   1. Require the caller's sign-in token; verify it with Supabase.
   2. Look up the caller: they must be an active admin (`master_admin` or `admin`) of the invitation's organization, or a super admin.
   3. Look up the invitation by its token: it must exist, not be accepted, and not be expired.
   4. Build the email from the database: invited address, organization name, role, expiry date; the inviter's name from the caller's profile.
   5. Send through Resend as today, with the same email design.
2. Update the app's invite code to call only the Netlify function, with the admin's sign-in token, and stop calling the older Supabase copy.
3. Remove the older Supabase copy from the code.
4. Checks: both type checks, the build, and automated tests of the function covering: no sign-in, a non-admin, an admin of another organization, an unknown, accepted or expired invitation, and a valid admin request (email goes to the invited address only, even if the browser asks for a different one).
5. Hand checks on dev, then release to production with a promotion pull request.

## Decisions I made (say if you want any changed)
- **The older Supabase copy:** I'll ask you to check whether it is switched on in Supabase (Supabase → Edge Functions, on both the dev and production projects). If it is listed there, you delete it there, because the code change alone doesn't switch it off. I'll give you the exact steps.
- **No limit on how many invitations an admin can send.** Only admins can use it now, so I'm not adding one.

## Database changes
None.

## Deviations
- **2026-12-09, open: sender name.** Emails from the dev site show the sender as "Redemption Flagstaff", because no sender setting exists on the dev site and the code falls back to Redemption's name. Reminder emails (CHG-0002) use the same fallback. Waiting for the owner's choice of fix before continuing.
  - **Resolved 2026-12-10 (owner's choice: settings only, no code change).** The owner added `INVITATION_FROM_EMAIL` and `NOTIFICATION_FROM_EMAIL` on the **dev** Netlify site with a dev sender name. The live site has neither setting, so it keeps sending as "Redemption Flagstaff", which is correct there. Using each organization's own name as the sender is left for later, when Adminizer serves organizations other than Redemption.

## Tests and checks
Run on 2026-12-09:

| Check | Command | Result |
|---|---|---|
| App type check | `npx tsc --noEmit -p .` | Pass, no errors |
| Function type check (now includes the invitation function) | `npm run typecheck:functions` | Pass, no errors |
| Invitation email checks | `npm run test:invitations` | **12 of 12 pass** |
| Reminder checks (CHG-0002, unchanged) | `npm run test:reminders` | 17 of 17 pass |
| Build | `npm run build:development` | Pass |
| Service key kept out of the browser app | searched the built app for `SERVICE_ROLE`, `service_role`, `sb_secret` | 0 matches |
| Function package for Netlify | bundled with esbuild | Pass |

**The 12 automated tests cover:** no sign-in; an invalid or expired sign-in; a non-admin member; an inactive admin; an admin of another organization (refused without revealing the invitation exists); an unknown or malformed invitation; an accepted invitation; an expired invitation; an admin of the organization (email goes only to the invited address, with the right link and inviter name); a super admin; names from the database are made safe in the email; a Resend failure is reported without passing on Resend's details.

**Owner checked 2026-12-09:** no `send-invitation-email` edge function is listed in Supabase, so nothing needs deleting there.

**Dev site, 2026-12-09 (owner):** #39 merged into `main`. An admin invitation from the dev site arrived ("You're invited to join Kardia Co"). **Pass.** Issue found: the sender showed as "Redemption Flagstaff" on the dev site (see Deviations).

## How to check by hand
On the dev site, after merging:
Before merging: in Supabase → **Edge Functions**, on both the dev and production projects, check whether `send-invitation-email` is listed. If it is, open it and delete it (it is the older, open copy; the app no longer calls it).

1. As an admin, invite a test address. The invitation email arrives and its link opens the sign-up page.
2. As a non-admin member, the invite button isn't offered (unchanged), and a direct request to the function is refused. I can do this check for you from the browser pane, which is signed in as the test member.
3. The invitation shows in Member Management as before.

## Undo steps
1. Revert the pull request's merge commit on `main` (and on `production-redemption` if promoted).
2. Nothing to undo in the database or settings.

## Not in this change (noticed while checking)
- **Checked 2026-12-09, nothing to do:** the production database's invitation rules are only "Admins can create invitations for their organization", "Admins can view invitations for their organization", `invitations_delete_org_admin` and `invitations_super_admin_all`. The open "Anyone can view invitations by token" rule is not there (it was removed by the earlier lockdown, PR #21/#26). No CHG-0004 needed.

## Approvals
- Plan approved by owner: 2026-12-09
- Merge approved by owner: 2026-12-09 (the owner merged #39 into `main` for dev testing)
- Released to production: 2026-12-10, with CHG-0004 ([#43](https://github.com/kylesean-krawczyk/Adminizer/pull/43))
- Change closed by owner: 2026-12-17 ("Yes, both")
