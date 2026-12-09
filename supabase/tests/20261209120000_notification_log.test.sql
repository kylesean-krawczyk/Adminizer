-- Database tests for 20261209120000_create_notification_log.sql (CHG-0002).
-- For a LOCAL test database only (fake people, Supabase roles stubbed). Never run on dev or production.
-- Expects Phases 1-3 and this migration applied. Prints 30 checks, all PASS.
\set ON_ERROR_STOP 1
\pset pager off
-- Fake people (no real data)
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner@test.local'),
  ('00000000-0000-0000-0000-0000000000b2', 'backup@test.local'),
  ('00000000-0000-0000-0000-0000000000b3', 'member@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'other.admin@test.local');
INSERT INTO organizations (id, name) VALUES
  ('11111111-0000-0000-0000-000000000001', 'Test Church'),
  ('22222222-0000-0000-0000-000000000002', 'Other Org');
INSERT INTO user_profiles (id, email, role, organization_id, is_active) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.local', 'master_admin', '11111111-0000-0000-0000-000000000001', true),
  ('00000000-0000-0000-0000-0000000000b1', 'owner@test.local', 'user', '11111111-0000-0000-0000-000000000001', true),
  ('00000000-0000-0000-0000-0000000000b2', 'backup@test.local', 'user', '11111111-0000-0000-0000-000000000001', true),
  ('00000000-0000-0000-0000-0000000000b3', 'member@test.local', 'user', '11111111-0000-0000-0000-000000000001', true),
  ('00000000-0000-0000-0000-0000000000c1', 'other.admin@test.local', 'master_admin', '22222222-0000-0000-0000-000000000002', true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, organization_id = EXCLUDED.organization_id, is_active = true;
INSERT INTO user_department_access (organization_id, user_id, department_id) VALUES
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'legal'),
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2', 'legal'),
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b3', 'legal');

INSERT INTO compliance_items (id, organization_id, title, department_id, expiration_date, owner_user_id, backup_owner_user_id)
VALUES ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'Test policy', 'legal',
        '2027-03-15', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');

CREATE TEMP TABLE results (n serial, check_name text, passed boolean);
GRANT ALL ON results TO PUBLIC;
GRANT ALL ON SEQUENCE results_n_seq TO PUBLIC;

-- Helper: claim as the server
CREATE FUNCTION pg_temp.claim(p_key text, p_due date, p_dry boolean, p_channel text DEFAULT 'email') RETURNS uuid
LANGUAGE sql AS $$
  SELECT public.claim_compliance_notification(
    '11111111-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', 'Test policy',
    '00000000-0000-0000-0000-0000000000b1', 'owner@test.local', p_key, p_channel, p_due, p_dry) $$;

SET ROLE service_role;
-- P1 exactly once: first claim reserves, second refuses
INSERT INTO results (check_name, passed) SELECT 'P1a first claim reserves', pg_temp.claim('d30', '2027-03-15', false) IS NOT NULL;
INSERT INTO results (check_name, passed) SELECT 'P1b same reminder again refused', pg_temp.claim('d30', '2027-03-15', false) IS NULL;
UPDATE notification_log SET status = 'sent' WHERE interval_key = 'd30';
INSERT INTO results (check_name, passed) SELECT 'P1c refused after marked sent', pg_temp.claim('d30', '2027-03-15', false) IS NULL;
INSERT INTO results (check_name, passed) SELECT 'P1d other channel is separate', pg_temp.claim('d30', '2027-03-15', false, 'in_app') IS NOT NULL;
-- P2 failed sends are retried
INSERT INTO results (check_name, passed) SELECT 'P2a reserve d14', pg_temp.claim('d14', '2027-03-15', false) IS NOT NULL;
UPDATE notification_log SET status = 'failed', error = 'Resend 500' WHERE interval_key = 'd14';
INSERT INTO results (check_name, passed) SELECT 'P2b failed reminder can be retried', pg_temp.claim('d14', '2027-03-15', false) IS NOT NULL;
-- P3 a new due date resets the cadence
INSERT INTO results (check_name, passed) SELECT 'P3 same step, new due date, reserves again', pg_temp.claim('d30', '2028-03-15', false) IS NOT NULL;
-- P4 practice mode
INSERT INTO results (check_name, passed) SELECT 'P4a dry run logs d7', pg_temp.claim('d7', '2027-03-15', true) IS NOT NULL;
INSERT INTO results (check_name, passed) SELECT 'P4b dry run same day logs nothing new', pg_temp.claim('d7', '2027-03-15', true) IS NULL;
INSERT INTO results (check_name, passed) SELECT 'P4c dry run row is dry_run', (SELECT bool_and(status = 'dry_run') FROM notification_log WHERE interval_key = 'd7');
INSERT INTO results (check_name, passed) SELECT 'P4d dry run does not block the real send', pg_temp.claim('d7', '2027-03-15', false) IS NOT NULL;
INSERT INTO results (check_name, passed) SELECT 'P4e dry run skips what was already sent', pg_temp.claim('d30', '2027-03-15', true) IS NULL;
-- P5 test sends never block reminders
INSERT INTO notification_log (organization_id, item_id, item_title, recipient_id, interval_key, channel, due_date, status)
VALUES ('11111111-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', 'Test policy',
        '00000000-0000-0000-0000-0000000000b1', 'test', 'email', '2027-03-15', 'test'),
       ('11111111-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', 'Test policy',
        '00000000-0000-0000-0000-0000000000b1', 'test', 'email', '2027-03-15', 'test');
INSERT INTO results (check_name, passed) SELECT 'P5 repeated tests allowed and due step still reserves', pg_temp.claim('due', '2027-03-15', false) IS NOT NULL;
-- P6 a direct duplicate "sent" row is impossible
DO $$ BEGIN
  INSERT INTO notification_log (organization_id, item_id, item_title, recipient_id, interval_key, channel, due_date, status)
  VALUES ('11111111-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', 'Test policy',
          '00000000-0000-0000-0000-0000000000b1', 'd30', 'email', '2027-03-15', 'sent');
  INSERT INTO results (check_name, passed) VALUES ('P6 duplicate sent row rejected by database', false);
EXCEPTION WHEN unique_violation THEN
  INSERT INTO results (check_name, passed) VALUES ('P6 duplicate sent row rejected by database', true);
END $$;
-- P7 bad values rejected
DO $$ BEGIN
  INSERT INTO notification_log (organization_id, item_title, interval_key, channel, status)
  VALUES ('11111111-0000-0000-0000-000000000001', 'x', 'd45', 'email', 'sent');
  INSERT INTO results (check_name, passed) VALUES ('P7 unknown interval rejected', false);
EXCEPTION WHEN check_violation THEN
  INSERT INTO results (check_name, passed) VALUES ('P7 unknown interval rejected', true);
END $$;
-- In-app notifications for the owner and the member
INSERT INTO user_notifications (organization_id, recipient_id, item_id, title, link) VALUES
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', '33333333-0000-0000-0000-000000000001', 'Owner reminder', '/compliance/33333333-0000-0000-0000-000000000001'),
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b3', '33333333-0000-0000-0000-000000000001', 'Member reminder', '/compliance/33333333-0000-0000-0000-000000000001');
DO $$ BEGIN
  INSERT INTO user_notifications (organization_id, recipient_id, title, link)
  VALUES ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'x', 'https://evil.example');
  INSERT INTO results (check_name, passed) VALUES ('P8 links must stay inside Adminizer', false);
