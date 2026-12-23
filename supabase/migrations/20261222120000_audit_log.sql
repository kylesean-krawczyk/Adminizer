/*
  # Audit log of sensitive actions (Phase 6, CHG-0009)

  1. Table audit_log: one row per sensitive action, with who did it (and their
     email at the time), what was done, to what, extra details, and when.
  2. RLS: admins of the organization (and super admins) read their
     organization's rows. Nobody writes, changes or deletes rows from the app:
     the table grants authenticated SELECT only, and rows are written by the
     database triggers below (SECURITY DEFINER, as the table owner).
  3. write_audit_log(): the one writer. It never blocks the action it records:
     if writing the log fails, it raises a WARNING and the action goes ahead.
     Not callable by app users.
  4. Triggers (all AFTER, so they only record what really happened):
     - compliance_documents: uploaded (first version) / replaced (a new
       version) / deleted
     - documents (Document Center): uploaded / replaced / deleted. The app
       sets documents.file_replaced_at (new column) when it saves new content
       over a file; that is what "replaced" is recorded from.
     - tool_resources: added / removed
     - compliance_items: created / deleted / owners changed / admin-only
       changed / dates changed (expiration, next due, "does not expire")
     - tool_registry: added / removed / owner changed
     - user_department_access: granted / removed
     - user_profiles: role changed / deactivated / reactivated / removed
     The actor is the signed-in user (auth.uid()); actions by the server job,
     a migration or the SQL editor are recorded with no actor ("System").

  5. user_is_admin(): the "is this person an admin" rule, added to the
     repository exactly as it already is on dev and production (checked
     2026-12-23). It was created by hand and was not in any migration.

  No existing row changes. Nothing is back-filled: the log starts now.
  Safe to re-run. Snapshot: supabase/rollbacks/20261222120000_audit_log.snapshot.sql
  Rollback: supabase/rollbacks/20261222120000_audit_log.rollback.sql
*/

BEGIN;

-- Unchanged copy of the live definition, so the repository has it.
CREATE OR REPLACE FUNCTION public.user_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT role IN ('admin', 'master_admin') AND is_active = true
  FROM user_profiles
  WHERE id = auth.uid();
$$;

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS file_replaced_at timestamptz;
COMMENT ON COLUMN public.documents.file_replaced_at IS
  'When the app last saved new content over the stored file. Setting it writes a document.replaced line to audit_log.';

-- ---------------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  actor_label text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  target_label text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT audit_log_action_format CHECK (action ~ '^[a-z_]+\.[a-z_]+$')
);

COMMENT ON TABLE public.audit_log IS
  'CHG-0009: sensitive actions, written only by audit_* triggers. Admins read their organization''s rows; nobody edits or deletes them from the app.';

