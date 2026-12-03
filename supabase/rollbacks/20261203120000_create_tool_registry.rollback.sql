/*
  ROLLBACK for 20261203120000_create_tool_registry.sql

  Not a migration: run manually in the Supabase SQL editor.

  WARNING: deletes every tool in the registry, including ones admins added
  after the migration. Export them first if they should be kept:
    select * from tool_registry;

  Also revert the Phase 2 app deploy. The Phase 2 app treats a missing
  tool_registry table as "no registry tools"; the hard-coded E-Verify card
  only comes back with the previous app version.
*/

BEGIN;

DROP TABLE IF EXISTS public.tool_registry;
DROP TYPE IF EXISTS public.tool_integration_type;

COMMIT;
