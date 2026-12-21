/*
  PRE-APPLY SNAPSHOT for 20261222120000_audit_log.sql (CHG-0009)

  Read-only: changes nothing. Run it in the Supabase SQL editor of each
  database (dev first, then production) BEFORE the migration, and save the
  whole output. It is one query, so the editor shows every row.

  What the rows are:
    admin_rule      the definition of user_is_admin(), the "is this person an
                    admin" rule (finding M5). Paste these rows to Claude.
    helper_rule     the definitions of the other helpers the audit log relies on.
    precheck        counts: whether audit_log already exists (expect 0),
                    and members / admins per organization.
    trigger         existing triggers on the tables the audit log will watch
                    (the migration only adds triggers named audit_*).
    documents_*     facts the Document Center change (finding M4 / delete
                    rule) needs: rows without an organization, the columns
                    the documents table really has, and the file types
                    already stored.
*/

SELECT 'admin_rule' AS kind, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name,
       pg_get_functiondef(p.oid) AS value
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'user_is_admin'

UNION ALL
SELECT 'helper_rule', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', pg_get_functiondef(p.oid)
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('get_user_organization_id', 'is_user_active', 'is_super_admin')

UNION ALL
SELECT 'precheck', 'audit_log_table_exists',
       (SELECT count(*) FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'audit_log')::text

UNION ALL
SELECT 'precheck', 'org ' || o.name,
       'active members: ' || count(up.id) FILTER (WHERE up.is_active)
       || ', active admins: ' || count(up.id) FILTER (WHERE up.is_active AND up.role IN ('master_admin', 'admin'))
FROM public.organizations o
LEFT JOIN public.user_profiles up ON up.organization_id = o.id
GROUP BY o.name

UNION ALL
SELECT 'trigger', event_object_table || '.' || trigger_name, action_timing || ' ' || event_manipulation
FROM information_schema.triggers
WHERE trigger_schema = 'public'
  AND event_object_table IN ('compliance_documents', 'compliance_items', 'documents', 'tool_resources',
                             'tool_registry', 'user_department_access', 'user_profiles')

UNION ALL
SELECT 'documents_precheck', 'rows_total', count(*)::text FROM public.documents
UNION ALL
SELECT 'documents_precheck', 'rows_without_organization', count(*)::text FROM public.documents WHERE organization_id IS NULL

UNION ALL
SELECT 'documents_column', column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'documents'

UNION ALL
SELECT 'documents_file_types', COALESCE(o.metadata->>'mimetype', '(none)'), count(*)::text
FROM storage.objects o
WHERE o.bucket_id = 'documents'
GROUP BY 2

ORDER BY 1, 2;
