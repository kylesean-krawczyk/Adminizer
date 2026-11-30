/*
  ROLLBACK for 20261130120000_secure_documents_storage.sql

  Not a migration: run manually in the Supabase SQL editor only if document
  files stop opening, uploading or deleting after the fix.

  WARNING: this reopens the hole (files downloadable without signing in, and
  every signed-in user can read, overwrite and delete every file). Prefer a
  targeted fix-forward.

  Restores the bucket and the four policies exactly as they were on
  production (2026-11-30). Compare with your saved snapshot output.
*/

BEGIN;

DROP POLICY IF EXISTS "Org members can view their document files" ON storage.objects;
DROP POLICY IF EXISTS "Org members can upload document files" ON storage.objects;
DROP POLICY IF EXISTS "Org members can update their document files" ON storage.objects;
DROP POLICY IF EXISTS "Org members can delete their document files" ON storage.objects;

CREATE POLICY "Authenticated users can view documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documents');
CREATE POLICY "Authenticated users can upload documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'documents');
CREATE POLICY "Authenticated users can update documents"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'documents');
CREATE POLICY "Authenticated users can delete documents"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'documents');

UPDATE storage.buckets SET public = true WHERE id = 'documents';

COMMIT;
