/*
  PRE-APPLY SNAPSHOT for 20261125190000_add_user_department_access.sql

  Run BEFORE applying, in each database. Read-only. Save the whole output.

  It records:
    - the department_section_assignments policies (one is replaced),
    - whether any of the objects this migration creates already exist
      (expect every "exists" row to say false on a database that has not had
      this migration),
    - pending invitations (they will get every department on acceptance,
      because they have no department selection).
*/

SELECT 'policy' AS kind, policyname AS name,
  format(
    'CREATE POLICY %I ON public.department_section_assignments AS %s FOR %s TO %s%s%s;',
    policyname, permissive, cmd, array_to_string(roles, ', '),
    COALESCE(' USING (' || qual || ')', ''),
    COALESCE(' WITH CHECK (' || with_check || ')', '')
  ) AS detail
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'department_section_assignments'

UNION ALL
SELECT 'exists', 'table user_department_access',
  (to_regclass('public.user_department_access') IS NOT NULL)::text
UNION ALL
SELECT 'exists', 'column user_invitations.department_ids',
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'user_invitations'
            AND column_name = 'department_ids')::text
UNION ALL
SELECT 'exists', 'function ' || p.proname, 'true'
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('default_department_ids', 'all_department_ids',
                    'has_department_access', 'apply_invitation_department_access')

UNION ALL
SELECT 'pending_invitations', role, count(*)::text
FROM public.user_invitations
WHERE accepted_at IS NULL AND expires_at > now()
GROUP BY role

ORDER BY 1, 2;