CREATE INDEX IF NOT EXISTS audit_log_org_created_idx ON public.audit_log (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_org_action_idx ON public.audit_log (organization_id, action, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON public.audit_log (actor_id, created_at DESC);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.audit_log TO authenticated;
GRANT ALL ON TABLE public.audit_log TO service_role;

DROP POLICY IF EXISTS audit_log_select_admin ON public.audit_log;
CREATE POLICY audit_log_select_admin
  ON public.audit_log FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.is_user_active(), false)
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS audit_log_select_super_admin ON public.audit_log;
CREATE POLICY audit_log_select_super_admin
  ON public.audit_log FOR SELECT TO authenticated
  USING (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 2. Writer and helpers
-- ---------------------------------------------------------------------------

-- A person's readable name (full name, else email); NULL if unknown.
CREATE OR REPLACE FUNCTION public.audit_person_label(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), p.email)
  FROM public.user_profiles p WHERE p.id = p_user_id;
$$;

CREATE OR REPLACE FUNCTION public.write_audit_log(
  p_organization_id uuid,
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_target_label text,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  INSERT INTO public.audit_log
    (organization_id, actor_id, actor_label, action, target_type, target_id, target_label, details)
  VALUES (
    p_organization_id,
    -- Only keep the id if it is a profile (the foreign key needs one)
    (SELECT p.id FROM public.user_profiles p WHERE p.id = v_actor),
    COALESCE(public.audit_person_label(v_actor), CASE WHEN v_actor IS NULL THEN 'System' ELSE 'Unknown user' END),
    p_action,
    p_target_type,
    p_target_id,
    left(p_target_label, 300),
    COALESCE(p_details, '{}'::jsonb)
  );
EXCEPTION WHEN others THEN
  -- Logging must never stop the real action.
  RAISE WARNING 'audit_log: could not record % on % %: %', p_action, p_target_type, p_target_id, SQLERRM;
END;
$$;

REVOKE ALL ON FUNCTION public.write_audit_log(uuid, text, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.audit_person_label(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Trigger functions
-- ---------------------------------------------------------------------------

-- Compliance documents (Phase 3 file versions)
CREATE OR REPLACE FUNCTION public.audit_compliance_documents()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.compliance_documents := COALESCE(NEW, OLD);
  v_item_title text;
  v_action text;
BEGIN
  SELECT i.title INTO v_item_title FROM public.compliance_items i WHERE i.id = v_row.item_id;

  IF TG_OP = 'INSERT' THEN
    v_action := CASE WHEN EXISTS (
      SELECT 1 FROM public.compliance_documents d WHERE d.item_id = NEW.item_id AND d.id <> NEW.id
    ) THEN 'compliance_document.replaced' ELSE 'compliance_document.uploaded' END;
  ELSE
    v_action := 'compliance_document.deleted';
  END IF;

  PERFORM public.write_audit_log(
    v_row.organization_id, v_action, 'compliance_document', v_row.id,
    COALESCE(v_item_title, 'Deleted item') || ': ' || v_row.file_name,
    jsonb_build_object('item_id', v_row.item_id, 'item_title', v_item_title,
                       'file_name', v_row.file_name, 'file_size', v_row.file_size,
                       'version_note', v_row.version_note)
  );
  RETURN NULL;
END;
$$;

-- Document Center
CREATE OR REPLACE FUNCTION public.audit_documents()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(NEW.organization_id, 'document.uploaded', 'document', NEW.id, NEW.name,
      jsonb_build_object('category', NEW.category, 'size', NEW.size));
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.file_replaced_at IS DISTINCT FROM OLD.file_replaced_at
       OR NEW.file_path IS DISTINCT FROM OLD.file_path
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.size IS DISTINCT FROM OLD.size THEN
      PERFORM public.write_audit_log(NEW.organization_id, 'document.replaced', 'document', NEW.id, NEW.name,
        jsonb_build_object('old_name', OLD.name, 'old_size', OLD.size, 'new_size', NEW.size));
    END IF;
  ELSE
    PERFORM public.write_audit_log(OLD.organization_id, 'document.deleted', 'document', OLD.id, OLD.name,
      jsonb_build_object('category', OLD.category, 'size', OLD.size));
  END IF;
  RETURN NULL;
END;
$$;

-- How-to resources (Phase 5)
CREATE OR REPLACE FUNCTION public.audit_tool_resources()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.tool_resources := COALESCE(NEW, OLD);
  v_tool_name text;
BEGIN
  SELECT t.name INTO v_tool_name FROM public.tool_registry t WHERE t.id = v_row.tool_id;
  PERFORM public.write_audit_log(
    v_row.organization_id,
    CASE WHEN TG_OP = 'INSERT' THEN 'tool_resource.added' ELSE 'tool_resource.removed' END,
    'tool_resource', v_row.id,
    COALESCE(v_tool_name, 'Deleted tool') || ': ' || v_row.title,
    jsonb_build_object('tool_id', v_row.tool_id, 'tool_name', v_tool_name, 'resource_type', v_row.resource_type,
                       'file_name', v_row.file_name, 'url', v_row.url)
  );
  RETURN NULL;
END;
$$;

-- Compliance items: created, deleted, owners, admin-only, dates
CREATE OR REPLACE FUNCTION public.audit_compliance_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(NEW.organization_id, 'compliance_item.created', 'compliance_item', NEW.id, NEW.title,
      jsonb_build_object('department_id', NEW.department_id,
                         'owner', public.audit_person_label(NEW.owner_user_id),
                         'backup_owner', public.audit_person_label(NEW.backup_owner_user_id)));
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    PERFORM public.write_audit_log(OLD.organization_id, 'compliance_item.deleted', 'compliance_item', OLD.id, OLD.title,
      jsonb_build_object('department_id', OLD.department_id));
    RETURN NULL;
  END IF;

  IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
     OR NEW.backup_owner_user_id IS DISTINCT FROM OLD.backup_owner_user_id THEN
    PERFORM public.write_audit_log(NEW.organization_id, 'compliance_item.owners_changed', 'compliance_item', NEW.id, NEW.title,
      jsonb_build_object('department_id', NEW.department_id,
                         'old_owner', public.audit_person_label(OLD.owner_user_id),
                         'new_owner', public.audit_person_label(NEW.owner_user_id),
                         'old_backup_owner', public.audit_person_label(OLD.backup_owner_user_id),
                         'new_backup_owner', public.audit_person_label(NEW.backup_owner_user_id)));
  END IF;

  IF NEW.admin_only IS DISTINCT FROM OLD.admin_only THEN
    PERFORM public.write_audit_log(NEW.organization_id, 'compliance_item.admin_only_changed', 'compliance_item', NEW.id, NEW.title,
      jsonb_build_object('department_id', NEW.department_id, 'admin_only', NEW.admin_only));
  END IF;

  IF NEW.expiration_date IS DISTINCT FROM OLD.expiration_date
     OR NEW.next_due_date IS DISTINCT FROM OLD.next_due_date
     OR NEW.does_not_expire IS DISTINCT FROM OLD.does_not_expire THEN
    PERFORM public.write_audit_log(NEW.organization_id, 'compliance_item.dates_changed', 'compliance_item', NEW.id, NEW.title,
      jsonb_build_object('department_id', NEW.department_id,
                         'old_expiration_date', OLD.expiration_date, 'new_expiration_date', NEW.expiration_date,
                         'old_next_due_date', OLD.next_due_date, 'new_next_due_date', NEW.next_due_date,
                         'old_does_not_expire', OLD.does_not_expire, 'new_does_not_expire', NEW.does_not_expire));
  END IF;

  RETURN NULL;
END;
$$;

-- Registry tools: added, removed, owner changed
CREATE OR REPLACE FUNCTION public.audit_tool_registry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(NEW.organization_id, 'tool.added', 'tool', NEW.id, NEW.name,
      jsonb_build_object('department_id', NEW.department_id, 'owner', public.audit_person_label(NEW.owner_user_id)));
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.write_audit_log(OLD.organization_id, 'tool.removed', 'tool', OLD.id, OLD.name,
      jsonb_build_object('department_id', OLD.department_id));
  ELSIF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    PERFORM public.write_audit_log(NEW.organization_id, 'tool.owner_changed', 'tool', NEW.id, NEW.name,
      jsonb_build_object('department_id', NEW.department_id,
                         'old_owner', public.audit_person_label(OLD.owner_user_id),
                         'new_owner', public.audit_person_label(NEW.owner_user_id)));
  END IF;
  RETURN NULL;
END;
$$;

-- Department access (Phase 1)
CREATE OR REPLACE FUNCTION public.audit_user_department_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.user_department_access := COALESCE(NEW, OLD);
BEGIN
  PERFORM public.write_audit_log(
    v_row.organization_id,
    CASE WHEN TG_OP = 'INSERT' THEN 'department_access.granted' ELSE 'department_access.removed' END,
    'user', v_row.user_id,
    COALESCE(public.audit_person_label(v_row.user_id), 'Removed person'),
    jsonb_build_object('department_id', v_row.department_id)
  );
  RETURN NULL;
END;
$$;

-- People: role, deactivated / reactivated
CREATE OR REPLACE FUNCTION public.audit_user_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_label text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.write_audit_log(OLD.organization_id, 'user.removed', 'user', OLD.id,
      COALESCE(NULLIF(btrim(OLD.full_name), ''), OLD.email), '{}'::jsonb);
    RETURN NULL;
  END IF;

  v_org := COALESCE(OLD.organization_id, NEW.organization_id);
  v_label := COALESCE(NULLIF(btrim(NEW.full_name), ''), NEW.email);
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM public.write_audit_log(v_org, 'user.role_changed', 'user', NEW.id, v_label,
      jsonb_build_object('old_role', OLD.role, 'new_role', NEW.role));
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    PERFORM public.write_audit_log(v_org,
      CASE WHEN COALESCE(NEW.is_active, false) THEN 'user.reactivated' ELSE 'user.deactivated' END,
      'user', NEW.id, v_label, '{}'::jsonb);
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['audit_compliance_documents', 'audit_documents', 'audit_tool_resources',
                           'audit_compliance_items', 'audit_tool_registry',
                           'audit_user_department_access', 'audit_user_profiles']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I() FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Triggers
-- ---------------------------------------------------------------------------

DROP TRIGGER IF EXISTS audit_compliance_documents ON public.compliance_documents;
CREATE TRIGGER audit_compliance_documents
  AFTER INSERT OR DELETE ON public.compliance_documents
  FOR EACH ROW EXECUTE FUNCTION public.audit_compliance_documents();

DROP TRIGGER IF EXISTS audit_documents ON public.documents;
CREATE TRIGGER audit_documents
  AFTER INSERT OR UPDATE OR DELETE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.audit_documents();

DROP TRIGGER IF EXISTS audit_tool_resources ON public.tool_resources;
CREATE TRIGGER audit_tool_resources
  AFTER INSERT OR DELETE ON public.tool_resources
  FOR EACH ROW EXECUTE FUNCTION public.audit_tool_resources();

DROP TRIGGER IF EXISTS audit_compliance_items ON public.compliance_items;
CREATE TRIGGER audit_compliance_items
  AFTER INSERT OR UPDATE OR DELETE ON public.compliance_items
  FOR EACH ROW EXECUTE FUNCTION public.audit_compliance_items();

DROP TRIGGER IF EXISTS audit_tool_registry ON public.tool_registry;
CREATE TRIGGER audit_tool_registry
  AFTER INSERT OR UPDATE OR DELETE ON public.tool_registry
  FOR EACH ROW EXECUTE FUNCTION public.audit_tool_registry();

DROP TRIGGER IF EXISTS audit_user_department_access ON public.user_department_access;
CREATE TRIGGER audit_user_department_access
  AFTER INSERT OR DELETE ON public.user_department_access
  FOR EACH ROW EXECUTE FUNCTION public.audit_user_department_access();

DROP TRIGGER IF EXISTS audit_user_profiles ON public.user_profiles;
CREATE TRIGGER audit_user_profiles
  AFTER UPDATE OF role, is_active OR DELETE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.audit_user_profiles();

COMMIT;

/*
  Verification (run each query on its own; the editor shows only the last result):

  -- 1. Table exists and is empty (expect 1 row: true, 0)
  select to_regclass('public.audit_log') is not null as table_exists,
         (select count(*) from public.audit_log) as rows;

  -- 2. Policies (expect 2 rows, both SELECT)
  select policyname, cmd from pg_policies where tablename = 'audit_log' order by policyname;

  -- 3. App users can only read (expect 1 row: authenticated SELECT; no anon rows)
  select grantee, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'audit_log' and grantee in ('anon', 'authenticated');

  -- 4. Triggers (expect 7 rows)
  select event_object_table, trigger_name from information_schema.triggers
  where trigger_schema = 'public' and trigger_name like 'audit_%'
  group by event_object_table, trigger_name order by event_object_table;

  -- 5. App users can't call the writer (expect 1 row: false)
  select has_function_privilege('authenticated',
    'public.write_audit_log(uuid, text, text, uuid, text, jsonb)', 'execute') as app_can_write;
*/