EXCEPTION WHEN check_violation THEN
  INSERT INTO results (check_name, passed) VALUES ('P8 links must stay inside Adminizer', true);
END $$;
RESET ROLE;

-- Browser access as the owner (a regular user)
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', false);
INSERT INTO results (check_name, passed) SELECT 'R1 user sees only own in-app notifications', (SELECT array_agg(title) = ARRAY['Owner reminder'] FROM user_notifications);
INSERT INTO results (check_name, passed) SELECT 'R2 non-admin sees no notification log', (SELECT count(*) = 0 FROM notification_log);
UPDATE user_notifications SET read_at = now();
RESET ROLE;
INSERT INTO results (check_name, passed) SELECT 'R3 mark read changed only own row',
  (SELECT count(*) FILTER (WHERE read_at IS NOT NULL) = 1 AND bool_or(title = 'Owner reminder' AND read_at IS NOT NULL) FROM user_notifications);
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', false);
DO $$ BEGIN
  UPDATE user_notifications SET title = 'changed';
  INSERT INTO results (check_name, passed) VALUES ('R4 user cannot change notification text', false);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO results (check_name, passed) VALUES ('R4 user cannot change notification text', true);
END $$;
DO $$ BEGIN
  INSERT INTO user_notifications (organization_id, recipient_id, title) VALUES ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'fake');
  INSERT INTO results (check_name, passed) VALUES ('R5 user cannot create notifications', false);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO results (check_name, passed) VALUES ('R5 user cannot create notifications', true);
