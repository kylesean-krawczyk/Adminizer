/*
  PRE-APPLY SNAPSHOT for 20261222130000_document_center_hardening.sql (CHG-0009)

  Read-only, one query. Run it before the migration in each database and save
  the whole output: it is the backup record.

  Check before going on:
    rows_without_organization  must be 0
    shared_file_paths          must be 0 (two entries pointing at one file)
  If either is above 0, stop and paste the output to Claude.

  policy rows hold the exact rules that are about to be replaced.
  orphan_file rows are files with no list entry (names only; nothing is deleted).
*/

SELECT 'precheck' AS kind, 'rows_without_organization' AS name, count(*)::text AS value
FROM public.documents WHERE organization_id IS NULL
UNION ALL
SELECT 'precheck', 'shared_file_paths', count(*)::text
FROM (SELECT file_path FROM public.documents GROUP BY file_path HAVING count(*) > 1) x
UNION ALL
SELECT 'precheck', 'entries_whose_file_is_missing', count(*)::text
FROM public.documents d
WHERE NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'documents' AND o.name = d.file_path)
UNION ALL
SELECT 'bucket', b.id,
       'public=' || b.public || ', limit=' || COALESCE(b.file_size_limit::text, 'none')
       || ', types=' || COALESCE(array_to_string(b.allowed_mime_types, ' '), 'any')
FROM storage.buckets b WHERE b.id IN ('documents', 'tool-resources', 'compliance-documents')
UNION ALL
SELECT 'policy', p.schemaname || '.' || p.tablename || ': ' || p.policyname,
       format('CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s;',
              p.policyname, p.schemaname, p.tablename, p.permissive, p.cmd, array_to_string(p.roles, ', '),
              COALESCE(' USING (' || p.qual || ')', ''), COALESCE(' WITH CHECK (' || p.with_check || ')', ''))
FROM pg_policies p
WHERE (p.schemaname = 'public' AND p.tablename = 'documents')
   OR (p.schemaname = 'storage' AND p.tablename = 'objects')
UNION ALL
SELECT 'orphan_file', o.bucket_id || ': ' || o.name, COALESCE(o.metadata->>'mimetype', '(no type)')
FROM storage.objects o
WHERE (o.bucket_id = 'documents' AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = o.name))
   OR (o.bucket_id = 'tool-resources' AND NOT EXISTS (SELECT 1 FROM public.tool_resources r WHERE r.file_path = o.name))
   OR (o.bucket_id = 'compliance-documents' AND NOT EXISTS (SELECT 1 FROM public.compliance_documents c WHERE c.file_path = o.name))
ORDER BY 1, 2;
