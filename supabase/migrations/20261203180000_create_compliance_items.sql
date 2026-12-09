/*
  # Compliance items and documents (Phase 3)

  Documents and standards that can expire, for ANY department (department_id
  uses the Phase 1 ids; Legal & Compliance = 'legal' is the first user).

  1. Enums compliance_item_type and compliance_recurrence.
  2. compliance_items
     - owner_user_id / backup_owner_user_id are required for items created by
       users; seeded items may start without them (UI shows "Needs owner").
       Owners must be able to access the item's department.
     - does_not_expire marks items with no expiry (e.g. Bylaws). Items without
       it and without dates show "Needs date" in the UI.
     - admin_only hides an item (and its files) from non-admins.
  3. compliance_items_with_status (security_invoker view): status is always
     derived from the dates, never stored.
       due date  = earlier of expiration_date and next_due_date
       overdue   = due date before today
       due_soon  = due within compliance_due_soon_days() (90) days
       current   = due later than that
       no_expiration = no due date
     "Today" is in compliance_timezone() (America/Phoenix).
  4. compliance_documents: one row per uploaded file version; prior versions
     are kept, never overwritten.
  5. Private storage bucket `compliance-documents`. Paths are
     <organization_id>/<item_id>/<file>. No public URLs; files are read through
     short-lived signed URLs, which Supabase only issues to users the storage
     policies allow.
  6. RLS
     - Items: members with access to the item's department; admin_only items
       for admins only. Admins create / edit / delete. An item's owner and
       backup owner may edit it (not its department, owners, admin_only flag)
       and upload new versions.
     - Documents and files follow their item. Only admins delete them.
  7. Seed 12 Legal & Compliance starter items per organization, without files
     or owners.

  Requires Phase 1 (has_department_access) and Phase 2 (tool_registry).
  Safe to re-run. Rollback: supabase/rollbacks/20261203180000_create_compliance_items.rollback.sql
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Enums and settings
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'compliance_item_type' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.compliance_item_type AS ENUM ('document', 'standard', 'filing', 'license', 'certification');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'compliance_recurrence' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.compliance_recurrence AS ENUM ('none', 'annual', 'quarterly', 'monthly');
  END IF;
END $$;

-- Days before the due date that an item counts as "due soon". Change here.
CREATE OR REPLACE FUNCTION public.compliance_due_soon_days()
RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 90 $$;

-- Time zone that decides what "today" is for due dates. Change here.
CREATE OR REPLACE FUNCTION public.compliance_timezone()
RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'America/Phoenix'::text $$;

-- ---------------------------------------------------------------------------
-- 2. Items
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.compliance_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  item_type public.compliance_item_type NOT NULL DEFAULT 'document',
  department_id text NOT NULL,
  linked_tool_id uuid REFERENCES public.tool_registry(id) ON DELETE SET NULL,
  issue_date date,
  expiration_date date,
  recurrence public.compliance_recurrence NOT NULL DEFAULT 'none',
  next_due_date date,
  does_not_expire boolean NOT NULL DEFAULT false,
  owner_user_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  backup_owner_user_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  admin_only boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,

  CONSTRAINT compliance_items_title_length CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  CONSTRAINT compliance_items_department_id_format CHECK (department_id ~ '^[a-z0-9-]+$'),
  CONSTRAINT compliance_items_notes_length CHECK (notes IS NULL OR length(notes) <= 4000),
  CONSTRAINT compliance_items_owner_differs CHECK (
    owner_user_id IS NULL OR backup_owner_user_id IS NULL OR owner_user_id <> backup_owner_user_id
  ),
  CONSTRAINT compliance_items_issue_before_expiration CHECK (
    issue_date IS NULL OR expiration_date IS NULL OR issue_date <= expiration_date
  ),
  -- An item marked "does not expire" carries no expiration date
  CONSTRAINT compliance_items_no_expiry_without_date CHECK (NOT does_not_expire OR expiration_date IS NULL)
);

COMMENT ON TABLE public.compliance_items IS
  'Phase 3: documents and standards that can expire, per department. Read status from compliance_items_with_status.';

CREATE UNIQUE INDEX IF NOT EXISTS compliance_items_org_department_title_key
  ON public.compliance_items (organization_id, department_id, lower(title));
CREATE INDEX IF NOT EXISTS compliance_items_org_department_idx
  ON public.compliance_items (organization_id, department_id);
CREATE INDEX IF NOT EXISTS compliance_items_due_idx
  ON public.compliance_items (organization_id, (LEAST(expiration_date, next_due_date)));

DROP TRIGGER IF EXISTS update_compliance_items_updated_at ON public.compliance_items;
CREATE TRIGGER update_compliance_items_updated_at
  BEFORE UPDATE ON public.compliance_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Can a given user see a department? (owners must be able to)
CREATE OR REPLACE FUNCTION public.user_can_access_department(p_user_id uuid, p_organization_id uuid, p_department_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles p
    WHERE p.id = p_user_id
      AND p.organization_id = p_organization_id
      AND COALESCE(p.is_active, false)
      AND (
        COALESCE(p.is_super_admin, false)
        OR p.role IN ('master_admin', 'admin')
        OR EXISTS (
          SELECT 1 FROM public.user_department_access uda
          WHERE uda.user_id = p.id
            AND uda.organization_id = p_organization_id
            AND uda.department_id = p_department_id
        )
      )
  );
$$;

-- Does a registry tool belong to an organization? (definer: inactive tools are
-- hidden from non-admin owners by RLS, but may still be linked)
CREATE OR REPLACE FUNCTION public.tool_belongs_to_organization(p_tool_id uuid, p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.tool_registry t WHERE t.id = p_tool_id AND t.organization_id = p_organization_id);
$$;

-- Validates owners, linked tool and what an owner (non-admin) may change.
-- SECURITY INVOKER so current_user tells app users (authenticated) apart from
-- migrations and the dashboard; the lookups it needs are definer helpers.
CREATE OR REPLACE FUNCTION public.validate_compliance_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_is_client boolean := current_user IN ('authenticated', 'anon');
  v_is_admin boolean := COALESCE(public.user_is_admin(), false) OR COALESCE(public.is_super_admin(), false);
BEGIN
  -- Owners who are not admins edit content, not access or ownership (checked
  -- first so they get this message rather than an owner-validation error).
  IF v_is_client AND TG_OP = 'UPDATE' AND NOT v_is_admin AND (
    NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.department_id IS DISTINCT FROM OLD.department_id
    OR NEW.admin_only IS DISTINCT FROM OLD.admin_only
    OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
    OR NEW.backup_owner_user_id IS DISTINCT FROM OLD.backup_owner_user_id
  ) THEN
    RAISE EXCEPTION 'Only admins can change the department, owners or admin-only setting' USING ERRCODE = '42501';
  END IF;

  IF NEW.linked_tool_id IS NOT NULL
     AND NOT public.tool_belongs_to_organization(NEW.linked_tool_id, NEW.organization_id) THEN
    RAISE EXCEPTION 'Linked tool must belong to the same organization' USING ERRCODE = '23514';
  END IF;

  IF NEW.owner_user_id IS NOT NULL
     AND NOT public.user_can_access_department(NEW.owner_user_id, NEW.organization_id, NEW.department_id) THEN
    RAISE EXCEPTION 'The owner must be an active member who can access this department' USING ERRCODE = '23514';
  END IF;
  IF NEW.backup_owner_user_id IS NOT NULL
     AND NOT public.user_can_access_department(NEW.backup_owner_user_id, NEW.organization_id, NEW.department_id) THEN
    RAISE EXCEPTION 'The backup owner must be an active member who can access this department' USING ERRCODE = '23514';
  END IF;

  IF v_is_client THEN
    -- Owners are required on items created in the app (seeded items may start without).
    IF TG_OP = 'INSERT' AND (NEW.owner_user_id IS NULL OR NEW.backup_owner_user_id IS NULL) THEN
      RAISE EXCEPTION 'Choose an owner and a backup owner' USING ERRCODE = '23514';
    END IF;
    -- Once set, owners cannot be cleared.
    IF TG_OP = 'UPDATE' AND (
      (OLD.owner_user_id IS NOT NULL AND NEW.owner_user_id IS NULL)
      OR (OLD.backup_owner_user_id IS NOT NULL AND NEW.backup_owner_user_id IS NULL)
    ) THEN
      RAISE EXCEPTION 'Owner and backup owner cannot be removed, only changed' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_compliance_item ON public.compliance_items;
CREATE TRIGGER validate_compliance_item
  BEFORE INSERT OR UPDATE ON public.compliance_items
  FOR EACH ROW EXECUTE FUNCTION public.validate_compliance_item();

-- ---------------------------------------------------------------------------
-- 3. Access helpers
-- ---------------------------------------------------------------------------

-- Visible to the signed-in user (same rule as the SELECT policy).
CREATE OR REPLACE FUNCTION public.can_view_compliance_item(p_item_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.is_super_admin(), false) OR EXISTS (
    SELECT 1 FROM public.compliance_items i
    WHERE i.id = p_item_id
      AND i.organization_id = public.get_user_organization_id()
      AND COALESCE(public.is_user_active(), false)
      AND public.has_department_access(i.department_id)
      AND (NOT i.admin_only OR COALESCE(public.user_is_admin(), false))
  );
$$;

-- Editable by the signed-in user: admins, or the item's owner / backup owner.
CREATE OR REPLACE FUNCTION public.can_edit_compliance_item(p_item_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.is_super_admin(), false) OR EXISTS (
    SELECT 1 FROM public.compliance_items i
    WHERE i.id = p_item_id
      AND i.organization_id = public.get_user_organization_id()
      AND COALESCE(public.is_user_active(), false)
      AND (
        COALESCE(public.user_is_admin(), false)
        OR (
          auth.uid() IN (i.owner_user_id, i.backup_owner_user_id)
          AND public.has_department_access(i.department_id)
          AND NOT i.admin_only
        )
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.compliance_due_soon_days() TO authenticated;
GRANT EXECUTE ON FUNCTION public.compliance_timezone() TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_can_access_department(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tool_belongs_to_organization(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_compliance_item(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_compliance_item(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Item RLS
-- ---------------------------------------------------------------------------

ALTER TABLE public.compliance_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.compliance_items FROM anon;

DROP POLICY IF EXISTS compliance_items_select ON public.compliance_items;
CREATE POLICY compliance_items_select
  ON public.compliance_items FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.is_user_active(), false)
    AND public.has_department_access(department_id)
    AND (NOT admin_only OR COALESCE(public.user_is_admin(), false))
  );

DROP POLICY IF EXISTS compliance_items_insert_admin ON public.compliance_items;
CREATE POLICY compliance_items_insert_admin
  ON public.compliance_items FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS compliance_items_update_admin_or_owner ON public.compliance_items;
CREATE POLICY compliance_items_update_admin_or_owner
  ON public.compliance_items FOR UPDATE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.is_user_active(), false)
    AND (
      COALESCE(public.user_is_admin(), false)
      OR (
        auth.uid() IN (owner_user_id, backup_owner_user_id)
        AND public.has_department_access(department_id)
        AND NOT admin_only
      )
    )
  )
  WITH CHECK (organization_id = public.get_user_organization_id());

DROP POLICY IF EXISTS compliance_items_delete_admin ON public.compliance_items;
CREATE POLICY compliance_items_delete_admin
  ON public.compliance_items FOR DELETE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS compliance_items_super_admin_all ON public.compliance_items;
CREATE POLICY compliance_items_super_admin_all
  ON public.compliance_items FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 5. Status view (runs with the caller's permissions, so RLS applies)
-- ---------------------------------------------------------------------------

DROP VIEW IF EXISTS public.compliance_items_with_status;
CREATE VIEW public.compliance_items_with_status
WITH (security_invoker = true)
AS
SELECT
  i.*,
  d.due_date,
  CASE WHEN d.due_date IS NULL THEN NULL ELSE d.due_date - d.today END AS days_until_due,
  CASE
    WHEN d.due_date IS NULL THEN 'no_expiration'
    WHEN d.due_date < d.today THEN 'overdue'
    WHEN d.due_date <= d.today + public.compliance_due_soon_days() THEN 'due_soon'
    ELSE 'current'
  END AS status,
  (i.owner_user_id IS NULL OR i.backup_owner_user_id IS NULL) AS needs_owner,
  (d.due_date IS NULL AND NOT i.does_not_expire) AS needs_date
FROM public.compliance_items i
CROSS JOIN LATERAL (
  SELECT
    LEAST(i.expiration_date, i.next_due_date) AS due_date,  -- LEAST ignores NULLs
    (now() AT TIME ZONE public.compliance_timezone())::date AS today
) d;

COMMENT ON VIEW public.compliance_items_with_status IS
  'compliance_items plus derived due_date, days_until_due, status (current | due_soon | overdue | no_expiration), needs_owner, needs_date.';

REVOKE ALL ON public.compliance_items_with_status FROM anon;
GRANT SELECT ON public.compliance_items_with_status TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Documents (file versions)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.compliance_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.compliance_items(id) ON DELETE CASCADE,
  file_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  file_size bigint,
  mime_type text,
  version_note text,
  uploaded_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT compliance_documents_file_name_length CHECK (length(file_name) BETWEEN 1 AND 255),
  CONSTRAINT compliance_documents_version_note_length CHECK (version_note IS NULL OR length(version_note) <= 500),
  -- Path must sit in this organization's and item's folder
  CONSTRAINT compliance_documents_path_matches CHECK (
    file_path LIKE organization_id::text || '/' || item_id::text || '/%'
  )
);

CREATE INDEX IF NOT EXISTS compliance_documents_item_idx
  ON public.compliance_documents (item_id, uploaded_at DESC);

ALTER TABLE public.compliance_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.compliance_documents FROM anon;

DROP POLICY IF EXISTS compliance_documents_select ON public.compliance_documents;
CREATE POLICY compliance_documents_select
  ON public.compliance_documents FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND public.can_view_compliance_item(item_id)
  );

DROP POLICY IF EXISTS compliance_documents_insert_editor ON public.compliance_documents;
CREATE POLICY compliance_documents_insert_editor
  ON public.compliance_documents FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_user_organization_id()
    AND uploaded_by = auth.uid()
    AND public.can_edit_compliance_item(item_id)
  );

-- No UPDATE policy: a version is never changed, a new one is added.

DROP POLICY IF EXISTS compliance_documents_delete_admin ON public.compliance_documents;
CREATE POLICY compliance_documents_delete_admin
  ON public.compliance_documents FOR DELETE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS compliance_documents_super_admin_all ON public.compliance_documents;
CREATE POLICY compliance_documents_super_admin_all
  ON public.compliance_documents FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 7. Private storage bucket and its policies
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'compliance-documents', 'compliance-documents', false, 26214400,  -- 25 MB
  ARRAY[
    'application/pdf', 'image/png', 'image/jpeg',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv', 'text/plain'
  ]
)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Read (and signed URLs): only files recorded on an item the user can view
DROP POLICY IF EXISTS "Compliance files readable with their item" ON storage.objects;
CREATE POLICY "Compliance files readable with their item"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'compliance-documents'
    AND EXISTS (
      SELECT 1 FROM public.compliance_documents d
      WHERE d.file_path = storage.objects.name
        AND public.can_view_compliance_item(d.item_id)
    )
  );

-- Upload: into <own organization>/<item the user can edit>/
DROP POLICY IF EXISTS "Compliance files uploadable by item editors" ON storage.objects;
CREATE POLICY "Compliance files uploadable by item editors"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'compliance-documents'
    AND (storage.foldername(name))[1] = public.get_user_organization_id()::text
    -- CASE guarantees the uuid cast only runs on a uuid-shaped folder name
    AND CASE
      WHEN (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.can_edit_compliance_item(((storage.foldername(name))[2])::uuid)
      ELSE false
    END
  );

-- Delete: admins of the organization only (versions are otherwise kept)
DROP POLICY IF EXISTS "Compliance files deletable by admins" ON storage.objects;
CREATE POLICY "Compliance files deletable by admins"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'compliance-documents'
    AND (storage.foldername(name))[1] = public.get_user_organization_id()::text
    AND COALESCE(public.user_is_admin(), false)
  );

-- ---------------------------------------------------------------------------
-- 8. Seed Legal & Compliance starter items (no files, no owners, no dates)
-- ---------------------------------------------------------------------------

INSERT INTO public.compliance_items
  (organization_id, title, item_type, department_id, recurrence, does_not_expire, linked_tool_id, notes)
SELECT
  o.id, s.title, s.item_type::public.compliance_item_type, 'legal',
  s.recurrence::public.compliance_recurrence, s.does_not_expire,
  (SELECT t.id FROM public.tool_registry t
   WHERE t.organization_id = o.id AND t.department_id = 'legal' AND lower(t.name) = lower(s.tool_name)
   LIMIT 1),
  s.notes
FROM public.organizations o
CROSS JOIN (VALUES
  ('Worker''s comp policy',              'document',      'none',      false, NULL,             'Add the policy expiration date.'),
  ('General liability policy',           'document',      'none',      false, NULL,             'Add the policy expiration date.'),
  ('Bylaws',                             'document',      'none',      true,  NULL,             NULL),
  ('501(c)(3) determination letter',     'document',      'none',      true,  NULL,             NULL),
  ('EIN letter',                         'document',      'none',      true,  NULL,             NULL),
  ('Articles of incorporation',          'filing',        'none',      true,  NULL,             NULL),
  ('Conflict of interest policy',        'standard',      'none',      true,  NULL,             NULL),
  ('Annual Arizona report',              'filing',        'annual',    false, NULL,             'Arizona Corporation Commission annual report. Add the next due date.'),
  ('Form 990',                           'filing',        'annual',    false, NULL,             'Add the next filing due date.'),
  ('E-Verify MOU',                       'document',      'none',      true,  'E-Verify',       'Memorandum of Understanding with E-Verify.'),
  ('PCI quarterly scan',                 'certification', 'quarterly', false, 'PCI Compliance', 'Add the next scan due date.'),
  ('PCI annual attestation',             'certification', 'annual',    false, 'PCI Compliance', 'Self-assessment questionnaire / attestation of compliance. Add the next due date.')
) AS s(title, item_type, recurrence, does_not_expire, tool_name, notes)
ON CONFLICT (organization_id, department_id, lower(title)) DO NOTHING;

COMMIT;

/*
  Verification (run separately after applying):

  -- 1. Seeded items (expect 12 per organization; 6 "needs date", all "needs owner")
  select title, item_type, recurrence, status, needs_date, needs_owner,
         (select name from tool_registry t where t.id = linked_tool_id) as linked_tool
  from compliance_items_with_status order by title;

  -- 2. Policies (expect 5 on compliance_items, 4 on compliance_documents)
  select tablename, policyname, cmd from pg_policies
  where tablename in ('compliance_items', 'compliance_documents') order by tablename, cmd;

  -- 3. Private bucket and its 3 storage policies (expect public = false)
  select id, public, file_size_limit from storage.buckets where id = 'compliance-documents';
  select policyname, cmd from pg_policies
  where schemaname = 'storage' and policyname like 'Compliance files%';

  -- 4. No anon access (expect no rows)
  select table_name, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'
    and table_name in ('compliance_items', 'compliance_documents', 'compliance_items_with_status');
*/