END $$;
DO $$ BEGIN
  INSERT INTO notification_log (organization_id, item_title, interval_key, channel, status) VALUES ('11111111-0000-0000-0000-000000000001', 'x', 'd7', 'email', 'sent');
  INSERT INTO results (check_name, passed) VALUES ('R6 user cannot write the log', false);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO results (check_name, passed) VALUES ('R6 user cannot write the log', true);
END $$;
DO $$ BEGIN
  PERFORM public.claim_compliance_notification('11111111-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', 'x',
    '00000000-0000-0000-0000-0000000000b1', 'x', 'd90', 'email', '2027-03-15', false);
  INSERT INTO results (check_name, passed) VALUES ('R7 user cannot reserve reminders', false);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO results (check_name, passed) VALUES ('R7 user cannot reserve reminders', true);
END $$;
-- Admin of the organization sees the log
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', false);
INSERT INTO results (check_name, passed) SELECT 'R8 admin sees the organization''s log', (SELECT count(*) > 0 FROM notification_log);
INSERT INTO results (check_name, passed) SELECT 'R9 admin does not see others'' in-app notifications', (SELECT count(*) = 0 FROM user_notifications);
-- Admin of another organization
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', false);
INSERT INTO results (check_name, passed) SELECT 'R10 other organization''s admin sees no log', (SELECT count(*) = 0 FROM notification_log);
RESET ROLE;
-- Signed out
SET ROLE anon;
DO $$ BEGIN
  PERFORM 1 FROM notification_log;
  INSERT INTO results (check_name, passed) VALUES ('R11 signed-out visitors cannot read the log', false);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO results (check_name, passed) VALUES ('R11 signed-out visitors cannot read the log', true);
END $$;
DO $$ BEGIN
  PERFORM 1 FROM user_notifications;
  INSERT INTO results (check_name, passed) VALUES ('R12 signed-out visitors cannot read notifications', false);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO results (check_name, passed) VALUES ('R12 signed-out visitors cannot read notifications', true);
END $$;
RESET ROLE;

-- Deleting an item keeps its audit trail
DELETE FROM compliance_items WHERE id = '33333333-0000-0000-0000-000000000001';
INSERT INTO results (check_name, passed) SELECT 'A1 log kept after item deleted (item_title kept)',
  (SELECT count(*) > 0 AND bool_and(item_id IS NULL AND item_title = 'Test policy') FROM notification_log);
INSERT INTO results (check_name, passed) SELECT 'A2 in-app notifications removed with the item', (SELECT count(*) = 0 FROM user_notifications);

SELECT n, check_name, CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result FROM results ORDER BY n;
SELECT count(*) FILTER (WHERE passed) AS passed, count(*) FILTER (WHERE NOT passed OR passed IS NULL) AS failed FROM results;
