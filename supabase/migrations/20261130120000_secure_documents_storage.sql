/*
  # Secure the `documents` storage bucket

  Production state (2026-11-30):
  - Bucket `documents` was PUBLIC: any file could be downloaded without
    signing in by anyone holding its public URL.
  - Its four storage.objects policies only checked bucket_id, so any signed-in
    user in any organization could list, download, overwrite and delete every
    document file.

  File paths are `documents/<random>.<ext>` (no organization prefix), so file
  access is tied to the document record instead: a user can read, replace or
  delete a file only if they can see the public.documents row whose file_path
  matches. That row is itself scoped to the user's organization by
  20261125180000_restrict_documents_to_organization (apply that first).

  1. Make the bucket private. The app reads files through signed URLs
     (DocumentViewer) and authenticated downloads, which keep working.
  2. Replace the four policies:
     - SELECT / UPDATE / DELETE: only files whose document row the user can see.
     - INSERT: active members of an organization, under the documents/ folder
       (the file is uploaded before its document row is created).

  Safe to re-run. Rollback: supabase/rollbacks/20261130120000_secure_documents_storage.rollback.sql
*/

BEGIN;

UPDATE storage.buckets SET public = false WHERE id = 'documents';

DROP POLICY IF EXISTS "Authenticated users can view documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete documents" ON storage.objects;

DROP POLICY IF EXISTS "Org members can view their document files" ON storage.objects;
CREATE POLICY "Org members can view their document files"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name)
  );

DROP POLICY IF EXISTS "Org members can upload document files" ON storage.objects;
CREATE POLICY "Org members can upload document files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = 'documents'
    AND public.get_user_organization_id() IS NOT NULL
    AND COALESCE(public.is_user_active(), false)
  );

DROP POLICY IF EXISTS "Org members can update their document files" ON storage.objects;
CREATE POLICY "Org members can update their document files"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'documents'
    AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name)
  )
  WITH CHECK (bucket_id = 'documents');

DROP POLICY IF EXISTS "Org members can delete their document files" ON storage.objects;
CREATE POLICY "Org members can delete their document files"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'documents'
    AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name)
  );

COMMIT;

/*
  Verification (run separately after applying):

  -- Expect public = false
  select id, public from storage.buckets where id = 'documents';

  -- Expect exactly the 4 "Org members ..." policies for the documents bucket
  select policyname, cmd from pg_policies
  where schemaname = 'storage' and tablename = 'objects' order by policyname;

  If the UPDATE on storage.buckets is refused in your project, switch the
  bucket to private in Storage -> documents -> Edit bucket instead.
*/
