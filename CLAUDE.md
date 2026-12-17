# Adminizer

## Change tracking (required)
- Never edit code, run a migration, or deploy without a Change Record in docs/changes/ that the owner approved in this session.
- The owner is not an engineer. Write every record in plain English and explain technical terms the first time.
- Work on a branch named chg-NNNN-short-name. Never commit directly to main.
- If the plan changes mid-work, add it under Deviations and ask before continuing.
- Before any database migration: state what data changes, confirm a backup exists, and write the undo steps in the record.
- Never write secrets (keys, passwords, tokens) into records, commits or logs.
- A change is not done until tests are recorded and the owner has approved.

## How this project works
- Branches: `main` is development (Netlify dev site, dev database). `production-redemption` is the live Redemption Flagstaff site. Never commit to or deploy `production-redemption` directly; promote `main` to it with a pull request. `master` is stale: always target `main`.
- Databases: production Supabase `abgtunvbbtlhsjphsvqq`; dev `qjmlvvniouypfdlidpgr`. Local `npm run dev:development` (port 5173) uses dev.
- Migrations never run on merge. The owner runs each one by hand in the Supabase SQL editor: first its snapshot script in `supabase/rollbacks/` (that output is the backup record), then the migration, then the verification block at its end. Dev first, then production, before promoting to `production-redemption`. Every migration has a rollback script in `supabase/rollbacks/`.
- Checks: run `npx tsc --noEmit -p .` (app type check), `npm run typecheck:functions` (Netlify functions), `npm run test:reminders` (Phase 4 reminder rules and daily job), `npm run test:invitations` (invitation email checks), `npm run lint` (code checker; must show 0 errors, warnings are known old issues) and `npm run build:development`. The build refuses to run if an AI key or anything named SECRET/SERVICE_ROLE is set with a `VITE_` name. The GitHub "build-and-deploy" check always fails (GitHub Pages is off) and is not the live deploy; Netlify is.
