-- Mark one revenue entry verified (Arthur, 7 Dec 2026).
--
-- Entry 6aa78a4f-8c81-416a-b637-f554756ef863 is the UGX 50,000 agent
-- subscription recorded against MTN MoMo Pay ref 45659457213, period
-- 6 Dec 2026 to 5 Jan 2027. Arthur confirmed the payment. Pay link
-- MKPRTAWT was already marked paid at 2026-12-06 18:10 Europe/London.
-- This migration only fills the verification columns on that one
-- ledger row. No other payment, pay link or listing is changed.
--
-- Copies the King desk verify action (POST /revenue/entries/:id/verify
-- in routes/admin.js): verified_status = 'verified', verified_by =
-- the actor id, verified_at = now(), verification_source = 'manual',
-- and an appended note. The actor is the King / super_admin account
-- (info@makaug.com), which already recorded this entry. verified_at
-- uses now() as the app does; the 6 Dec 18:10 Europe/London paid time
-- is recorded in the note.
--
-- Backup: migration_279_verify_doreen_payment_backup.
-- Rollback: scripts/rollback-279-verify-doreen-payment.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_279_verify_doreen_payment_backup (
  entry_id uuid PRIMARY KEY,
  before_row jsonb NOT NULL,
  after_row jsonb,
  applied_at timestamptz NOT NULL,
  rolled_back_at timestamptz
);

DO $verify$
DECLARE
  v_applied timestamptz := clock_timestamp();
  v_actor text;
  v_backed_up int := 0;
  v_updated int := 0;
  v_entry_id uuid := '6aa78a4f-8c81-416a-b637-f554756ef863';
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'verify_doreen_payment_279 skipped country_not_ug';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM migration_279_verify_doreen_payment_backup) THEN
    RAISE NOTICE 'verify_doreen_payment_279 skipped already_recorded';
    RETURN;
  END IF;

  SELECT u.id::text INTO v_actor
    FROM users u
   WHERE lower(u.email) = 'info@makaug.com'
     AND u.role = 'super_admin'
   LIMIT 1;

  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'verify_doreen_payment_279 missing_king_account';
  END IF;

  INSERT INTO migration_279_verify_doreen_payment_backup (
    entry_id, before_row, applied_at
  )
  SELECT e.id, to_jsonb(e), v_applied
    FROM revenue_entries e
   WHERE e.id = v_entry_id
     AND e.verified_at IS NULL
     AND e.voided_at IS NULL
     AND e.kind = 'agent_subscription'
     AND e.amount_ugx = 50000
     AND e.reference = '45659457213';

  GET DIAGNOSTICS v_backed_up = ROW_COUNT;

  UPDATE revenue_entries
     SET verified_status = 'verified',
         verified_by = v_actor,
         verified_at = now(),
         verification_source = 'manual',
         note = CONCAT_WS(
           ' · ',
           note,
           'Verified by Arthur. Pay link MKPRTAWT was marked paid at 2026-12-06 18:10 Europe/London.'
         )
   WHERE id = v_entry_id
     AND verified_at IS NULL
     AND voided_at IS NULL
     AND kind = 'agent_subscription'
     AND amount_ugx = 50000
     AND reference = '45659457213';

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_backed_up IS DISTINCT FROM 1 OR v_updated IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'verify_doreen_payment_279 unexpected_count backup % update % (expected 1)',
      v_backed_up, v_updated;
  END IF;

  UPDATE migration_279_verify_doreen_payment_backup b
     SET after_row = to_jsonb(e)
    FROM revenue_entries e
   WHERE e.id = b.entry_id
     AND b.entry_id = v_entry_id;

  RAISE NOTICE 'verify_doreen_payment_279 verified %', v_updated;
END;
$verify$;
