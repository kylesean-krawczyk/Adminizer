/*
  ROLLBACK for 20261222120000_audit_log.sql (CHG-0009)

  Removes the audit triggers, their functions and the audit_log table.
  The log lines recorded since the migration are deleted with the table; if
  you want to keep them, first run
    select * from public.audit_log order by created_at;
  and download the result.

  If 20261222130000_document_center_hardening.sql was applied, roll it back
  first. The new column documents.file_replaced_at is removed too. No other
  table or row is touched.
*/

BEGIN;

DROP TRIGGER IF EXISTS audit_compliance_documents ON public.compliance_documents;
DROP TRIGGER IF EXISTS audit_documents ON public.documents;
DROP TRIGGER IF EXISTS audit_tool_resources ON public.tool_resources;
DROP TRIGGER IF EXISTS audit_compliance_items ON public.compliance_items;
DROP TRIGGER IF EXISTS audit_tool_registry ON public.tool_registry;
DROP TRIGGER IF EXISTS audit_user_department_access ON public.user_department_access;
DROP TRIGGER IF EXISTS audit_user_profiles ON public.user_profiles;

DROP FUNCTION IF EXISTS public.audit_compliance_documents();
DROP FUNCTION IF EXISTS public.audit_documents();
DROP FUNCTION IF EXISTS public.audit_tool_resources();
DROP FUNCTION IF EXISTS public.audit_compliance_items();
DROP FUNCTION IF EXISTS public.audit_tool_registry();
DROP FUNCTION IF EXISTS public.audit_user_department_access();
DROP FUNCTION IF EXISTS public.audit_user_profiles();
DROP FUNCTION IF EXISTS public.write_audit_log(uuid, text, text, uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.audit_person_label(uuid);

DROP TABLE IF EXISTS public.audit_log;
ALTER TABLE public.documents DROP COLUMN IF EXISTS file_replaced_at;
-- user_is_admin() stays: the migration did not change it, and many rules use it.

COMMIT;

/*
  Check after rollback (expect 1 row: false, 0):
  select to_regclass('public.audit_log') is not null as table_exists,
         (select count(*) from information_schema.triggers
          where trigger_schema = 'public' and trigger_name like 'audit_%') as audit_triggers;
*/
