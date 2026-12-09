/*
  PRE-APPLY SNAPSHOT for 20261203120000_create_tool_registry.sql

  Run BEFORE applying, in each database. Read-only. Save the whole output.
  Expect every "exists" row to say false and phase1_applied to say true.
*/

SELECT 'exists' AS kind, 'table tool_registry' AS name,
  (to_regclass('public.tool_registry') IS NOT NULL)::text AS detail
UNION ALL
SELECT 'exists', 'type tool_integration_type',
  EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tool_integration_type')::text
UNION ALL
SELECT 'prerequisite', 'phase1_applied (has_department_access)',
  EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'has_department_access')::text
UNION ALL
SELECT 'organizations', name, id::text FROM public.organizations
ORDER BY 1, 2;
