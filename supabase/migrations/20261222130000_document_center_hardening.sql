/*
  # Document Center hardening (Phase 6, CHG-0009)

  Only the uploader and admins can delete a Document Center document; the
  "no organization" loophole is closed; uploads are limited by size and type.

  1. documents.uploaded_by: who uploaded it. The database fills it in; the app
     cannot choose or change it. Existing rows stay empty (admins delete those).
  2. guard_document_row trigger (app users only): sets uploaded_by on insert,
     and refuses later changes to uploaded_by, organization_id and file_path.
     Without this, someone could point their own row at another file, or claim
     another person's document, and then delete it.
     documents.file_path becomes unique for the same reason.
  3. documents rules: own organization and an active account, always. Delete:
     uploader or admin.
  4. Storage rules for the `documents` bucket. New files go to
     documents/<organization>/<uploader>/<file>. The old flat path
     documents/<file> still works, so the app version that is live when this
     runs keeps working.
     Deleting removes the list entry first and the file second, so the file
     rules cannot depend on the entry alone: admins may also reach files in
     their organization's folder, and uploaders files in their own folder.
  5. `documents` bucket: 25 MB and an allowed-types list. Existing files are
     not touched.
  6. `tool-resources` and `compliance-documents`: admins may read files in
     their own organization's folder. Supabase only deletes a file the person
     can also read; the old read rule needed the list entry, which is removed
     first, so removing a how-to resource left its file behind.

  Data changed: none in existing rows.
  Requires 20261222120000_audit_log.sql. Safe to re-run.
  Snapshot / rollback: supabase/rollbacks/20261222130000_document_center_hardening.*.sql
*/

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Uploader, unique file path
-- ---------------------------------------------------------------------------

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS uploaded_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.documents.uploaded_by IS
  'Who uploaded the document. Set by guard_document_row(); empty for documents from before CHG-0009.';

-- Stops here (and changes nothing) if two entries share a file; the snapshot counts them.
CREATE UNIQUE INDEX IF NOT EXISTS documents_file_path_key ON public.documents (file_path);

-- ---------------------------------------------------------------------------
-- 2. Guard
-- ---------------------------------------------------------------------------

-- SECURITY INVOKER so current_user tells app users from migrations and server jobs.
CREATE OR REPLACE FUNCTION public.guard_document_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.uploaded_by := auth.uid();
    -- documents/<file> (older app version) or documents/<own organization>/<self>/<file>
    IF NEW.file_path !~ '^documents/[^/]+$'
       AND NEW.file_path NOT LIKE 'documents/' || public.get_user_organization_id()::text || '/' || auth.uid()::text || '/%' THEN
      RAISE EXCEPTION 'The file must be in your own upload folder' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.file_path IS DISTINCT FROM OLD.file_path THEN
    RAISE EXCEPTION 'The uploader, organization and file of a document cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_document_row ON public.documents;
CREATE TRIGGER guard_document_row
  BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.guard_document_row();

-- ---------------------------------------------------------------------------
-- 3. documents rules
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can view documents in their organization" ON public.documents;
CREATE POLICY "Users can view documents in their organization"
  ON public.documents FOR SELECT TO authenticated
  USING (organization_id = public.get_user_organization_id() AND public.is_user_active());

DROP POLICY IF EXISTS "Users can insert documents in their organization" ON public.documents;
CREATE POLICY "Users can insert documents in their organization"
  ON public.documents FOR INSERT TO authenticated
  WITH CHECK (organization_id = public.get_user_organization_id() AND public.is_user_active());

DROP POLICY IF EXISTS "Users can update documents in their organization" ON public.documents;
CREATE POLICY "Users can update documents in their organization"
  ON public.documents FOR UPDATE TO authenticated
  USING (organization_id = public.get_user_organization_id() AND public.is_user_active())
  WITH CHECK (organization_id = public.get_user_organization_id() AND public.is_user_active());

DROP POLICY IF EXISTS "Users can delete documents in their organization" ON public.documents;
CREATE POLICY "Users can delete documents in their organization"
  ON public.documents FOR DELETE TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND public.is_user_active()
    AND (uploaded_by = auth.uid() OR COALESCE(public.user_is_admin(), false))
  );

