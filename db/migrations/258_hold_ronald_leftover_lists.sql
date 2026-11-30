-- 258: hold back Ronald's leftover outreach-list rows so this week's list
-- (loaded by migration 257) comes straight after due call-backs.
--
-- Arthur, 30 Nov 2026 07:26 UK: put this week's list_day rows from migration
-- 257 after due call-backs, and hold the old leftover list rows. The calling
-- screen already shows list numbers after call-backs (and own-list numbers),
-- filtered as list_day <= today. Moving leftover accepted rows to a held
-- future list_day (2099-01-01) hides them without deleting anything.
-- Rows this migration 257 already scheduled (Mon 30 Nov–Fri 4 Dec) are left
-- alone.
--
-- The repo is public: this file has no phone numbers and no names. It only
-- updates existing outreach_list_numbers rows for person_key 'ronald'.
--
-- Rollback: scripts/rollback-258-hold-ronald-leftover-lists.sql

SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '120s';

DO $$
BEGIN
  IF to_regclass('public.migration_257_ronald_lists_backup') IS NULL THEN
    RAISE EXCEPTION 'migration 258 needs migration_257_ronald_lists_backup (run 257 first)';
  END IF;
END $$;


CREATE TABLE IF NOT EXISTS migration_258_held_outreach_backup (
  outreach_id UUID PRIMARY KEY,
  person_key TEXT NOT NULL,
  phone_key TEXT,
  old_list_day DATE NOT NULL,
  old_list_source TEXT,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO migration_258_held_outreach_backup (
  outreach_id, person_key, phone_key, old_list_day, old_list_source
)
SELECT o.id, o.person_key, o.phone_key, o.list_day, o.list_source
  FROM outreach_list_numbers o
 WHERE o.person_key = 'ronald'
   AND o.accepted IS TRUE
   AND o.list_day <= DATE '2026-11-30'
   AND o.list_day < DATE '2099-01-01'
   AND o.id NOT IN (
     SELECT COALESCE(b.inserted_outreach_id, b.outreach_id)
       FROM migration_257_ronald_lists_backup b
      WHERE b.applied IN ('list_updated', 'list_inserted')
        AND COALESCE(b.inserted_outreach_id, b.outreach_id) IS NOT NULL
   )
ON CONFLICT (outreach_id) DO NOTHING;

UPDATE outreach_list_numbers o
   SET list_day = DATE '2099-01-01'
  FROM migration_258_held_outreach_backup b
 WHERE o.id = b.outreach_id
   AND o.list_day IS DISTINCT FROM DATE '2099-01-01';

DO $$
DECLARE
  held int;
BEGIN
  SELECT count(*) INTO held FROM migration_258_held_outreach_backup;
  RAISE NOTICE 'migration 258: held % leftover list rows for Ronald', held;
END $$;
