-- Seed for 20261210120000_block_removed_users.test.sql (CHG-0004).
-- For a LOCAL test database only (fake people, Supabase auth stubbed). Never run on dev or production.
-- Run BEFORE the migration, so the migration's backfill (locking people who
-- are already inactive) can be tested.
\set ON_ERROR_STOP 1

INSERT INTO auth.users (id, email, banned_until) VALUES
  ('00000000-0000-0000-0000-00000000a001', 'admin@test.local', NULL),
  ('00000000-0000-0000-0000-00000000a002', 'member@test.local', NULL),
  ('00000000-0000-0000-0000-00000000a003', 'member2@test.local', NULL),
  ('00000000-0000-0000-0000-00000000a004', 'super@test.local', NULL),
  ('00000000-0000-0000-0000-00000000a005', 'stranger@test.local', NULL),
  ('00000000-0000-0000-0000-00000000a006', 'deleted-before@test.local', NULL),
  ('00000000-0000-0000-0000-00000000a007', 'already-banned@test.local', '2030-01-01 00:00:00+00'),
  ('00000000-0000-0000-0000-00000000a008', 'other-stranger@test.local', NULL);

INSERT INTO organizations (id, name) VALUES ('44444444-0000-0000-0000-000000000001', 'Test Church');

INSERT INTO user_profiles (id, email, role, organization_id, is_active, is_super_admin) VALUES
  ('00000000-0000-0000-0000-00000000a001', 'admin@test.local', 'master_admin', '44444444-0000-0000-0000-000000000001', true, false),
  ('00000000-0000-0000-0000-00000000a002', 'member@test.local', 'user', '44444444-0000-0000-0000-000000000001', true, false),
  ('00000000-0000-0000-0000-00000000a003', 'member2@test.local', 'user', '44444444-0000-0000-0000-000000000001', true, false),
  ('00000000-0000-0000-0000-00000000a004', 'super@test.local', 'user', NULL, true, true),
  ('00000000-0000-0000-0000-00000000a005', 'stranger@test.local', 'user', NULL, true, false),
  ('00000000-0000-0000-0000-00000000a006', 'deleted+a006@deleted.adminizer.local', 'user', NULL, false, false),
  ('00000000-0000-0000-0000-00000000a007', 'already-banned@test.local', 'user', '44444444-0000-0000-0000-000000000001', false, false),
  ('00000000-0000-0000-0000-00000000a008', 'other-stranger@test.local', 'user', NULL, true, false)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, organization_id = EXCLUDED.organization_id,
  is_active = EXCLUDED.is_active, is_super_admin = EXCLUDED.is_super_admin;

-- Everyone has a live session before the change
INSERT INTO auth.sessions (user_id) SELECT id FROM auth.users WHERE email LIKE '%@test.local';
