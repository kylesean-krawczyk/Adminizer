/*
  ROLLBACK for 20261222130000_document_center_hardening.sql (CHG-0009)

  Run by hand only if Document Center uploads, saves or deletes break. Run it
  BEFORE the audit log rollback.

  WARNING: this reopens what the migration closed: anyone in the organization
  can delete any document, and entries with no organization are open to everyone.

  Restores the previous rules and removes the bucket limits. Compare the rules
  with the "policy" rows of your saved snapshot output; if they differ, the
  snapshot is right. The uploaded_by values are lost. No document or file is
  deleted; files uploaded since stay readable.
*/

BEGIN;

DROP POLICY IF EXISTS "Tool resource files readable by org admins" ON storage.objects;
DROP POLICY IF EXISTS "Compliance files readable by org admins" ON storage.objects;

UPDATE storage.buckets SET file_size_limit = NULL, allowed_mime_types = NULL WHERE id = 'documents';

DROP POLICY IF EXISTS "Org members can view their document files" ON storage.objects;
CREATE POLICY "Org members can view their document files"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documents' AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name));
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
  USING (bucket_id = 'documents' AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name))
  WITH CHECK (bucket_id = 'documents');
DROP POLICY IF EXISTS "Org members can delete their document files" ON storage.objects;
CREATE POLICY "Org members can delete their document files"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'documents' AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name));
DROP FUNCTION IF EXISTS public.can_delete_document_file(text);

DROP POLICY IF EXISTS "Users can view documents in their organization" ON public.documents;
CREATE POLICY "Users can view documents in their organization"
  ON public.documents FOR SELECT TO authenticated
  USING (organization_id IN (SELECT user_profiles.organization_id FROM public.user_profiles WHERE user_profiles.id = auth.uid() AND user_profiles.is_active = true) OR organization_id IS NULL);
DROP POLICY IF EXISTS "Users can insert documents in their organization" ON public.documents;
CREATE POLICY "Users can insert documents in their organization"
  ON public.documents FOR INSERT TO authenticated
  WITH CHECK (organization_id IN (SELECT user_profiles.organization_id FROM public.user_profiles WHERE user_profiles.id = auth.uid() AND user_profiles.is_active = true) OR organization_id IS NULL);
DROP POLICY IF EXISTS "Users can update documents in their organization" ON public.documents;
CREATE POLICY "Users can update documents in their organization"
  ON public.documents FOR UPDATE TO authenticated
  USING (organization_id IN (SELECT user_profiles.organization_id FROM public.user_profiles WHERE user_profiles.id = auth.uid() AND user_profiles.is_active = true) OR organization_id IS NULL);
DROP POLICY IF EXISTS "Users can delete documents in their organization" ON public.documents;
CREATE POLICY "Users can delete documents in their organization"
  ON public.documents FOR DELETE TO authenticated
  USING (organization_id IN (SELECT user_profiles.organization_id FROM public.user_profiles WHERE user_profiles.id = auth.uid() AND user_profiles.is_active = true) OR organization_id IS NULL);

DROP TRIGGER IF EXISTS guard_document_row ON public.documents;
DROP FUNCTION IF EXISTS public.guard_document_row();
DROP INDEX IF EXISTS public.documents_file_path_key;
ALTER TABLE public.documents DROP COLUMN IF EXISTS uploaded_by;

COMMIT;

/*
  Check after rollback (expect 1 row: false, 4):
  select exists (select 1 from information_schema.columns where table_schema = 'public'
                 and table_name = 'documents' and column_name = 'uploaded_by') as uploader_column,
         (select count(*) from pg_policies where schemaname = 'public' and tablename = 'documents'
          and policyname like 'Users can % documents in their organization') as rules;
*/
