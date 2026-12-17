/*
  # Status cards (Phase 5, CHG-0007)

  Two status cards in Legal & Compliance, both computed from compliance items
  linked to a registry tool (compliance_items.linked_tool_id), so the card,
  the item and the Phase 4 reminders always agree.

  1. compliance_items gets two optional columns for a status someone checked
     by hand on an outside site (used by the Arizona Corporation Commission
     card): external_status and external_status_checked_on. Owners and backup
     owners may edit them like other item details.
     compliance_items_with_status is re-created unchanged so it includes them
     (the view's column list is fixed when it is created).
  2. tool_resources: how-to resources for a tool (an uploaded PDF or a web
     link). RLS:
       - Read: members of the organization who can see the tool, i.e. access
         to the tool's department (has_department_access); inactive tools'
         resources for admins only, as for the tool itself.
       - Add / remove: organization admins only. No edits (remove and re-add).
       - Super admins: everything. anon: nothing.
  3. Private storage bucket `tool-resources` (PDF only, 25 MB). Paths are
     <organization_id>/<tool_id>/<file>. Read only through short-lived signed
     URLs, which Supabase issues only for files recorded on a resource the
     user can see.
  4. For every organization: add "Arizona Corporation Commission" to the Legal
     tool list (status_card, https://ecorp.azcc.gov/) and link the "Annual
     Arizona report" item to it, unless that item is already linked.

  Requires 20261203120000 (tool_registry) and 20261203180000 (compliance_items).
  Safe to re-run. Rollback: supabase/rollbacks/20261217120000_status_cards.rollback.sql
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Checked-by-hand status on compliance items
-- ---------------------------------------------------------------------------

ALTER TABLE public.compliance_items
  ADD COLUMN IF NOT EXISTS external_status text,
  ADD COLUMN IF NOT EXISTS external_status_checked_on date;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'compliance_items_external_status_value') THEN
    ALTER TABLE public.compliance_items
      ADD CONSTRAINT compliance_items_external_status_value
      CHECK (external_status IS NULL OR external_status IN ('active', 'inactive', 'not_in_good_standing', 'unknown'));
  END IF;
END $$;

COMMENT ON COLUMN public.compliance_items.external_status IS
  'Status someone checked by hand on an outside site (e.g. standing on Arizona eCorp): active | inactive | not_in_good_standing | unknown.';
COMMENT ON COLUMN public.compliance_items.external_status_checked_on IS
  'Date external_status was last checked.';

-- Same definition as 20261203180000; re-created so i.* includes the new columns.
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
-- 2. Tool resources
-- ---------------------------------------------------------------------------

-- Can the signed-in user see this tool? Same rule as tool_registry's SELECT policy.
CREATE OR REPLACE FUNCTION public.can_view_registry_tool(p_tool_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.is_super_admin(), false) OR EXISTS (
    SELECT 1 FROM public.tool_registry t
    WHERE t.id = p_tool_id
      AND t.organization_id = public.get_user_organization_id()
      AND COALESCE(public.is_user_active(), false)
      AND public.has_department_access(t.department_id)
      AND (t.is_active OR COALESCE(public.user_is_admin(), false))
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_view_registry_tool(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.tool_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  tool_id uuid NOT NULL REFERENCES public.tool_registry(id) ON DELETE CASCADE,
  resource_type text NOT NULL,
  title text NOT NULL,
  url text,
  file_path text UNIQUE,
  file_name text,
  file_size bigint,
  mime_type text,
  created_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tool_resources_type CHECK (resource_type IN ('file', 'link')),
  CONSTRAINT tool_resources_title_length CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  CONSTRAINT tool_resources_link_shape CHECK (
    resource_type <> 'link'
    OR (url IS NOT NULL AND url ~* '^https?://[^\s]+$' AND length(url) <= 2000 AND file_path IS NULL)
  ),
  CONSTRAINT tool_resources_file_shape CHECK (
    resource_type <> 'file'
    OR (file_path IS NOT NULL AND url IS NULL AND file_name IS NOT NULL AND length(file_name) BETWEEN 1 AND 255)
  ),
  -- Files must sit in this organization's and tool's folder
  CONSTRAINT tool_resources_path_matches CHECK (
    file_path IS NULL OR file_path LIKE organization_id::text || '/' || tool_id::text || '/%'
  )
);

COMMENT ON TABLE public.tool_resources IS
  'Phase 5: how-to resources (uploaded PDF or web link) for a registry tool. Visible with the tool; admins add and remove.';

CREATE INDEX IF NOT EXISTS tool_resources_tool_idx
  ON public.tool_resources (tool_id, created_at);

ALTER TABLE public.tool_resources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tool_resources FROM anon;

DROP POLICY IF EXISTS tool_resources_select ON public.tool_resources;
CREATE POLICY tool_resources_select
  ON public.tool_resources FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND public.can_view_registry_tool(tool_id)
  );

DROP POLICY IF EXISTS tool_resources_insert_admin ON public.tool_resources;
CREATE POLICY tool_resources_insert_admin
  ON public.tool_resources FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
    AND created_by = auth.uid()
    AND public.tool_belongs_to_organization(tool_id, organization_id)
  );

-- No UPDATE policy: a resource is removed and added again.

DROP POLICY IF EXISTS tool_resources_delete_admin ON public.tool_resources;
CREATE POLICY tool_resources_delete_admin
  ON public.tool_resources FOR DELETE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS tool_resources_super_admin_all ON public.tool_resources;
CREATE POLICY tool_resources_super_admin_all
  ON public.tool_resources FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 3. Private storage bucket and its policies
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('tool-resources', 'tool-resources', false, 26214400, ARRAY['application/pdf'])  -- 25 MB
ON CONFLICT (id) DO UPDATE SET public = false;

-- Read (and signed URLs): only files recorded on a resource the user can see
DROP POLICY IF EXISTS "Tool resource files readable with their tool" ON storage.objects;
CREATE POLICY "Tool resource files readable with their tool"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'tool-resources'
    AND EXISTS (
      SELECT 1 FROM public.tool_resources r
      WHERE r.file_path = storage.objects.name
        AND public.can_view_registry_tool(r.tool_id)
    )
  );

-- Upload: admins, into <own organization>/<a tool of that organization>/
DROP POLICY IF EXISTS "Tool resource files uploadable by admins" ON storage.objects;
CREATE POLICY "Tool resource files uploadable by admins"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'tool-resources'
    AND COALESCE(public.user_is_admin(), false)
    AND (storage.foldername(name))[1] = public.get_user_organization_id()::text
    -- CASE guarantees the uuid cast only runs on a uuid-shaped folder name
    AND CASE
      WHEN (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.tool_belongs_to_organization(((storage.foldername(name))[2])::uuid, public.get_user_organization_id())
      ELSE false
    END
  );

-- Delete: admins of the organization only
DROP POLICY IF EXISTS "Tool resource files deletable by admins" ON storage.objects;
CREATE POLICY "Tool resource files deletable by admins"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'tool-resources'
    AND (storage.foldername(name))[1] = public.get_user_organization_id()::text
    AND COALESCE(public.user_is_admin(), false)
  );

-- ---------------------------------------------------------------------------
-- 4. Arizona Corporation Commission tool, linked to the annual report item
-- ---------------------------------------------------------------------------

INSERT INTO public.tool_registry (organization_id, name, purpose, department_id, url, integration_type, notes)
SELECT
  o.id,
  'Arizona Corporation Commission',
  'State corporate filings, annual reports and entity standing (eCorp).',
  'legal',
  'https://ecorp.azcc.gov/',
  'status_card'::public.tool_integration_type,
  'Status card. Due date and reminders come from the "Annual Arizona report" compliance item. Standing on eCorp is checked by hand; eCorp has no public data feed.'
FROM public.organizations o
ON CONFLICT (organization_id, department_id, lower(name)) DO NOTHING;

-- Link each organization's annual report item (only if not linked to anything yet).
-- One row at a time, so an item whose owner no longer passes validation is
-- reported and skipped instead of stopping the whole migration.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT i.id AS item_id, t.id AS tool_id, i.organization_id
    FROM public.compliance_items i
    JOIN public.tool_registry t
      ON t.organization_id = i.organization_id
     AND t.department_id = 'legal'
     AND lower(t.name) = 'arizona corporation commission'
    WHERE i.department_id = 'legal'
      AND lower(i.title) = 'annual arizona report'
      AND i.linked_tool_id IS NULL
  LOOP
    BEGIN
      UPDATE public.compliance_items SET linked_tool_id = r.tool_id WHERE id = r.item_id;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'Could not link Annual Arizona report % (organization %): %. Link it in the app.',
        r.item_id, r.organization_id, SQLERRM;
    END;
  END LOOP;
END $$;

COMMIT;

/*
  Verification (run separately after applying):

  -- 1. New columns exist and the view shows them (expect 2 rows each)
  select table_name, column_name from information_schema.columns
  where table_schema = 'public'
    and table_name in ('compliance_items', 'compliance_items_with_status')
    and column_name in ('external_status', 'external_status_checked_on')
  order by table_name, column_name;

  -- 2. Arizona tool per organization, and the item linked to it
  --    (expect one row per organization; linked_item = 'Annual Arizona report')
  select o.name as organization, t.name as tool, t.integration_type, t.url,
         (select string_agg(i.title, ', ') from compliance_items i where i.linked_tool_id = t.id) as linked_item
  from tool_registry t join organizations o on o.id = t.organization_id
  where lower(t.name) = 'arizona corporation commission'
  order by o.name;

  -- 3. PCI items still linked to the PCI tool (expect 2 per organization)
  select o.name, i.title from compliance_items i
  join tool_registry t on t.id = i.linked_tool_id
  join organizations o on o.id = i.organization_id
  where lower(t.name) = 'pci compliance' order by o.name, i.title;

  -- 4. Policies (expect 4 on tool_resources, 3 storage policies)
  select policyname, cmd from pg_policies where tablename = 'tool_resources' order by cmd;
  select policyname, cmd from pg_policies
  where schemaname = 'storage' and policyname like 'Tool resource files%';

  -- 5. Private bucket (expect public = false, PDF only)
  select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'tool-resources';

  -- 6. No anon access (expect no rows)
  select table_name, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'
    and table_name in ('tool_resources', 'compliance_items_with_status');
*/
