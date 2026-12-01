/*
  PRE-APPLY SNAPSHOT for 20261130120000_secure_documents_storage.sql

  Run BEFORE applying, in each database. Read-only. Save the whole output.

  The 'files_without_record' row counts files in the bucket that have no
  matching document record. Those files become unreadable (except through the
  service role) after the migration. If it is above 0, tell Claude before
  applying.
*/

SELECT 'bucket' AS kind, id AS name, format('public=%s', public) AS detail
FROM storage.buckets WHERE id = 'documents'

UNION ALL
SELECT 'precheck', 'files_in_bucket', count(*)::text
FROM storage.objects WHERE bucket_id = 'documents'

UNION ALL
SELECT 'precheck', 'files_without_record', count(*)::text
FROM storage.objects o
WHERE o.bucket_id = 'documents'
  AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = o.name)

UNION ALL
SELECT 'policy', policyname,
  format(
    'CREATE POLICY %I ON storage.objects AS %s FOR %s TO %s%s%s;',
    policyname, permissive, cmd, array_to_string(roles, ', '),
    COALESCE(' USING (' || qual || ')', ''),
    COALESCE(' WITH CHECK (' || with_check || ')', '')
  )
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'

ORDER BY 1, 2;
