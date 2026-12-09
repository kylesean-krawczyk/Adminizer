/*
  # Tool registry (Phase 2)

  A database-backed registry of the tools each department uses. It extends
  the existing tool cards (which stay hard-coded in OperationsPage.tsx) rather
  than replacing them. Not related to ai_tool_registry, which lists the AI
  assistant's functions.

  1. Enum tool_integration_type: 'api' | 'launch_link' | 'status_card'.
  2. Table tool_registry, one row per tool per organization, with a home
     department (same text department ids as Phase 1, e.g. 'legal').
     - credential_location holds only WHERE a login is kept (e.g.
       "Bitwarden > Finance folder"), never the credential itself.
     - Launch links must have an http(s) URL.
  3. RLS (reuses Phase 1):
     - Read: members of the organization with access to the tool's
       department (has_department_access). Inactive tools are visible to
       admins only.
     - Create / edit / delete: organization admins only (master_admin, admin).
       The owner must belong to the same organization.
     - Super admins: everything. anon: nothing.
  4. Seed, for every organization (Legal & Compliance = 'legal'):
     - E-Verify (launch_link; moved from the hard-coded card),
     - PCI Compliance (status_card; status logic arrives in Phase 5),
     - Brotherhood Mutual (launch_link; insurance & liability).

  Requires 20261125190000_add_user_department_access.sql.
  Safe to re-run. Rollback: supabase/rollbacks/20261203120000_create_tool_registry.rollback.sql
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Integration type
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tool_integration_type' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.tool_integration_type AS ENUM ('api', 'launch_link', 'status_card');
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Table
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.tool_registry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  purpose text,
  department_id text NOT NULL,
  url text,
  integration_type public.tool_integration_type NOT NULL DEFAULT 'launch_link',
  owner_user_id uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  vendor_contact_name text,
  vendor_contact_phone text,
  vendor_contact_email text,
  credential_location text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,

  CONSTRAINT tool_registry_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 150),
  CONSTRAINT tool_registry_purpose_length CHECK (purpose IS NULL OR length(purpose) <= 1000),
  CONSTRAINT tool_registry_department_id_format CHECK (department_id ~ '^[a-z0-9-]+$'),
  CONSTRAINT tool_registry_url_format CHECK (url IS NULL OR url ~* '^https?://[^\s]+$'),
  CONSTRAINT tool_registry_launch_link_needs_url CHECK (integration_type <> 'launch_link' OR url IS NOT NULL),
  CONSTRAINT tool_registry_vendor_email_format CHECK (vendor_contact_email IS NULL OR vendor_contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT tool_registry_vendor_lengths CHECK (
    (vendor_contact_name IS NULL OR length(vendor_contact_name) <= 150)
    AND (vendor_contact_phone IS NULL OR length(vendor_contact_phone) <= 50)
    AND (vendor_contact_email IS NULL OR length(vendor_contact_email) <= 254)
  ),
  -- A short location note only; long free text here is more likely to be a pasted secret.
  CONSTRAINT tool_registry_credential_location_length CHECK (credential_location IS NULL OR length(credential_location) <= 200),
  CONSTRAINT tool_registry_notes_length CHECK (notes IS NULL OR length(notes) <= 2000)
);

COMMENT ON TABLE public.tool_registry IS
  'Department tools (Phase 2). Visible to users with access to department_id; admins manage. Not the AI assistant registry (ai_tool_registry).';
COMMENT ON COLUMN public.tool_registry.credential_location IS
  'WHERE the login is stored, e.g. "Bitwarden > Finance folder". Never a password, API key or other secret.';

-- One tool name per department per organization (also makes the seed idempotent)
CREATE UNIQUE INDEX IF NOT EXISTS tool_registry_org_department_name_key
  ON public.tool_registry (organization_id, department_id, lower(name));

CREATE INDEX IF NOT EXISTS tool_registry_org_department_idx
  ON public.tool_registry (organization_id, department_id);

DROP TRIGGER IF EXISTS update_tool_registry_updated_at ON public.tool_registry;
CREATE TRIGGER update_tool_registry_updated_at
  BEFORE UPDATE ON public.tool_registry
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- 3. Row level security
-- ---------------------------------------------------------------------------

ALTER TABLE public.tool_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tool_registry FROM anon;

DROP POLICY IF EXISTS tool_registry_select_department ON public.tool_registry;
CREATE POLICY tool_registry_select_department
  ON public.tool_registry FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.is_user_active(), false)
    AND public.has_department_access(department_id)
    AND (is_active OR COALESCE(public.user_is_admin(), false))
  );

DROP POLICY IF EXISTS tool_registry_insert_org_admin ON public.tool_registry;
CREATE POLICY tool_registry_insert_org_admin
  ON public.tool_registry FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
    AND (
      owner_user_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.user_profiles p
        WHERE p.id = tool_registry.owner_user_id
          AND p.organization_id = tool_registry.organization_id
      )
    )
  );

DROP POLICY IF EXISTS tool_registry_update_org_admin ON public.tool_registry;
CREATE POLICY tool_registry_update_org_admin
  ON public.tool_registry FOR UPDATE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  )
  WITH CHECK (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
    AND (
      owner_user_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.user_profiles p
        WHERE p.id = tool_registry.owner_user_id
          AND p.organization_id = tool_registry.organization_id
      )
    )
  );

DROP POLICY IF EXISTS tool_registry_delete_org_admin ON public.tool_registry;
CREATE POLICY tool_registry_delete_org_admin
  ON public.tool_registry FOR DELETE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS tool_registry_super_admin_all ON public.tool_registry;
CREATE POLICY tool_registry_super_admin_all
  ON public.tool_registry FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 4. Seed Legal & Compliance entries for every organization
-- ---------------------------------------------------------------------------

INSERT INTO public.tool_registry (organization_id, name, purpose, department_id, url, integration_type, notes)
SELECT o.id, t.name, t.purpose, 'legal', t.url, t.integration_type::public.tool_integration_type, t.notes
FROM public.organizations o
CROSS JOIN (VALUES
  (
    'E-Verify',
    'Employment eligibility verification for new hires (Form I-9).',
    'https://www.e-verify.gov',
    'launch_link',
    'Kept as a launch link: E-Verify API access is limited to approved employers and Web Services vendors, and it handles sensitive employee data, so Adminizer opens the official site instead of connecting to it.'
  ),
  (
    'PCI Compliance',
    'Payment card (PCI DSS) compliance status for giving and payments.',
    NULL,
    'status_card',
    'Status card. Compliance status tracking is built in Phase 5.'
  ),
  (
    'Brotherhood Mutual',
    'Church insurance and liability coverage.',
    'https://www.brotherhoodmutual.com',
    'launch_link',
    NULL
  )
) AS t(name, purpose, url, integration_type, notes)
ON CONFLICT (organization_id, department_id, lower(name)) DO NOTHING;

COMMIT;

/*
  Verification (run separately after applying):

  -- 1. Seeded tools (expect 3 per organization, department 'legal')
  select o.name as organization, t.name, t.integration_type, t.url, t.is_active
  from tool_registry t join organizations o on o.id = t.organization_id
  order by o.name, t.name;

  -- 2. Policies (expect 5)
  select policyname, cmd from pg_policies
  where tablename = 'tool_registry' order by cmd, policyname;

  -- 3. No anon access (expect no rows)
  select privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'tool_registry' and grantee = 'anon';
*/
