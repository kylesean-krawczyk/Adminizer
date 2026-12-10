/*
  # Removed and deactivated people can't sign in or create organizations (CHG-0004)

  1. account_locks: remembers which sign-in accounts THIS change locked, and
     what their lock date was before, so reactivating someone (or the
     rollback) only undoes our own locks.
  2. sync_account_lock(): runs whenever a profile's is_active changes.
     - false: locks the sign-in account (auth.users.banned_until far in the
       future) and ends its sessions, so it can't sign in or refresh.
     - true:  removes the lock this change added.
     Deleting a member (delete_user_from_organization) sets is_active = false,
     so it locks too.
  3. Backfill: locks everyone who is already inactive.
  4. create_organization_with_admin(): only a signed-in, active super admin,
     acting on their own account. The "make super admin" option is ignored.
     A super admin keeps the role master_admin in the new organization (the
     old version set role 'super_admin', which the role check rejects, so it
     always failed). Not callable by signed-out visitors.

  Data changed: auth.users.banned_until for inactive profiles (listed by the
  snapshot script first). No other existing row changes.
  Safe to re-run. Rollback: supabase/rollbacks/20261210120000_block_removed_users.rollback.sql
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. account_locks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_locks (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  previous_banned_until timestamptz,
  locked_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.account_locks ENABLE ROW LEVEL SECURITY;
-- No policies: only the database functions below (and service_role) use it.
REVOKE ALL ON public.account_locks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_locks TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Lock / unlock helpers and the trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lock_sign_in_account(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  INSERT INTO public.account_locks (user_id, previous_banned_until)
  SELECT u.id, u.banned_until FROM auth.users u WHERE u.id = p_user_id
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE auth.users SET banned_until = '2999-12-31 00:00:00+00' WHERE id = p_user_id;
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.unlock_sign_in_account(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_lock public.account_locks%ROWTYPE;
BEGIN
  SELECT * INTO v_lock FROM public.account_locks WHERE user_id = p_user_id;
  IF v_lock.user_id IS NULL THEN
    RETURN; -- not locked by this change: leave as is
  END IF;
  UPDATE auth.users SET banned_until = v_lock.previous_banned_until WHERE id = p_user_id;
  DELETE FROM public.account_locks WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_sign_in_account(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unlock_sign_in_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_sign_in_account(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.unlock_sign_in_account(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_account_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF COALESCE(NEW.is_active, false) THEN
    PERFORM public.unlock_sign_in_account(NEW.id);
  ELSE
    PERFORM public.lock_sign_in_account(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_account_lock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_account_lock ON public.user_profiles;
CREATE TRIGGER sync_account_lock
  AFTER UPDATE OF is_active ON public.user_profiles
  FOR EACH ROW
  WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active)
  EXECUTE FUNCTION public.sync_account_lock();

-- ---------------------------------------------------------------------------
-- 3. Backfill: lock everyone who is already inactive
-- ---------------------------------------------------------------------------
SELECT public.lock_sign_in_account(p.id)
FROM public.user_profiles p
JOIN auth.users u ON u.id = p.id
WHERE p.is_active IS NOT TRUE
  AND NOT EXISTS (SELECT 1 FROM public.account_locks l WHERE l.user_id = p.id);

-- ---------------------------------------------------------------------------
-- 4. Organization creation: active super admins only, on their own account
-- ---------------------------------------------------------------------------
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
  v_caller public.user_profiles%ROWTYPE;
  v_org_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only set up an organization for your own account' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_caller FROM public.user_profiles WHERE id = auth.uid();

  IF v_caller.id IS NULL OR v_caller.is_active IS NOT TRUE OR COALESCE(v_caller.is_super_admin, false) IS FALSE THEN
    RAISE EXCEPTION 'Only super admins can create organizations. Ask your administrator for an invitation.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_name IS NULL OR trim(p_organization_name) = '' THEN
    RAISE EXCEPTION 'Organization name is required';
  END IF;

  INSERT INTO public.organizations (name, created_by, vertical, enabled_verticals)
  VALUES (trim(p_organization_name), v_caller.id, 'church', ARRAY['church', 'business', 'estate'])
  RETURNING id INTO v_org_id;

  UPDATE public.user_profiles
  SET organization_id = v_org_id,
      role = 'master_admin',
      active_vertical = 'church',
      updated_at = now()
  WHERE id = v_caller.id;

  RETURN json_build_object(
    'organization_id', v_org_id,
    'organization_name', trim(p_organization_name),
    'user_id', v_caller.id,
    'role', 'master_admin',
    'is_super_admin', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_organization_with_admin(text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_organization_with_admin(text, uuid, boolean) TO authenticated, service_role;

COMMIT;

/*
  Verification (run each query separately after applying):

  -- 1. Every inactive profile is locked (expect 0)
  select count(*) as inactive_but_not_locked
  from user_profiles p join auth.users u on u.id = p.id
  where p.is_active is not true and (u.banned_until is null or u.banned_until < now());

  -- 2. No active profile is locked by this change (expect 0)
  select count(*) as active_but_locked
  from account_locks l join user_profiles p on p.id = l.user_id
  where p.is_active is true;

  -- 3. The lock rule is in place (expect 1 row: sync_account_lock)
  select tgname from pg_trigger
  where tgrelid = 'public.user_profiles'::regclass and tgname = 'sync_account_lock';

  -- 4. Who may call organization setup (expect false, true)
  select has_function_privilege('anon', 'public.create_organization_with_admin(text, uuid, boolean)', 'execute') as anon,
         has_function_privilege('authenticated', 'public.create_organization_with_admin(text, uuid, boolean)', 'execute') as signed_in;
*/
