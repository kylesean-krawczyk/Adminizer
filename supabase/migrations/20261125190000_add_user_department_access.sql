/*
  # Per-user department visibility (Phase 1)

  Departments are defined in the app's vertical config (src/config/verticals)
  and identified by a text id (e.g. 'legal', 'human-resources'). Organization
  overrides live in department_section_assignments, keyed by the same text
  department_id. This migration follows that pattern: access is granted per
  (user, department_id) within an organization.

  1. Helpers
     - default_department_ids(): the access-controlled department ids from the
       church vertical config (Core departments + Operations Center, excluding
       admin-only items). KEEP IN SYNC with src/utils/departmentAccess.ts.
     - all_department_ids(org): defaults plus any department/operations ids the
       organization has customized in department_section_assignments.
     - has_department_access(department_id): true for org admins and super
       admins; otherwise true only if the user has an access row. Use this in
       RLS on every department-scoped table from Phase 2 onward.
  2. Table user_department_access (unique per user + department) with RLS:
     users read their own rows; org admins read and manage rows for users in
     their own organization; super admins everything.
  3. department_section_assignments: non-admins can read layout rows only for
     departments they can access (rows for the Document Center and admin items
     stay readable).
  4. user_invitations.department_ids: the departments chosen at invite time.
     NULL means "not restricted" (admin invites, and invitations created before
     this migration). A trigger applies them when the invitation is accepted;
     the existing accept/repair functions are not modified.
  5. Backfill: every existing user gets every current department, so nobody
     is locked out on deploy.

  Safe to re-run. Rollback: supabase/rollbacks/20261125190000_add_user_department_access.rollback.sql
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.default_department_ids()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT ARRAY[
    -- Core departments (navigation.departmentNav)
    'human-resources', 'finance-accounting', 'sales', 'operations',
    'member-care', 'communications-marketing', 'it-technology',
    'legal-compliance', 'procurement', 'project-management',
    'research-development', 'quality-assurance',
    -- Operations Center (navigation.operationsNav, excluding admin-only 'workflows')
    'hr', 'accounting', 'legal', 'branding', 'social-media', 'communications',
    'volunteer-management', 'streaming', 'it'
  ]::text[];
$$;

CREATE OR REPLACE FUNCTION public.all_department_ids(p_organization_id uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ARRAY(
    SELECT unnest(public.default_department_ids())
    UNION
    SELECT dsa.department_id
    FROM public.department_section_assignments dsa
    WHERE dsa.organization_id = p_organization_id
      AND dsa.section_id IN ('departments', 'operations')
      AND dsa.department_id <> 'workflows'
    ORDER BY 1
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Access table
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_department_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  department_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  CONSTRAINT user_department_access_user_department_key UNIQUE (user_id, department_id),
  CONSTRAINT user_department_access_department_id_format CHECK (department_id ~ '^[a-z0-9-]+$')
);

CREATE INDEX IF NOT EXISTS user_department_access_org_department_idx
  ON public.user_department_access (organization_id, department_id);

COMMENT ON TABLE public.user_department_access IS
  'Which departments (config ids, e.g. legal) a non-admin user can see. Admins have implicit access to all.';

-- Defined after the table so the SQL body validates.
CREATE OR REPLACE FUNCTION public.has_department_access(p_department_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE(public.is_super_admin(), false)
    OR COALESCE(public.user_is_admin(), false)
    OR (
      COALESCE(public.is_user_active(), false)
      AND EXISTS (
        SELECT 1
        FROM public.user_department_access uda
        WHERE uda.user_id = auth.uid()
          AND uda.department_id = p_department_id
          AND uda.organization_id = public.get_user_organization_id()
      )
    );
$$;

GRANT EXECUTE ON FUNCTION public.default_department_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.all_department_ids(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_department_access(text) TO authenticated;

ALTER TABLE public.user_department_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_department_access FROM anon;

DROP POLICY IF EXISTS uda_select_own ON public.user_department_access;
CREATE POLICY uda_select_own
  ON public.user_department_access FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS uda_select_org_admin ON public.user_department_access;
CREATE POLICY uda_select_org_admin
  ON public.user_department_access FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS uda_insert_org_admin ON public.user_department_access;
CREATE POLICY uda_insert_org_admin
  ON public.user_department_access FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
    AND EXISTS (
      SELECT 1 FROM public.user_profiles p
      WHERE p.id = user_department_access.user_id
        AND p.organization_id = user_department_access.organization_id
    )
  );

DROP POLICY IF EXISTS uda_delete_org_admin ON public.user_department_access;
CREATE POLICY uda_delete_org_admin
  ON public.user_department_access FOR DELETE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS uda_super_admin_all ON public.user_department_access;
CREATE POLICY uda_super_admin_all
  ON public.user_department_access FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ---------------------------------------------------------------------------
-- 3. Department layout rows: only permitted departments for non-admins
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can view assignments for their organization" ON public.department_section_assignments;
DROP POLICY IF EXISTS "Users can view permitted assignments for their organization" ON public.department_section_assignments;
CREATE POLICY "Users can view permitted assignments for their organization"
  ON public.department_section_assignments FOR SELECT TO authenticated
  USING (
    organization_id IN (
      SELECT user_profiles.organization_id FROM public.user_profiles
      WHERE user_profiles.id = auth.uid() AND user_profiles.is_active = true
    )
    AND (
      public.has_department_access(department_id)
      OR (
        section_id IN ('documents', 'admin')
        AND NOT (department_id = ANY (public.default_department_ids()))
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Departments chosen at invite time
-- ---------------------------------------------------------------------------

ALTER TABLE public.user_invitations
  ADD COLUMN IF NOT EXISTS department_ids text[];

ALTER TABLE public.user_invitations
  DROP CONSTRAINT IF EXISTS user_invitations_department_ids_not_empty;
ALTER TABLE public.user_invitations
  ADD CONSTRAINT user_invitations_department_ids_not_empty
  CHECK (department_ids IS NULL OR cardinality(department_ids) > 0);

COMMENT ON COLUMN public.user_invitations.department_ids IS
  'Departments granted on acceptance (role user). NULL = not restricted (admin invite or pre-Phase-1 invite).';

CREATE OR REPLACE FUNCTION public.apply_invitation_department_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  IF OLD.accepted_at IS NOT NULL OR NEW.accepted_at IS NULL THEN
    RETURN NEW;
  END IF;

  -- Admins see every department implicitly; nothing to store.
  IF NEW.role <> 'user' THEN
    RETURN NEW;
  END IF;

  -- accept_user_invitation / repair_current_user_invitation_membership create
  -- the profile before they set accepted_at, so it exists here.
  SELECT p.id INTO v_user_id
  FROM public.user_profiles p
  WHERE lower(p.email) = lower(NEW.email)
    AND p.organization_id = NEW.organization_id
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.user_department_access (organization_id, user_id, department_id, created_by)
  SELECT NEW.organization_id, v_user_id, d, NEW.invited_by
  FROM unnest(COALESCE(NEW.department_ids, public.all_department_ids(NEW.organization_id))) AS d
  WHERE d ~ '^[a-z0-9-]+$'
  ON CONFLICT (user_id, department_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS apply_invitation_department_access ON public.user_invitations;
CREATE TRIGGER apply_invitation_department_access
  AFTER UPDATE OF accepted_at ON public.user_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_invitation_department_access();

-- ---------------------------------------------------------------------------
-- 5. Backfill: existing users keep seeing everything
-- ---------------------------------------------------------------------------

INSERT INTO public.user_department_access (organization_id, user_id, department_id, created_by)
SELECT p.organization_id, p.id, d, NULL
FROM public.user_profiles p
CROSS JOIN LATERAL unnest(public.all_department_ids(p.organization_id)) AS d
WHERE p.organization_id IS NOT NULL
ON CONFLICT (user_id, department_id) DO NOTHING;

COMMIT;

/*
  Verification (run separately after applying):

  -- 1. Every existing user has every department (expect one row per user,
  --    departments = number of ids in all_department_ids, 21 for Redemption)
  select p.email, p.role, count(uda.*) as departments
  from user_profiles p
  left join user_department_access uda on uda.user_id = p.id
  group by p.email, p.role order by p.role;

  -- 2. Policies on the new table (expect 5)
  select policyname, cmd from pg_policies
  where tablename = 'user_department_access' order by cmd, policyname;

  -- 3. Assignments policy replaced (expect "Users can view permitted assignments ..."
  --    plus "Master admins can manage assignments")
  select policyname, cmd from pg_policies
  where tablename = 'department_section_assignments' order by policyname;
*/
