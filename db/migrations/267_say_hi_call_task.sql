-- 267: "Ask to say Hi" calling task (Arthur, 1 Dec 2026 14:41 UK).
-- A new tab on the calling screen for people who said yes (interested, will
-- list, promised, signed up) in the last 14 days and have not said Hi on
-- WhatsApp yet. Its queue is built in services/callingScreen.js (queue_kind
-- 'say_hi'); this row only names the tab, its script, checklist and outcomes.
-- New row only: nothing existing is changed. Phone calls only, nothing is sent.
-- Rollback: scripts/rollback-267-say-hi-call-task.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

INSERT INTO call_tasks (key, name, description, queue_kind, sort_order, active, script_variants, checklist, outcomes, config, updated_by)
VALUES (
  'say_hi',
  'Ask to say Hi',
  'People who said yes but have not said Hi on WhatsApp yet. Kindly ask them to send "Hi" to makaug on 0780 863 394 so they can share their properties.',
  'say_hi',
  15,
  TRUE,
  '["say_hi"]'::jsonb,
  '[{"key":"name","label":"Confirmed their name","required":true},
    {"key":"hi","label":"Asked them to send \"Hi\" on WhatsApp to makaug on 0780 863 394","required":true},
    {"key":"places","label":"Told them to send photos, price and area of each place after their Hi","required":false}]'::jsonb,
  '[{"key":"no_answer","label":"No answer","spoke":false,"close":false,"date":null,"terminal":false},
    {"key":"said_hi","label":"Sent Hi while we talked","spoke":true,"close":false,"date":null,"terminal":false},
    {"key":"promised","label":"Will send Hi later","spoke":true,"close":false,"date":"optional","terminal":false},
    {"key":"call_back","label":"Call back","spoke":true,"close":false,"date":"required","terminal":false},
    {"key":"rejected","label":"No longer interested","spoke":true,"close":false,"date":null,"terminal":true},
    {"key":"do_not_contact","label":"Don''t contact again","spoke":true,"close":false,"date":null,"terminal":true},
    {"key":"wrong_number","label":"Wrong number","spoke":false,"close":false,"date":null,"terminal":true}]'::jsonb,
  '{"cooldown_days":null,"max_no_answer":3,"park_days":7}'::jsonb,
  'migration_267'
)
ON CONFLICT (key) DO NOTHING;
