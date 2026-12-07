-- 282: approve one pending agent so they show on Payments (Arthur, 7 Dec 2026).
--
-- Arthur asked to approve agent de8c8e7b-a89b-48d3-8b27-49b1c0dd0ba3 so
-- they appear on the Payments calling tab. This copies the King / admin
-- approve-agent status update (PATCH /agents/:id/status in routes/admin.js):
--   status = approved,
--   approved_at = COALESCE(approved_at, now()),
--   approved_by = the King / super_admin account (info@makaug.com),
--   approved_by_name = Arthur Sseruga,
--   paid_awaiting_approval_at = NULL,
--   updated_at = now().
-- A note citing Arthur's approval is written to audit_logs, the same
-- table the admin action uses (admin_agent_status_updated).
--
-- paid_until, fee_exempt, listings and every other agent are left alone.
-- This migration does not provision a user, send a welcome, or send a
-- pay link.
--
-- The row is selected by the agent id, only while still pending, not
-- removed, and not yet approved. The migration aborts unless exactly
-- one row matches. No phone number is stored in this file.
--
-- Backup: migration_282_approve_one_agent_backup
-- Rollback: scripts/rollback-282-approve-one-agent.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_282_approve_one_agent_backup (
  agent_id uuid PRIMARY KEY,
  before_row jsonb NOT NULL,
  after_row jsonb,
  audit_id uuid,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $approve$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_agent_id uuid := 'de8c8e7b-a89b-48d3-8b27-49b1c0dd0ba3';
  v_actor uuid;
  v_actor_name text := 'Arthur Sseruga';
  v_matched int;
  v_updated int;
  v_audit uuid;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'approve_one_agent_282 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_282_approve_one_agent_backup) THEN
    RAISE NOTICE 'approve_one_agent_282 skipped already_recorded';
    RETURN;
  END IF;

  SELECT u.id INTO v_actor
    FROM users u
   WHERE lower(u.email) = 'info@makaug.com'
     AND u.role = 'super_admin'
   LIMIT 1;

  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'migration 282 aborted: missing_king_account';
  END IF;

  SELECT count(*) INTO v_matched
    FROM agents a
   WHERE a.id = v_agent_id
     AND a.status = 'pending'
     AND a.removed_at IS NULL
     AND a.approved_at IS NULL;

  IF v_matched IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'migration 282 aborted: % rows matched, expected 1', COALESCE(v_matched, 0);
  END IF;

  INSERT INTO migration_282_approve_one_agent_backup (agent_id, before_row, applied_at)
  SELECT a.id, to_jsonb(a), v_applied
    FROM agents a
   WHERE a.id = v_agent_id
     AND a.status = 'pending'
     AND a.removed_at IS NULL
     AND a.approved_at IS NULL;

  UPDATE agents
     SET status = 'approved',
         approved_at = COALESCE(approved_at, v_applied),
         approved_by = COALESCE(approved_by, v_actor),
         approved_by_name = COALESCE(approved_by_name, v_actor_name),
         paid_awaiting_approval_at = NULL,
         updated_at = v_applied
   WHERE id = v_agent_id
     AND status = 'pending'
     AND removed_at IS NULL
     AND approved_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'migration 282 aborted: updated % agent rows, expected 1', v_updated;
  END IF;

  INSERT INTO audit_logs (actor_id, action, details)
  VALUES (
    v_actor::text,
    'admin_agent_status_updated',
    jsonb_build_object(
      'agent_id', v_agent_id,
      'status', 'approved',
      'approved_by', v_actor,
      'approved_by_name', v_actor_name,
      'note', 'Approved by Arthur so they show on Payments.',
      'source', 'migration_282'
    )
  )
  RETURNING id INTO v_audit;

  UPDATE migration_282_approve_one_agent_backup b
     SET after_row = to_jsonb(a),
         audit_id = v_audit
    FROM agents a
   WHERE a.id = b.agent_id
     AND b.agent_id = v_agent_id;

  RAISE NOTICE 'approve_one_agent_282 updated %', v_updated;
END
$approve$;
