/*
  PRE-APPLY SNAPSHOT for 20261209120000_create_notification_log.sql

  Run BEFORE applying, in each database. Read-only. Save the whole output:
  it is the record of the database's state before this change.
  Expect every "exists" row to say false and the prerequisite to say true.
*/

SELECT 'exists' AS kind, 'table notification_log' AS name,
  (to_regclass('public.notification_log') IS NOT NULL)::text AS detail
UNION ALL
SELECT 'exists', 'table user_notifications', (to_regclass('public.user_notifications') IS NOT NULL)::text
UNION ALL
SELECT 'exists', 'function claim_compliance_notification',
  EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'claim_compliance_notification')::text
UNION ALL
SELECT 'prerequisite', 'phase3 compliance_items', (to_regclass('public.compliance_items') IS NOT NULL)::text
UNION ALL
SELECT 'items with a due date', o.name, count(i.id)::text
FROM public.organizations o
LEFT JOIN public.compliance_items i
  ON i.organization_id = o.id AND LEAST(i.expiration_date, i.next_due_date) IS NOT NULL
GROUP BY o.name
ORDER BY 1, 2;
