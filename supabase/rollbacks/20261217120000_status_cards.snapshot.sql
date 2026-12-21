/*
  PRE-APPLY SNAPSHOT for 20261217120000_status_cards.sql

  Run BEFORE applying, in each database. Read-only. Save the whole output:
  it is the backup record for this change.
  Expect every "exists" row to say false and every "prerequisite" row true.
  The "annual report link" rows record what each Annual Arizona report item
  is linked to today (normally nothing), so it can be put back exactly.
*/

SELECT 'exists' AS kind, 'table tool_resources' AS name,
  (to_regclass('public.tool_resources') IS NOT NULL)::text AS detail
UNION ALL
SELECT 'exists', 'bucket tool-resources',
  EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'tool-resources')::text
UNION ALL
SELECT 'exists', 'column compliance_items.external_status',
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'compliance_items' AND column_name = 'external_status')::text
UNION ALL
SELECT 'exists', 'tool "Arizona Corporation Commission" rows',
  (SELECT count(*) FROM public.tool_registry WHERE lower(name) = 'arizona corporation commission')::text
UNION ALL
SELECT 'prerequisite', 'phase2 tool_registry', (to_regclass('public.tool_registry') IS NOT NULL)::text
UNION ALL
SELECT 'prerequisite', 'phase3 compliance_items', (to_regclass('public.compliance_items') IS NOT NULL)::text
UNION ALL
SELECT 'annual report link', o.name || ' / ' || i.id::text,
  COALESCE((SELECT t.name FROM public.tool_registry t WHERE t.id = i.linked_tool_id), 'not linked')
FROM public.compliance_items i
JOIN public.organizations o ON o.id = i.organization_id
WHERE lower(i.title) = 'annual arizona report'
UNION ALL
SELECT 'pci item link', o.name || ' / ' || i.title,
  COALESCE((SELECT t.name FROM public.tool_registry t WHERE t.id = i.linked_tool_id), 'not linked')
FROM public.compliance_items i
JOIN public.organizations o ON o.id = i.organization_id
WHERE lower(i.title) IN ('pci quarterly scan', 'pci annual attestation')
ORDER BY 1, 2;
