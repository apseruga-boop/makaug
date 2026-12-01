-- 265: Ronald's 1 Dec list on his calling screen.
-- Arthur, 1 Dec 2026 05:04 UK (relayed by Ronald's Companion): "all this new
-- stuff goes into his call list... no spreadsheets, no nothing".
--
-- Today's file has 100 numbers. 87 are already Ronald's accepted
-- outreach_list_numbers rows (71 from Monday's list that he has not called
-- yet, 16 Ssema Ug rows held back by migration 258). 13 are not in the
-- database at all and are NOT loaded here (see the PR).
--
-- This migration names those 87 rows by their row id only. The repo is
-- public: no phone numbers, no names and no phone hashes are in this file.
--   1. The 87 rows get list_day 2026-12-01 and list_order = their place in
--      today's file, so they are today's list (straight after due call-backs).
--   2. Ronald's other uncalled list rows dated on or before today (Monday's
--      leftover not in today's file, and the week plan's 1 Dec batch) are
--      held at list_day 2099-01-01, the same hold migration 258 used, so the
--      screen shows today's file first. Nothing is deleted. Wed-Fri rows
--      (list_day 2-4 Dec) are untouched.
-- Skipped and left as they are: already called by anyone, do-not-contact,
-- Fortune (by name), the in-person-consent users, signed-up agents.
--
-- Phone-call only. Nothing here writes to SMS, WhatsApp or any send queue.
-- Backup: migration_265_ronald_1dec_backup. Rollback:
-- scripts/rollback-265-ronald-1dec-list.sql
SET LOCAL lock_timeout = '8s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS migration_265_ronald_1dec_backup (
  outreach_id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  file_order INTEGER,
  old_list_day DATE,
  old_list_order INTEGER,
  skipped TEXT,
  applied TEXT,
  backed_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Today's file rows, by id, in file order.
