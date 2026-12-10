-- Database tests for 20261210120000_block_removed_users.sql (CHG-0004).
-- For a LOCAL test database only (fake people, Supabase auth stubbed). Never run on dev or production.
-- Order: the .seed.sql file, then the migration, then this file. Prints every check as PASS or FAIL.
\set ON_ERROR_STOP 1
\pset pager off

CREATE TEMP TABLE results (n serial, check_name text, passed boolean);
GRANT ALL ON results TO PUBLIC;
GRANT ALL ON SEQUENCE results_n_seq TO PUBLIC;

-- Helpers
CREATE FUNCTION pg_temp.locked(p_id uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT COALESCE((SELECT banned_until > now() FROM auth.users WHERE id = p_id), false)
$$;
CREATE FUNCTION pg_temp.sessions(p_id uuid) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM auth.sessions WHERE user_id = p_id
$$;
CREATE FUNCTION pg_temp.check(p_name text, p_ok boolean) RETURNS void LANGUAGE sql AS $$
  INSERT INTO results (check_name, passed) VALUES (p_name, COALESCE(p_ok, false))
$$;
-- Runs a statement as a signed-in person; returns the error message, or NULL if it worked.
CREATE FUNCTION pg_temp.as_user(p_user uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    RETURN SQLERRM;
  END;
  RESET ROLE;
  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- Backfill: people who were already inactive
-- ---------------------------------------------------------------------------
SELECT pg_temp.check('B1 a person deleted before the change is locked', pg_temp.locked('00000000-0000-0000-0000-00000000a006'));
SELECT pg_temp.check('B2 their sessions are ended', pg_temp.sessions('00000000-0000-0000-0000-00000000a006') = 0);
SELECT pg_temp.check('B3 an inactive person with an earlier lock date keeps a record of it',
  (SELECT previous_banned_until = '2030-01-01 00:00:00+00' FROM account_locks WHERE user_id = '00000000-0000-0000-0000-00000000a007'));
SELECT pg_temp.check('B4 active people are not locked',
  NOT pg_temp.locked('00000000-0000-0000-0000-00000000a001') AND NOT pg_temp.locked('00000000-0000-0000-0000-00000000a002')
  AND NOT pg_temp.locked('00000000-0000-0000-0000-00000000a005'));
SELECT pg_temp.check('B5 active people keep their sessions', pg_temp.sessions('00000000-0000-0000-0000-00000000a002') = 1);
SELECT pg_temp.check('B6 only inactive people are in the lock list',
  (SELECT count(*) = 2 FROM account_locks));

-- ---------------------------------------------------------------------------
-- Deactivate, reactivate, delete (as the organization's admin, like Member Management)
-- ---------------------------------------------------------------------------
SELECT pg_temp.check('D1 admin can deactivate a member',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a001',
    $q$UPDATE user_profiles SET is_active = false WHERE id = '00000000-0000-0000-0000-00000000a002'$q$) IS NULL);
SELECT pg_temp.check('D2 deactivating locks their sign-in', pg_temp.locked('00000000-0000-0000-0000-00000000a002'));
SELECT pg_temp.check('D3 deactivating ends their sessions', pg_temp.sessions('00000000-0000-0000-0000-00000000a002') = 0);
SELECT pg_temp.check('D4 admin can reactivate the member',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a001',
    $q$UPDATE user_profiles SET is_active = true WHERE id = '00000000-0000-0000-0000-00000000a002'$q$) IS NULL);
SELECT pg_temp.check('D5 reactivating unlocks their sign-in',
  (SELECT banned_until IS NULL FROM auth.users WHERE id = '00000000-0000-0000-0000-00000000a002'));
SELECT pg_temp.check('D6 reactivating removes them from the lock list',
  NOT EXISTS (SELECT 1 FROM account_locks WHERE user_id = '00000000-0000-0000-0000-00000000a002'));
SELECT pg_temp.check('D7 admin can reactivate someone who had an earlier lock',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a001',
    $q$UPDATE user_profiles SET is_active = true WHERE id = '00000000-0000-0000-0000-00000000a007'$q$) IS NULL);
SELECT pg_temp.check('D7b ... their earlier lock date comes back, not "unlocked"',
  (SELECT banned_until = '2030-01-01 00:00:00+00' FROM auth.users WHERE id = '00000000-0000-0000-0000-00000000a007'));
SELECT pg_temp.check('D8 admin can delete a member',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a001',
    $q$SELECT delete_user_from_organization('00000000-0000-0000-0000-00000000a003', 'test')$q$) IS NULL);
