/*
  PRE-APPLY SNAPSHOT for 20261203180000_create_compliance_items.sql

  Run BEFORE applying, in each database. Read-only. Save the whole output.
  Expect every "exists" row to say false and both prerequisites to say true.
*/

SELECT 'exists' AS kind, 'table compliance_items' AS name,
  (to_regclass('public.compliance_items') IS NOT NULL)::text AS detail
UNION ALL
SELECT 'exists', 'table compliance_documents', (to_regclass('public.compliance_documents') IS NOT NULL)::text
UNION ALL
SELECT 'exists', 'view compliance_items_with_status', (to_regclass('public.compliance_items_with_status') IS NOT NULL)::text
UNION ALL
SELECT 'exists', 'bucket compliance-documents',
  EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'compliance-documents')::text
UNION ALL
SELECT 'prerequisite', 'phase1 has_department_access',
  EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'has_department_access')::text
UNION ALL
SELECT 'prerequisite', 'phase2 tool_registry', (to_regclass('public.tool_registry') IS NOT NULL)::text
UNION ALL
SELECT 'organizations', name, id::text FROM public.organizations
ORDER BY 1, 2;
