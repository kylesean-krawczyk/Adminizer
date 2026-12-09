/*
  ROLLBACK for 20261209120000_create_notification_log.sql

  Not a migration: run manually in the Supabase SQL editor.

  WARNING: deletes the notification history (audit trail) and every in-app
  notification. Compliance items and their files are not touched.

  First turn practice mode on (COMPLIANCE_NOTIFICATIONS_DRY_RUN=true) and
  redeploy, or revert the Phase 4 app deploy, so the job stops calling these.
*/

BEGIN;

DROP FUNCTION IF EXISTS public.claim_compliance_notification(uuid, uuid, text, uuid, text, text, text, date, boolean);
DROP TABLE IF EXISTS public.user_notifications;
DROP TABLE IF EXISTS public.notification_log;

COMMIT;