-- ---------------------------------------------------------------------------
-- 4. Files in the documents bucket
-- ---------------------------------------------------------------------------

-- May the signed-in user delete this file? Works with or without its list entry.
CREATE OR REPLACE FUNCTION public.can_delete_document_file(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_user_active() AND (
    (
      split_part(p_name, '/', 1) = 'documents'
      AND split_part(p_name, '/', 2) = public.get_user_organization_id()::text
      AND (split_part(p_name, '/', 3) = auth.uid()::text OR COALESCE(public.user_is_admin(), false))
    )
    OR EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.file_path = p_name
        AND d.organization_id = public.get_user_organization_id()
        AND (d.uploaded_by = auth.uid() OR COALESCE(public.user_is_admin(), false))
    )
  );
$$;
REVOKE ALL ON FUNCTION public.can_delete_document_file(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_delete_document_file(text) TO authenticated;

DROP POLICY IF EXISTS "Org members can view their document files" ON storage.objects;
CREATE POLICY "Org members can view their document files"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents'
    AND (
      EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name)
      OR public.can_delete_document_file(name)
    )
  );

DROP POLICY IF EXISTS "Org members can upload document files" ON storage.objects;
CREATE POLICY "Org members can upload document files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND public.get_user_organization_id() IS NOT NULL
    AND public.is_user_active()
    AND (
      name ~ '^documents/[^/]+$'
      OR name LIKE 'documents/' || public.get_user_organization_id()::text || '/' || auth.uid()::text || '/%'
    )
  );

DROP POLICY IF EXISTS "Org members can update their document files" ON storage.objects;
CREATE POLICY "Org members can update their document files"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'documents'
    AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name)
  )
  WITH CHECK (
    bucket_id = 'documents'
    AND EXISTS (SELECT 1 FROM public.documents d WHERE d.file_path = storage.objects.name)
  );

DROP POLICY IF EXISTS "Org members can delete their document files" ON storage.objects;
CREATE POLICY "Org members can delete their document files"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'documents' AND public.can_delete_document_file(name));

-- ---------------------------------------------------------------------------
-- 5. Bucket limits
-- ---------------------------------------------------------------------------

UPDATE storage.buckets
SET public = false,
    file_size_limit = 26214400,  -- 25 MB
    allowed_mime_types = ARRAY[
      'application/pdf', 'image/png', 'image/jpeg', 'image/gif',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv', 'text/plain'
    ]
WHERE id = 'documents';

-- ---------------------------------------------------------------------------
-- 6. Admins can read (and so delete) files in their organization's folder
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Tool resource files readable by org admins" ON storage.objects;
CREATE POLICY "Tool resource files readable by org admins"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'tool-resources'
    AND (storage.foldername(name))[1] = public.get_user_organization_id()::text
    AND COALESCE(public.user_is_admin(), false)
  );

DROP POLICY IF EXISTS "Compliance files readable by org admins" ON storage.objects;
CREATE POLICY "Compliance files readable by org admins"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'compliance-documents'
    AND (storage.foldername(name))[1] = public.get_user_organization_id()::text
    AND COALESCE(public.user_is_admin(), false)
  );

COMMIT;

/*
  Verification (run each query on its own; the editor shows only the last result):

  -- 1. Bucket (expect 1 row: false, 26214400, 10)
  select public, file_size_limit, cardinality(allowed_mime_types) as types
  from storage.buckets where id = 'documents';

  -- 2. documents rules (expect the 4 "Users can ... documents in their
  --    organization" rows, and none whose rule mentions "IS NULL")
  select policyname, cmd, qual, with_check from pg_policies
  where schemaname = 'public' and tablename = 'documents' order by policyname;

  -- 3. File rules (expect 6 rows: 4 "Org members ...", 2 "... readable by org admins")
  select policyname, cmd from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and (policyname like 'Org members can%' or policyname like '%readable by org admins')
  order by policyname;

  -- 4. Uploader column and guard (expect 1 row: true, true)
  select exists (select 1 from information_schema.columns where table_schema = 'public'
                 and table_name = 'documents' and column_name = 'uploaded_by') as uploader_column,
         exists (select 1 from pg_trigger where tgname = 'guard_document_row') as guard;
*/
