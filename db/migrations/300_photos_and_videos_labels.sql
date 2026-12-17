-- 300: photos AND videos, with a description (Arthur, 17 Dec 2026: "we want photos and
-- videos... everything... with description, send them to the WhatsApp"). Words only, on top of
-- 299: the re-call tab's description and checklist line and the new-agents WhatsApp checklist
-- line now ask for photos and videos. Every key stays as it is.
-- Backup: call_tasks_300_backup (the 2 rows). Rollback: scripts/rollback-300-photos-and-videos-labels.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS call_tasks_300_backup AS
  SELECT key, description, checklist, NOW() AS backed_up_at FROM call_tasks WHERE key IN ('new_agents', 'say_hi');

UPDATE call_tasks
   SET description = 'People who said yes whose properties have not reached our WhatsApp yet. Kindly ask them to send their properties to makaug on 0780 863 394: photos and videos of each, with a description: what it is, the area and the price.'
 WHERE key = 'say_hi';

UPDATE call_tasks t SET checklist = (
    SELECT jsonb_agg(CASE
             WHEN o->>'key' = 'places' THEN o || '{"label":"Told them: one property per message, with its photos and videos and a description (the area and the price)"}'::jsonb
             ELSE o END ORDER BY i)
      FROM jsonb_array_elements(t.checklist) WITH ORDINALITY AS e(o, i))
 WHERE t.key = 'say_hi' AND jsonb_typeof(t.checklist) = 'array' AND jsonb_array_length(t.checklist) > 0;

UPDATE call_tasks t SET checklist = (
    SELECT jsonb_agg(CASE
             WHEN o->>'key' = 'whatsapp' THEN o || '{"label":"Asked them to send their properties on WhatsApp to 0780 863 394 (photos and videos, with a description)"}'::jsonb
             ELSE o END ORDER BY i)
      FROM jsonb_array_elements(t.checklist) WITH ORDINALITY AS e(o, i))
 WHERE t.key = 'new_agents' AND jsonb_typeof(t.checklist) = 'array' AND jsonb_array_length(t.checklist) > 0;
