/*
  ROLLBACK for 20261217120000_status_cards.sql

  Not a migration: run manually in the Supabase SQL editor.

  What it removes:
    - every how-to resource record (tool_resources);
    - the "Arizona Corporation Commission" tool rows (items linked to them,
      normally only "Annual Arizona report", become unlinked automatically);
    - the external_status / external_status_checked_on values on compliance
      items (the standing someone recorded on the Arizona card);
    - the tool-resources bucket.
  Compliance items themselves, their dates, owners and documents are kept.

  Uploaded PDFs are not deleted by SQL: first empty the `tool-resources`
  bucket in Storage (download anything you need). If files remain, step 4
  fails and nothing is rolled back.

  Also revert the Phase 5 app deploy.
*/

BEGIN;

-- 1. Storage policies
DROP POLICY IF EXISTS "Tool resource files readable with their tool" ON storage.objects;
DROP POLICY IF EXISTS "Tool resource files uploadable by admins" ON storage.objects;
DROP POLICY IF EXISTS "Tool resource files deletable by admins" ON storage.objects;

-- 2. Resources table and helper
DROP TABLE IF EXISTS public.tool_resources;
DROP FUNCTION IF EXISTS public.can_view_registry_tool(uuid);

-- 3. Arizona tool (linked items are unlinked by ON DELETE SET NULL)
DELETE FROM public.tool_registry
WHERE department_id = 'legal' AND lower(name) = 'arizona corporation commission';

-- 4. Bucket (fails if it still holds files; empty it in Storage first)
DELETE FROM storage.buckets WHERE id = 'tool-resources';

-- 5. Columns, then the view exactly as 20261203180000 created it
DROP VIEW IF EXISTS public.compliance_items_with_status;
ALTER TABLE public.compliance_items DROP CONSTRAINT IF EXISTS compliance_items_external_status_value;
ALTER TABLE public.compliance_items
  DROP COLUMN IF EXISTS external_status,
  DROP COLUMN IF EXISTS external_status_checked_on;

CREATE VIEW public.compliance_items_with_status
WITH (security_invoker = true)
AS
SELECT
  i.*,
  d.due_date,
  CASE WHEN d.due_date IS NULL THEN NULL ELSE d.due_date - d.today END AS days_until_due,
  CASE
    WHEN d.due_date IS NULL THEN 'no_expiration'
    WHEN d.due_date < d.today THEN 'overdue'
    WHEN d.due_date <= d.today + public.compliance_due_soon_days() THEN 'due_soon'
    ELSE 'current'
  END AS status,
  (i.owner_user_id IS NULL OR i.backup_owner_user_id IS NULL) AS needs_owner,
  (d.due_date IS NULL AND NOT i.does_not_expire) AS needs_date
FROM public.compliance_items i
CROSS JOIN LATERAL (
  SELECT
    LEAST(i.expiration_date, i.next_due_date) AS due_date,
    (now() AT TIME ZONE public.compliance_timezone())::date AS today
) d;

COMMENT ON VIEW public.compliance_items_with_status IS
  'compliance_items plus derived due_date, days_until_due, status (current | due_soon | overdue | no_expiration), needs_owner, needs_date.';
REVOKE ALL ON public.compliance_items_with_status FROM anon;
GRANT SELECT ON public.compliance_items_with_status TO authenticated;

COMMIT;

/*
  Check after rollback (expect: false, false, 0, 0 columns):
  select to_regclass('public.tool_resources') is not null as table_exists,
         exists (select 1 from storage.buckets where id = 'tool-resources') as bucket_exists,
         (select count(*) from tool_registry where lower(name) = 'arizona corporation commission') as az_tools,
         (select count(*) from information_schema.columns
          where table_name = 'compliance_items' and column_name like 'external_status%') as columns;
*/
