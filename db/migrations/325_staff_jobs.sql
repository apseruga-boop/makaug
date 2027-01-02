-- 325: what we ask the team on WhatsApp, as jobs on their board
-- (services/staffJobs.js; Arthur, 2 Jan 2027: "You were briefed by Phillip from
-- makaug to do this on WhatsApp. Was this done? … tick it as completed").
--
-- One row per numbered line of a message to a member of staff, or per job King
-- writes by hand. people: the calling names who have it; two names share it and
-- whoever does it ticks it. subject_phone is only ever shown through the phone
-- eye, one look at a time and logged. log: who shared, answered and closed it.

SET LOCAL lock_timeout = '8s';

CREATE TABLE IF NOT EXISTS staff_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id UUID NOT NULL,
  position INTEGER NOT NULL DEFAULT 1,
  via TEXT NOT NULL DEFAULT 'whatsapp' CHECK (via IN ('whatsapp', 'king')),
  brief_from TEXT NOT NULL DEFAULT 'Phillip',
  brief_text TEXT NOT NULL DEFAULT '',
  briefed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  ask TEXT NOT NULL DEFAULT '',
  needs_answer BOOLEAN NOT NULL DEFAULT FALSE,
  people TEXT[] NOT NULL,
  subject_name TEXT NOT NULL DEFAULT '',
  subject_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped')),
  not_yet_at TIMESTAMPTZ,
  not_yet_by TEXT,
  not_yet_note TEXT NOT NULL DEFAULT '',
  done_at TIMESTAMPTZ,
  done_by TEXT,
  answer TEXT NOT NULL DEFAULT '',
  log JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brief_id, position)
);

CREATE INDEX IF NOT EXISTS idx_staff_jobs_status_briefed
  ON staff_jobs (status, briefed_at);