INSERT INTO migration_265_ronald_1dec_backup (outreach_id, kind, file_order, old_list_day, old_list_order)
SELECT o.id, 'today', v.file_order, o.list_day, o.list_order
  FROM (VALUES
    ('3d6bd5a0-39c3-49bc-a462-601340275f10'::uuid, 5),
    ('31d51456-1922-494a-b53c-8c8934040d3a'::uuid, 6),
    ('c9715a50-7ac6-4f1b-a2d9-4bda26e452f1'::uuid, 7),
    ('3c9e75ab-4bd5-40d8-859e-366209a112f2'::uuid, 8),
    ('771febbf-bc88-4d70-b089-3f86c280f6fd'::uuid, 9),
    ('5a9d8b70-8b01-47ac-b283-ba855585f9c2'::uuid, 10),
    ('a7b24079-e691-4db7-9bec-11a5b0426afe'::uuid, 11),
    ('5b6edd3b-db1f-41a5-bea5-a2d8b7cdaa18'::uuid, 12),
    ('89c725ba-e888-43ce-8e33-425f06e5f92e'::uuid, 13),
    ('7d137596-5fd4-44ee-a675-7db1bd56a3ab'::uuid, 14),
    ('1c8e5ff7-58fd-455b-a272-57f0c00f2cc8'::uuid, 15),
    ('19bdb48a-6e96-41a8-9a04-1b7f43270a4c'::uuid, 16),
    ('eed0f08a-bb33-42e8-83da-2cd268bc9022'::uuid, 17),
    ('1f1d7716-5167-41f8-bf5f-879f52a18c1c'::uuid, 18),
    ('88d99b57-b327-415e-a539-c939fed3eec7'::uuid, 19),
    ('1cc3732d-1e0b-435a-a1c1-6326ea02a750'::uuid, 20),
    ('d561ebd3-e524-481a-87dd-48bac8f4fb33'::uuid, 21),
    ('ec516630-30da-4174-a089-1dbd1b3d9010'::uuid, 22),
    ('b6c17f0d-3ceb-4707-a246-e6f805f997db'::uuid, 23),
    ('5ceb2b13-a1ba-4b29-bbbc-a080e5fb903f'::uuid, 24),
    ('6e9ea058-e63e-430e-b2b6-6d8319fdbff6'::uuid, 26),
    ('52a9faeb-42a3-4463-ab28-963fb80bc6b4'::uuid, 27),
    ('adbc9230-e70b-49e7-a1fd-2363f307dc70'::uuid, 28),
    ('3c659135-ef9c-42d7-b5b2-d4f69f5c5a32'::uuid, 29),
    ('ef4a49e0-3a70-4889-b07c-8305fffca360'::uuid, 30),
    ('149f5547-2333-419c-a2e6-a1b5c6870a95'::uuid, 31),
    ('181724c0-f45a-44b2-9972-b274c7add4c0'::uuid, 32),
    ('61b3d7be-884c-487c-93fe-0e6665d06701'::uuid, 33),
    ('fb4e1b7f-de2f-46e6-8202-dd30bb8883e9'::uuid, 34),
    ('075b00e7-8178-4cc8-94fc-1a91c42e9cfd'::uuid, 35),
    ('0636c90d-687a-42c0-92e7-5206344b8384'::uuid, 36),
    ('008f22d3-31dc-42bd-b13a-ceef87433970'::uuid, 37),
    ('dacc0ee9-5ddc-4601-85be-071171a4afdc'::uuid, 38),
    ('3269bb7d-236e-4144-adaf-5992fd5a5ac5'::uuid, 39),
    ('1aabcd57-9f57-4475-93b1-1ea580e81583'::uuid, 41),
    ('e5837a1f-0182-418d-bb24-9e34ab869e93'::uuid, 42),
    ('22fa8c10-85c0-47b2-ad35-ad645dedd83c'::uuid, 43),
    ('9fe55ab0-5085-4816-9c0a-05aa11ffa093'::uuid, 44),
    ('a1ba5049-256f-4ae2-83e4-69c66b97428c'::uuid, 45),
    ('c5132ee0-b320-4345-8c3a-2e61619b45d3'::uuid, 46),
    ('5ea17cbe-06cb-4325-ae91-274878b30bf1'::uuid, 47),
    ('1380d175-2055-4955-81e7-08b771b20a50'::uuid, 48),
    ('208fdc3b-0b1a-4cd3-ab4b-552e142a8622'::uuid, 49),
    ('a9ceddc9-39db-43fd-a002-cf52c0797cd3'::uuid, 50),
    ('3441db1e-a2fd-4292-a96b-a02fe562bcdd'::uuid, 51),
    ('bd658c1a-8fbd-4544-89d8-4f13a8638ec1'::uuid, 52),
    ('4c0380f2-3ac3-4ea9-ac66-6c2b5f2a2b6c'::uuid, 53),
    ('a67dae99-c8b6-4449-ac13-ab4324e8a6f9'::uuid, 56),
    ('23851de5-0d66-4ec5-a909-5399b665077f'::uuid, 57),
    ('bcb2fb6a-55e9-42ac-8f25-b135f9a462ea'::uuid, 58),
    ('52d6044a-e453-4c56-8f7b-c3f8de3e5cc4'::uuid, 59),
    ('55ad8e1d-78d4-4f81-883f-32f42f748d5a'::uuid, 60),
    ('3ec77fff-0a93-47b3-88c9-2ffee425e7a6'::uuid, 61),
    ('0ced020c-e1da-4959-9b48-94a22f14d7a8'::uuid, 62),
    ('5dfc1daa-8f61-4b80-82fd-ba7df093997e'::uuid, 63),
    ('b6583c8c-3fc8-42e0-b442-94d3107c154a'::uuid, 64),
    ('54995da4-f92f-4f86-81a1-e66a0b30d7ab'::uuid, 65),
    ('c7dd6ac2-f212-4fc9-b16d-4046c45e084a'::uuid, 66),
    ('61b50c8b-25bd-4877-8917-b4ee5b1d910f'::uuid, 67),
    ('b7036d37-6877-4779-89a4-161d068ee003'::uuid, 68),
    ('4a29a4b3-123b-4bb3-94ec-ca4080eb10cb'::uuid, 70),
    ('8d4f3190-9fc8-4565-9d7f-048fb3e3e28a'::uuid, 71),
    ('3e5584fa-8438-4e22-ab92-72ff6ac60cd8'::uuid, 72),
    ('25f74206-e12d-4b1d-8216-a98253b0a72f'::uuid, 73),
    ('6fd3edbc-3028-4628-94e0-014ae6816a13'::uuid, 75),
    ('12c342ee-0f6a-4662-bb90-f1b80fe2beb2'::uuid, 76),
    ('928ef8d1-939b-444f-b783-2a6ed2ebd378'::uuid, 77),
    ('10b1721a-1863-490b-b189-ead09d0eaef4'::uuid, 79),
    ('1d4d54b9-715e-4c9e-826f-9ef0ac00ed8c'::uuid, 80),
    ('06c9ef5f-0d92-4140-af30-9a2f16bb3942'::uuid, 81),
    ('91910f91-38a4-4a9c-acf3-17bcd0d34af3'::uuid, 83),
    ('9e8fcf77-5af2-4ce8-bd07-573f047d0da9'::uuid, 85),
    ('1c678064-26d8-41dc-ba4a-f816b1c709ed'::uuid, 86),
    ('87208a6f-259a-4e37-9ee1-b23af33f8055'::uuid, 87),
    ('9bc875d1-cef0-4121-b761-c939f7498b64'::uuid, 88),
    ('a46d797a-a8f9-4b69-b955-bc0741886fdf'::uuid, 89),
    ('eace445b-6be7-4326-83e5-95feaf45b5c3'::uuid, 90),
    ('f56adc21-3296-463e-b7af-19fd56e17d1c'::uuid, 91),
    ('5ce09d5d-fd41-4087-9c83-0d792621f89f'::uuid, 92),
    ('33546e5c-a03d-4fad-aa9b-115ae11c1940'::uuid, 93),
    ('449d67c4-3b18-48bf-bc49-7be3ea488374'::uuid, 94),
    ('93c14520-e640-4188-95dd-dd61d98f4639'::uuid, 95),
    ('215e3801-189c-45f0-a536-afbe5dc8a6f1'::uuid, 96),
    ('edeb02b7-6eb2-4b5b-bb7f-9f63c3bcc315'::uuid, 97),
    ('368ca344-0b2e-4b6c-b8bc-920c071f4b04'::uuid, 98),
    ('ca7fe5d1-1384-43c4-9e4e-5ea29d486274'::uuid, 99),
    ('95e275f7-6d00-44e1-82ed-0f68e486f9f2'::uuid, 100)
  ) AS v(outreach_id, file_order)
  JOIN outreach_list_numbers o ON o.id = v.outreach_id AND o.person_key = 'ronald' AND o.accepted IS TRUE
