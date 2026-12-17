-- 299: "send your properties", not "say Hi" (Arthur, 17 Dec 2026: "rather than tell them to
-- say hi to the WhatsApp, because that prolongs the process, tell them send properties to this
-- WhatsApp number"). Words only: the re-call tab's name, description and checklist, the
-- new-agents checklist line about WhatsApp, and the outcome labels that said "Hi" on those two
-- tabs. Every key stays as it is, so nothing counted or routed changes.
-- Backup: call_tasks_299_backup (the 2 rows). Rollback: scripts/rollback-299-send-properties-labels.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS call_tasks_299_backup AS
  SELECT key, name, description, checklist, outcomes, NOW() AS backed_up_at FROM call_tasks WHERE key IN ('new_agents', 'say_hi');

UPDATE call_tasks
   SET name = 'Ask to send properties',
       description = 'People who said yes whose properties have not reached our WhatsApp yet. Kindly ask them to send their properties to makaug on 0780 863 394: photos of each, with what it is, the area and the price.'
 WHERE key = 'say_hi' AND name = 'Ask to say Hi';

UPDATE call_tasks t SET checklist = (
    SELECT jsonb_agg(CASE
             WHEN o->>'key' = 'hi' THEN o || '{"label":"Asked them to send their properties on WhatsApp to makaug on 0780 863 394"}'::jsonb
             WHEN o->>'key' = 'places' THEN o || '{"label":"Told them: one property per message, with its photos, the area and the price"}'::jsonb
             ELSE o END ORDER BY i)
      FROM jsonb_array_elements(t.checklist) WITH ORDINALITY AS e(o, i))
 WHERE t.key = 'say_hi' AND jsonb_typeof(t.checklist) = 'array' AND jsonb_array_length(t.checklist) > 0;

UPDATE call_tasks t SET checklist = (
    SELECT jsonb_agg(CASE
             WHEN o->>'key' = 'whatsapp' THEN o || '{"label":"Asked them to send their properties on WhatsApp to 0780 863 394"}'::jsonb
             ELSE o END ORDER BY i)
      FROM jsonb_array_elements(t.checklist) WITH ORDINALITY AS e(o, i))
 WHERE t.key = 'new_agents' AND jsonb_typeof(t.checklist) = 'array' AND jsonb_array_length(t.checklist) > 0;

UPDATE call_tasks t SET outcomes = (
    SELECT jsonb_agg(CASE
             WHEN o->>'key' = 'hi_arrived' THEN o || '{"label":"Property arrived ✓"}'::jsonb
             WHEN o->>'key' = 'will_say_hi' THEN o || '{"label":"Will send properties later"}'::jsonb
             WHEN o->>'key' = 'said_hi' THEN o || '{"label":"Sent a property while we talked"}'::jsonb
             ELSE o END ORDER BY i)
      FROM jsonb_array_elements(t.outcomes) WITH ORDINALITY AS e(o, i))
 WHERE t.key IN ('new_agents', 'say_hi') AND jsonb_typeof(t.outcomes) = 'array' AND jsonb_array_length(t.outcomes) > 0;
