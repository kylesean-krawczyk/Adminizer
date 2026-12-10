/*
  ROLLBACK for 20261210120000_block_removed_users.sql (CHG-0004)

  Not a migration: run manually in the Supabase SQL editor.

  WARNING: deleted and deactivated people will be able to sign in again, and
  any signed-in person without an organization will again be able to create
  one. Only locks added by CHG-0004 are removed; each account gets back the
  lock date it had before.
*/

BEGIN;

DROP TRIGGER IF EXISTS sync_account_lock ON public.user_profiles;

UPDATE auth.users u
SET banned_until = l.previous_banned_until
FROM public.account_locks l
WHERE l.user_id = u.id;

DROP FUNCTION IF EXISTS public.sync_account_lock();
DROP FUNCTION IF EXISTS public.lock_sign_in_account(uuid);
DROP FUNCTION IF EXISTS public.unlock_sign_in_account(uuid);
DROP TABLE IF EXISTS public.account_locks;

-- Previous organization setup step, as found on production in the 2025-11-25 schema copy.
-- If the snapshot's query 2 showed a different definition, restore that one instead.
CREATE OR REPLACE FUNCTION public.create_organization_with_admin(
  p_organization_name text,
  p_user_id uuid,
  p_make_super_admin boolean DEFAULT false
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_user_org_id uuid;
  v_is_super_admin boolean;
  v_new_role text;
BEGIN
  IF p_organization_name IS NULL OR trim(p_organization_name) = '' THEN
    RAISE EXCEPTION 'Organization name is required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = p_user_id) THEN
    INSERT INTO public.user_profiles (id, email, full_name, role, is_active, active_vertical, created_at, updated_at)
    SELECT au.id, au.email, COALESCE(au.raw_user_meta_data->>'full_name', au.email), 'user', true, 'church', now(), now()
    FROM auth.users au
    WHERE au.id = p_user_id;
  END IF;

  SELECT organization_id, COALESCE(is_super_admin, false)
  INTO v_user_org_id, v_is_super_admin
  FROM public.user_profiles
  WHERE id = p_user_id;

  IF v_user_org_id IS NOT NULL AND NOT v_is_super_admin THEN
    RAISE EXCEPTION 'You already belong to an organization. Only super admins can create multiple organizations.';
  END IF;

  INSERT INTO public.organizations (name, created_by, vertical, enabled_verticals)
  VALUES (trim(p_organization_name), p_user_id, 'church', ARRAY['church', 'business', 'estate'])
  RETURNING id INTO v_org_id;

  IF p_make_super_admin OR v_is_super_admin THEN
    v_new_role := 'super_admin';
  ELSE
    v_new_role := 'master_admin';
  END IF;

  UPDATE public.user_profiles
  SET organization_id = v_org_id,
      role = v_new_role,
      is_super_admin = (v_new_role = 'super_admin'),
      active_vertical = 'church',
      updated_at = now()
  WHERE id = p_user_id;

  RETURN json_build_object(
    'organization_id', v_org_id,
    'organization_name', trim(p_organization_name),
    'user_id', p_user_id,
    'role', v_new_role,
    'is_super_admin', (v_new_role = 'super_admin')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_organization_with_admin(text, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_organization_with_admin(text, uuid, boolean) TO authenticated;

COMMIT;