ON CONFLICT (outreach_id) DO NOTHING;

UPDATE migration_265_ronald_1dec_backup b
   SET skipped = CASE
     WHEN EXISTS (SELECT 1 FROM call_attempts a WHERE a.phone_key = o.phone_key AND a.status IN ('done', 'skipped')) THEN 'already_called'
     WHEN EXISTS (SELECT 1 FROM call_blocks x WHERE x.phone_key = o.phone_key AND x.removed_at IS NULL)
       OR EXISTS (SELECT 1 FROM agent_prospects p WHERE p.phone_key = o.phone_key AND COALESCE(p.do_not_contact, false)) THEN 'do_not_contact'
     WHEN lower(trim(COALESCE(o.full_name, ''))) = 'fortune' THEN 'fortune'
     WHEN EXISTS (SELECT 1 FROM users u WHERE u.marketing_consent_wording_version = 'in_person_pre_2026_10_26'
                   AND right(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = o.phone_key) THEN 'in_person_consent'
     WHEN EXISTS (SELECT 1 FROM agents a WHERE a.removed_at IS NULL AND a.status = 'approved'
                   AND right(regexp_replace(COALESCE(NULLIF(a.phone, ''), a.whatsapp, ''), '[^0-9]', '', 'g'), 9) = o.phone_key) THEN 'signed_up'
     ELSE NULL
   END
  FROM outreach_list_numbers o
 WHERE o.id = b.outreach_id AND b.kind = 'today' AND b.applied IS NULL AND b.skipped IS NULL;

-- 2. Ronald's other uncalled rows dated today or earlier: hold them.
INSERT INTO migration_265_ronald_1dec_backup (outreach_id, kind, old_list_day, old_list_order)
SELECT o.id, 'held', o.list_day, o.list_order
  FROM outreach_list_numbers o
 WHERE o.person_key = 'ronald' AND o.accepted IS TRUE
   AND o.list_day <= DATE '2026-12-01'
   AND NOT EXISTS (SELECT 1 FROM migration_265_ronald_1dec_backup b WHERE b.outreach_id = o.id)
   AND NOT EXISTS (SELECT 1 FROM call_attempts a WHERE a.phone_key = o.phone_key AND a.status IN ('done', 'skipped'))
ON CONFLICT (outreach_id) DO NOTHING;

UPDATE outreach_list_numbers o
   SET list_day = DATE '2026-12-01', list_order = b.file_order
  FROM migration_265_ronald_1dec_backup b
 WHERE o.id = b.outreach_id AND b.kind = 'today' AND b.skipped IS NULL AND b.applied IS NULL;

UPDATE outreach_list_numbers o
   SET list_day = DATE '2099-01-01'
  FROM migration_265_ronald_1dec_backup b
 WHERE o.id = b.outreach_id AND b.kind = 'held' AND b.applied IS NULL;

UPDATE migration_265_ronald_1dec_backup
   SET applied = CASE kind WHEN 'today' THEN 'listed_today' ELSE 'held' END
 WHERE applied IS NULL AND skipped IS NULL;

DO $$
DECLARE today_n int; held_n int; skipped_n int;
BEGIN
  SELECT count(*) FILTER (WHERE applied = 'listed_today'), count(*) FILTER (WHERE applied = 'held'), count(*) FILTER (WHERE skipped IS NOT NULL)
    INTO today_n, held_n, skipped_n FROM migration_265_ronald_1dec_backup;
  RAISE NOTICE 'migration 265: % on today''s list, % held, % skipped', today_n, held_n, skipped_n;
END $$;
