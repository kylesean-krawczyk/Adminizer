/*
  PRE-APPLY SNAPSHOT for 20261210120000_block_removed_users.sql (CHG-0004)

  Run BEFORE applying, in each database. Read-only. Save the whole output:
  it is the record of the database's state before this change.

  Read the "will be locked" rows carefully: those people will no longer be
  able to sign in. Every one of them should be someone who was deleted or
  deactivated on purpose. No active person appears in this list.

  Two queries: run each one separately (the editor only shows the last
  result) and save both outputs.
*/

-- Query 1: who will be locked, and who the super admins are

SELECT
  CASE WHEN p.is_active IS NOT TRUE THEN 'will be locked' ELSE 'super admin (can create organizations)' END AS kind,
  p.email,
  p.full_name,
  p.role,
  o.name AS organization,
  u.last_sign_in_at,
  u.banned_until AS current_lock
FROM public.user_profiles p
LEFT JOIN auth.users u ON u.id = p.id
LEFT JOIN public.organizations o ON o.id = p.organization_id
WHERE p.is_active IS NOT TRUE
   OR (COALESCE(p.is_super_admin, false) AND p.is_active IS TRUE)

UNION ALL
SELECT 'exists', 'table account_locks', NULL, NULL, NULL, NULL,
  NULL::timestamptz WHERE to_regclass('public.account_locks') IS NOT NULL

UNION ALL
SELECT 'count', 'active people (unchanged)', count(*)::text, NULL, NULL, NULL, NULL
FROM public.user_profiles WHERE is_active IS TRUE

ORDER BY 1, 2;

-- Query 2: the current organization setup step, exactly as it is now
-- (needed to restore it if this change is undone)
SELECT pg_get_functiondef('public.create_organization_with_admin(text, uuid, boolean)'::regprocedure) AS current_definition;