SELECT pg_temp.check('D9 deleting locks their sign-in and ends sessions',
  pg_temp.locked('00000000-0000-0000-0000-00000000a003') AND pg_temp.sessions('00000000-0000-0000-0000-00000000a003') = 0);
SELECT pg_temp.as_user('00000000-0000-0000-0000-00000000a003',
    $q$UPDATE user_profiles SET is_active = true WHERE id = '00000000-0000-0000-0000-00000000a003'$q$) AS d10_attempt \gset
SELECT pg_temp.check('D10 a deleted member cannot reactivate themselves',
  (SELECT is_active IS NOT TRUE FROM user_profiles WHERE id = '00000000-0000-0000-0000-00000000a003'));
SELECT pg_temp.check('D11 the deleted member is still locked', pg_temp.locked('00000000-0000-0000-0000-00000000a003'));

-- ---------------------------------------------------------------------------
-- Organization setup
-- ---------------------------------------------------------------------------
SELECT pg_temp.check('O1 a deleted person cannot create an organization',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a006',
    $q$SELECT create_organization_with_admin('X', '00000000-0000-0000-0000-00000000a006', false)$q$) IS NOT NULL);
SELECT pg_temp.check('O2 a signed-in person without an organization cannot create one',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a005',
    $q$SELECT create_organization_with_admin('X', '00000000-0000-0000-0000-00000000a005', false)$q$) IS NOT NULL);
SELECT pg_temp.check('O3 nobody can set up an organization for someone else''s account',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a005',
    $q$SELECT create_organization_with_admin('X', '00000000-0000-0000-0000-00000000a008', false)$q$) IS NOT NULL);
SELECT pg_temp.check('O4 asking to become a super admin is refused',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a005',
    $q$SELECT create_organization_with_admin('X', '00000000-0000-0000-0000-00000000a005', true)$q$) IS NOT NULL);
SELECT pg_temp.check('O4b ... and changes nothing on their account',
  (SELECT is_super_admin IS NOT TRUE AND organization_id IS NULL FROM user_profiles WHERE id = '00000000-0000-0000-0000-00000000a005'));
SELECT pg_temp.check('O5 an organization admin cannot create another organization',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a001',
    $q$SELECT create_organization_with_admin('X', '00000000-0000-0000-0000-00000000a001', false)$q$) IS NOT NULL);
SELECT pg_temp.check('O6 a super admin cannot set one up for someone else',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a004',
    $q$SELECT create_organization_with_admin('X', '00000000-0000-0000-0000-00000000a005', false)$q$) IS NOT NULL);
SELECT pg_temp.check('O7 a super admin can create an organization for themselves',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a004',
    $q$SELECT create_organization_with_admin('Super Org', '00000000-0000-0000-0000-00000000a004', false)$q$) IS NULL);
SELECT pg_temp.check('O8 ... and is its master admin, still a super admin',
  (SELECT p.role = 'master_admin' AND p.is_super_admin AND o.name = 'Super Org'
   FROM user_profiles p JOIN organizations o ON o.id = p.organization_id WHERE p.id = '00000000-0000-0000-0000-00000000a004'));
SELECT pg_temp.check('O9 only one new organization was created', (SELECT count(*) = 2 FROM organizations));
SELECT pg_temp.check('O10 signed-out visitors cannot call organization setup',
  NOT has_function_privilege('anon', 'public.create_organization_with_admin(text, uuid, boolean)', 'execute'));

-- ---------------------------------------------------------------------------
-- The lock list and lock helpers are not reachable from the browser
-- ---------------------------------------------------------------------------
SELECT pg_temp.check('P1 signed-in people cannot read the lock list',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a001', $q$SELECT count(*) FROM account_locks$q$) IS NOT NULL);
SELECT pg_temp.check('P2 signed-in people cannot unlock an account directly',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a006',
    $q$SELECT unlock_sign_in_account('00000000-0000-0000-0000-00000000a006')$q$) IS NOT NULL);
SELECT pg_temp.check('P2b ... and they stay locked', pg_temp.locked('00000000-0000-0000-0000-00000000a006'));
SELECT pg_temp.check('P3 signed-in people cannot lock someone else directly',
  pg_temp.as_user('00000000-0000-0000-0000-00000000a005',
    $q$SELECT lock_sign_in_account('00000000-0000-0000-0000-00000000a001')$q$) IS NOT NULL);
SELECT pg_temp.check('P3b ... and the admin is not locked', NOT pg_temp.locked('00000000-0000-0000-0000-00000000a001'));

SELECT n, check_name, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result FROM results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed OR passed IS NULL) AS failed FROM results;
