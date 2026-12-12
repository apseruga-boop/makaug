-- 289: calling script v2 outcomes (Arthur approved script v2, 12 Dec 2026).
-- "Promised" meant two things: "Promised to pay" on Payments and "Will send Hi later" on Say Hi.
-- After this migration:
--   * Say Hi: 'promised' becomes 'will_say_hi' ("Will send Hi later"); 'hi_arrived' is added.
--   * New agents: 'hi_arrived' and 'will_say_hi' are added (before Call back).
--   * Payments: 'promised' stays, labelled "Promised to pay". Only payments use 'promised' now.
--   * The 16 earlier Say-Hi calls saved as 'promised' are re-keyed 'will_say_hi', so King and
--     Finance count only real payment promises. Nothing else changes.
-- Backups: call_tasks_289_backup (the 3 rows) and call_attempts_289_backup (id + old outcome).
-- Rollback: scripts/rollback-289-calling-v2-outcomes.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS call_tasks_289_backup AS
  SELECT key, outcomes, NOW() AS backed_up_at FROM call_tasks WHERE key IN ('new_agents', 'say_hi', 'payments');
CREATE TABLE IF NOT EXISTS call_attempts_289_backup AS
  SELECT id, outcome, NOW() AS backed_up_at FROM call_attempts WHERE task_key = 'say_hi' AND outcome = 'promised';

-- Say Hi: rename promised -> will_say_hi, then add hi_arrived after said_hi.
UPDATE call_tasks t SET outcomes = (
    SELECT jsonb_agg(CASE WHEN o->>'key' = 'promised'
                          THEN o || '{"key":"will_say_hi","label":"Will send Hi later"}'::jsonb ELSE o END ORDER BY i)
      FROM jsonb_array_elements(t.outcomes) WITH ORDINALITY AS e(o, i))
 WHERE t.key = 'say_hi' AND t.outcomes @> '[{"key":"promised"}]'::jsonb;

UPDATE call_tasks t SET outcomes = (
    SELECT jsonb_agg(x.o ORDER BY x.i) FROM (
      SELECT o, i::numeric AS i FROM jsonb_array_elements(t.outcomes) WITH ORDINALITY AS e(o, i)
      UNION ALL
      SELECT '{"key":"hi_arrived","label":"Hi arrived ✓","spoke":true,"close":false,"date":"optional","terminal":false}'::jsonb,
             COALESCE((SELECT i FROM jsonb_array_elements(t.outcomes) WITH ORDINALITY AS e(o, i) WHERE o->>'key' = 'said_hi'), 1) + 0.5
    ) x)
 WHERE t.key = 'say_hi' AND NOT t.outcomes @> '[{"key":"hi_arrived"}]'::jsonb;

-- New agents: add hi_arrived and will_say_hi just before call_back.
UPDATE call_tasks t SET outcomes = (
    SELECT jsonb_agg(x.o ORDER BY x.i) FROM (
      SELECT o, i::numeric AS i FROM jsonb_array_elements(t.outcomes) WITH ORDINALITY AS e(o, i)
      UNION ALL
      SELECT v.o, COALESCE((SELECT i FROM jsonb_array_elements(t.outcomes) WITH ORDINALITY AS e(o, i) WHERE o->>'key' = 'call_back'), 99) - v.d
        FROM (VALUES
          ('{"key":"hi_arrived","label":"Hi arrived ✓","spoke":true,"close":false,"date":"optional","terminal":false}'::jsonb, 0.6),
          ('{"key":"will_say_hi","label":"Will send Hi later","spoke":true,"close":false,"date":"required","terminal":false}'::jsonb, 0.3)) v(o, d)
       WHERE NOT t.outcomes @> jsonb_build_array(jsonb_build_object('key', v.o->>'key'))
    ) x)
 WHERE t.key = 'new_agents';

-- Payments: the one place 'promised' lives, labelled plainly.
UPDATE call_tasks t SET outcomes = (
    SELECT jsonb_agg(CASE WHEN o->>'key' = 'promised' THEN o || '{"label":"Promised to pay"}'::jsonb ELSE o END ORDER BY i)
      FROM jsonb_array_elements(t.outcomes) WITH ORDINALITY AS e(o, i))
 WHERE t.key = 'payments' AND t.outcomes @> '[{"key":"promised"}]'::jsonb;

-- Earlier Say-Hi "promised" calls were "will send Hi later", never a payment promise.
UPDATE call_attempts SET outcome = 'will_say_hi'
 WHERE id IN (SELECT id FROM call_attempts_289_backup) AND outcome = 'promised';
