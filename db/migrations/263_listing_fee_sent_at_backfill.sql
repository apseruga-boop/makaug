-- 263: Stamp listing-fee pay links as sent when the outbound log (or the
-- listing's billing log) already shows the message went out.
--
-- The same gap as migration 240, which only backfilled agent subscription
-- links from agents.billing_reminder_log. Owner listing-fee links were left
-- with sent_at NULL, so staff desks showed "Never sent" and King's
-- "Asked for money" board hid them, even though the WhatsApp had gone.
--
-- This only fills sent_at / sent_status on open-or-paid listing_fee rows
-- that are still unstamped and where a send can be proved. Nothing else
-- is changed. Fortune is not touched (Fortune is an agent, not a lister).
-- Idempotent. Backup: migration_263_pay_links_sent_backup.
-- Rollback: scripts/rollback-263-listing-fee-sent-at-backfill.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS migration_263_pay_links_sent_backup (
  pay_link_id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  before_sent_at TIMESTAMPTZ,
  before_sent_status TEXT,
  new_sent_at TIMESTAMPTZ NOT NULL,
  new_sent_status TEXT NOT NULL,
  source TEXT NOT NULL,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

WITH candidates AS (
  SELECT l.id, l.code, l.sent_at, l.sent_status,
         (SELECT MIN(q.sent_at)
            FROM outbound_message_queue q
           WHERE q.status = 'sent'
             AND q.sent_at IS NOT NULL
             AND q.payload::text ILIKE '%/pay/' || l.code || '%') AS queue_sent_at,
         (SELECT MIN((v->>'at')::timestamptz)
            FROM jsonb_each(COALESCE(p.lister_billing_log, '{}'::jsonb)) AS e(k, v)
           WHERE e.k IN ('views', 'reminder', 'final_reminder')
             AND jsonb_typeof(v) = 'object'
             AND v ? 'at'
             AND COALESCE(v->>'status', '') NOT IN ('skipped', 'failed')) AS log_sent_at
    FROM pay_links l
    LEFT JOIN properties p ON p.id = l.property_id
   WHERE l.purpose = 'listing_fee'
     AND l.status <> 'cancelled'
     AND l.sent_at IS NULL
     AND COALESCE(l.is_test, FALSE) = FALSE
),
picked AS (
  SELECT id, code, sent_at, sent_status,
         COALESCE(queue_sent_at, log_sent_at) AS new_sent_at,
         CASE WHEN queue_sent_at IS NOT NULL THEN 'sent' ELSE 'queued' END AS new_sent_status,
         CASE WHEN queue_sent_at IS NOT NULL THEN 'outbound_message_queue' ELSE 'lister_billing_log' END AS source
    FROM candidates
   WHERE COALESCE(queue_sent_at, log_sent_at) IS NOT NULL
)
INSERT INTO migration_263_pay_links_sent_backup (
  pay_link_id, code, before_sent_at, before_sent_status, new_sent_at, new_sent_status, source
)
SELECT id, code, sent_at, sent_status, new_sent_at, new_sent_status, source
  FROM picked
ON CONFLICT (pay_link_id) DO NOTHING;

UPDATE pay_links l
   SET sent_at = b.new_sent_at,
       sent_status = b.new_sent_status,
       updated_at = NOW()
  FROM migration_263_pay_links_sent_backup b
 WHERE b.pay_link_id = l.id
   AND l.sent_at IS NULL;
