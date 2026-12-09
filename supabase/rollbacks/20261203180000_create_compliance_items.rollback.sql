/*
  ROLLBACK for 20261203180000_create_compliance_items.sql

  Not a migration: run manually in the Supabase SQL editor.

  WARNING: deletes every compliance item and every document record.
  Uploaded FILES are not deleted by SQL: first empty the
  `compliance-documents` bucket in Storage (download anything you need),
  otherwise step 3 fails and nothing is rolled back.

  Also revert the Phase 3 app deploy.
*/

BEGIN;

-- 1. Storage policies
DROP POLICY IF EXISTS "Compliance files readable with their item" ON storage.objects;
DROP POLICY IF EXISTS "Compliance files uploadable by item editors" ON storage.objects;
DROP POLICY IF EXISTS "Compliance files deletable by admins" ON storage.objects;

-- 2. View, tables, functions, types
DROP VIEW IF EXISTS public.compliance_items_with_status;
DROP TABLE IF EXISTS public.compliance_documents;
DROP TABLE IF EXISTS public.compliance_items;
DROP FUNCTION IF EXISTS public.validate_compliance_item();
DROP FUNCTION IF EXISTS public.tool_belongs_to_organization(uuid, uuid);
DROP FUNCTION IF EXISTS public.can_edit_compliance_item(uuid);
DROP FUNCTION IF EXISTS public.can_view_compliance_item(uuid);
DROP FUNCTION IF EXISTS public.user_can_access_department(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.compliance_timezone();
DROP FUNCTION IF EXISTS public.compliance_due_soon_days();
DROP TYPE IF EXISTS public.compliance_recurrence;
DROP TYPE IF EXISTS public.compliance_item_type;

-- 3. Bucket (fails if it still holds files; empty it in Storage first)
DELETE FROM storage.buckets WHERE id = 'compliance-documents';

COMMIT;
