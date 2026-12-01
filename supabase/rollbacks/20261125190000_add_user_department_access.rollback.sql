/*
  ROLLBACK for 20261125190000_add_user_department_access.sql

  Not a migration: run manually in the Supabase SQL editor.

  Effect: everyone in an organization sees every department again (the
  pre-Phase-1 behavior). Department selections stored on invitations and all
  per-user access rows are deleted. Deploy the previous app version
  (or revert the Phase 1 PR) at the same time; the Phase 1 app treats a
  missing user_department_access table as "no restrictions", so the order
  does not lock anyone out.

  The department_section_assignments SELECT policy is restored exactly as it
  was on production (2026-11-25 export). Compare with your saved snapshot.
*/

BEGIN;

-- Invitation trigger and column
DROP TRIGGER IF EXISTS apply_invitation_department_access ON public.user_invitations;
DROP FUNCTION IF EXISTS public.apply_invitation_department_access();
ALTER TABLE public.user_invitations DROP CONSTRAINT IF EXISTS user_invitations_department_ids_not_empty;
ALTER TABLE public.user_invitations DROP COLUMN IF EXISTS department_ids;

-- Restore the original assignments SELECT policy
DROP POLICY IF EXISTS "Users can view permitted assignments for their organization" ON public.department_section_assignments;
DROP POLICY IF EXISTS "Users can view assignments for their organization" ON public.department_section_assignments;
CREATE POLICY "Users can view assignments for their organization"
  ON public.department_section_assignments FOR SELECT TO authenticated
  USING (
    organization_id IN (
      SELECT user_profiles.organization_id FROM public.user_profiles
      WHERE user_profiles.id = auth.uid() AND user_profiles.is_active = true
    )
  );

-- Access table and helpers
DROP TABLE IF EXISTS public.user_department_access;
DROP FUNCTION IF EXISTS public.has_department_access(text);
DROP FUNCTION IF EXISTS public.all_department_ids(uuid);
DROP FUNCTION IF EXISTS public.default_department_ids();

COMMIT;
