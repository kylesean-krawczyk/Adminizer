/*
  # Expiration notifications (Phase 4, CHG-0002)

  1. notification_log: one row per reminder per recipient per channel. It is
     the admins' audit trail and the "already sent" check.
     - A unique index over (item, recipient, interval, channel, due date),
       limited to rows that are being sent or were sent, makes a second send
       of the same reminder impossible. The due date is part of the key, so a
       renewed item (new due date) starts a fresh set of reminders.
     - status: sending -> sent | failed (failed rows leave the unique index,
       so the next daily run retries); dry_run (practice mode: logged, not
       sent); test (admin "send test notification", never blocks reminders).
  2. user_notifications: in-app messages shown in the bell, with read status.
  3. claim_compliance_notification(): the server job calls this to reserve a
     reminder before sending it. Only the server (service_role) may call it.
  4. RLS
     - notification_log: admins read their organization's rows. No one writes
       from the browser; only the server job (service_role) does.
     - user_notifications: users read their own and may only set read_at.

  Requires Phase 3 (compliance_items). Changes no existing table or row.
  Safe to re-run. Rollback: supabase/rollbacks/20261209120000_create_notification_log.rollback.sql
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. notification_log
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.notification_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  -- SET NULL keeps the audit trail when an item or user is deleted;
  -- item_title / recipient_email keep it readable.
  item_id uuid REFERENCES public.compliance_items(id) ON DELETE SET NULL,
  item_title text NOT NULL,
  recipient_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  recipient_email text,
  interval_key text NOT NULL,
  channel text NOT NULL,
  due_date date,
  status text NOT NULL,
  error text,
  sent_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT notification_log_interval_key_format CHECK (
    interval_key ~ '^(d(90|60|30|14|7)|due|overdue_[0-9]+|test)$'
  ),
  CONSTRAINT notification_log_channel_check CHECK (channel IN ('email', 'in_app', 'admin_summary')),
  CONSTRAINT notification_log_status_check CHECK (status IN ('sending', 'sent', 'failed', 'dry_run', 'test')),
  CONSTRAINT notification_log_error_length CHECK (error IS NULL OR length(error) <= 2000)
);

COMMENT ON TABLE public.notification_log IS
  'Phase 4: every expiration reminder (sent, failed, practice-mode or test). Audit trail and exactly-once check.';

-- The exactly-once guarantee
CREATE UNIQUE INDEX IF NOT EXISTS notification_log_once_per_due_date
  ON public.notification_log (item_id, recipient_id, interval_key, channel, due_date)
  WHERE status IN ('sending', 'sent');

CREATE INDEX IF NOT EXISTS notification_log_org_sent_idx
  ON public.notification_log (organization_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS notification_log_item_idx
  ON public.notification_log (item_id, sent_at DESC);

ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_log FROM anon, authenticated;
GRANT SELECT ON TABLE public.notification_log TO authenticated;
GRANT ALL ON TABLE public.notification_log TO service_role;

DROP POLICY IF EXISTS notification_log_select_admin ON public.notification_log;
CREATE POLICY notification_log_select_admin
  ON public.notification_log FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.is_user_active(), false)
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS notification_log_super_admin_select ON public.notification_log;
CREATE POLICY notification_log_super_admin_select
  ON public.notification_log FOR SELECT TO authenticated
  USING (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 2. user_notifications (in-app)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.compliance_items(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'compliance_reminder',
  title text NOT NULL,
  body text,
  link text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,

  CONSTRAINT user_notifications_kind_check CHECK (kind IN ('compliance_reminder', 'compliance_test')),
  CONSTRAINT user_notifications_title_length CHECK (length(title) BETWEEN 1 AND 300),
  CONSTRAINT user_notifications_body_length CHECK (body IS NULL OR length(body) <= 2000),
  -- Links stay inside Adminizer
  CONSTRAINT user_notifications_link_relative CHECK (link IS NULL OR link ~ '^/[A-Za-z0-9/_?=&.-]*$')
);

COMMENT ON TABLE public.user_notifications IS
  'Phase 4: in-app notifications for the bell. Written by the server job; users only mark them read.';

CREATE INDEX IF NOT EXISTS user_notifications_recipient_idx
  ON public.user_notifications (recipient_id, created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_notifications FROM anon, authenticated;
GRANT SELECT ON TABLE public.user_notifications TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.user_notifications TO authenticated;
GRANT ALL ON TABLE public.user_notifications TO service_role;

DROP POLICY IF EXISTS user_notifications_select_own ON public.user_notifications;
CREATE POLICY user_notifications_select_own
  ON public.user_notifications FOR SELECT TO authenticated
  USING (recipient_id = auth.uid());

DROP POLICY IF EXISTS user_notifications_mark_read_own ON public.user_notifications;
CREATE POLICY user_notifications_mark_read_own
  ON public.user_notifications FOR UPDATE TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. Reserve a reminder before sending it (server job only)
-- ---------------------------------------------------------------------------

-- Returns the new log row id, or NULL when this reminder was already sent
-- (or, in practice mode, already logged today). In practice mode the row is
-- written as dry_run and does not count as sent.
CREATE OR REPLACE FUNCTION public.claim_compliance_notification(
  p_organization_id uuid,
  p_item_id uuid,
  p_item_title text,
  p_recipient_id uuid,
  p_recipient_email text,
  p_interval_key text,
  p_channel text,
  p_due_date date,
  p_dry_run boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_today date := (now() AT TIME ZONE public.compliance_timezone())::date;
BEGIN
  IF p_dry_run THEN
    IF EXISTS (
      SELECT 1 FROM public.notification_log l
      WHERE l.item_id = p_item_id
        AND l.recipient_id IS NOT DISTINCT FROM p_recipient_id
        AND l.interval_key = p_interval_key
        AND l.channel = p_channel
        AND l.due_date IS NOT DISTINCT FROM p_due_date
        AND (
          l.status IN ('sending', 'sent')
          OR (l.status = 'dry_run' AND (l.sent_at AT TIME ZONE public.compliance_timezone())::date = v_today)
        )
    ) THEN
      RETURN NULL;
    END IF;

    INSERT INTO public.notification_log
      (organization_id, item_id, item_title, recipient_id, recipient_email, interval_key, channel, due_date, status)
    VALUES
      (p_organization_id, p_item_id, p_item_title, p_recipient_id, p_recipient_email, p_interval_key, p_channel, p_due_date, 'dry_run')
    RETURNING id INTO v_id;
    RETURN v_id;
  END IF;

  INSERT INTO public.notification_log
    (organization_id, item_id, item_title, recipient_id, recipient_email, interval_key, channel, due_date, status)
  VALUES
    (p_organization_id, p_item_id, p_item_title, p_recipient_id, p_recipient_email, p_interval_key, p_channel, p_due_date, 'sending')
  ON CONFLICT (item_id, recipient_id, interval_key, channel, due_date) WHERE status IN ('sending', 'sent')
  DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_compliance_notification(uuid, uuid, text, uuid, text, text, text, date, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_compliance_notification(uuid, uuid, text, uuid, text, text, text, date, boolean) TO service_role;

COMMIT;

/*
  Verification (run each query separately after applying):

  -- 1. Both tables exist and are empty (expect 0 and 0)
  select (select count(*) from notification_log) as log_rows,
         (select count(*) from user_notifications) as in_app_rows;

  -- 2. Policies (expect notification_log: 2 SELECT; user_notifications: 1 SELECT, 1 UPDATE)
  select tablename, policyname, cmd from pg_policies
  where tablename in ('notification_log', 'user_notifications') order by tablename, cmd;

  -- 3. Browser roles cannot write (expect only: authenticated SELECT on both, and no anon rows)
  select table_name, grantee, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name in ('notification_log', 'user_notifications')
    and grantee in ('anon', 'authenticated') order by 1, 2, 3;

  -- 4. Only the server may reserve reminders (expect false, false, true)
  select has_function_privilege('anon', 'public.claim_compliance_notification(uuid, uuid, text, uuid, text, text, text, date, boolean)', 'execute') as anon,
         has_function_privilege('authenticated', 'public.claim_compliance_notification(uuid, uuid, text, uuid, text, text, text, date, boolean)', 'execute') as authenticated,
         has_function_privilege('service_role', 'public.claim_compliance_notification(uuid, uuid, text, uuid, text, text, text, date, boolean)', 'execute') as server;
*/
