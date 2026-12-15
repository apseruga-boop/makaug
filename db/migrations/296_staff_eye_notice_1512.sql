-- 296: "Message from Arthur" notice for the two caller dashboards about the new
-- eye button that shows an agent's full phone number (Arthur, 15 Dec 2026:
-- "put that notification on Zam's and Ronald's dashboards ... Get that done").
-- A normal, dismissible notice (not pinned): it shows at the top of the staff
-- desk until Got it. The same text is also saved once for each of them in
-- their "Messages from King" inbox (team_messages), labelled as from Arthur,
-- as the Christmas break notice was in 294.
-- The text holds no personal data, so it is in this file, as in 260, 262 and 264.
-- Each caller is looked up by staff email (as in 294 and 295).
-- No existing row is changed or deleted: older notices (the pinned Christmas
-- break notice, Zamu's unread morning message, pace notices) are left alone.
-- Idempotent: notice_key 'eye-numbers:2026-12-16' is unique per login, and the
-- inbox copy is skipped if the same text is already there.
-- In-app only: nothing here sends a WhatsApp, SMS or email.
-- Rollback: scripts/rollback-296-staff-eye-notice-1512.sql
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $n296$
DECLARE
  txt TEXT := $eye$New: see full phone numbers to call agents
Thanks to Sharon for flagging this. You can now see an agent's full phone number when you need to call them, including to chase payments.

On My pipeline, Agents to approve, Owes us money and Missed calls there is now a small eye button (👁) next to every hidden number.

How to use it:
1. Go to one of those four lists.
2. Find the person you want to call. The number shows only the last 3 digits.
3. Tap the eye (👁) next to the number.
4. The full number shows for 10 seconds. Tap it to call straight away, or note it down.
5. It hides again after 10 seconds. Tap the eye again if you need it.

Please only open a number when you're about to call that person. Every time the eye is used, it's recorded. If anything doesn't work, tell Sharon or Arthur.
— Arthur$eye$;
BEGIN
  IF current_setting('app.country_code', true) IS DISTINCT FROM 'UG' THEN
    RAISE NOTICE 'staff_eye_notice_296 skipped country_not_ug';
    RETURN;
  END IF;

  INSERT INTO staff_notices (staff_user_id, from_label, body, notice_key)
  SELECT u.id, 'Arthur', txt, 'eye-numbers:2026-12-16'
    FROM users u
   WHERE lower(u.email) IN ('ronald@staff.makaug.internal', 'zamu@staff.makaug.internal')
  ON CONFLICT (staff_user_id, notice_key) WHERE notice_key IS NOT NULL DO NOTHING;

  IF to_regclass('public.team_messages') IS NOT NULL THEN
    INSERT INTO team_messages (audience, to_user_id, kind, title, body, created_by)
    SELECT 'person', u.id::text, 'note', 'Message from Arthur', txt, 'Arthur'
      FROM users u
     WHERE lower(u.email) IN ('ronald@staff.makaug.internal', 'zamu@staff.makaug.internal')
       AND NOT EXISTS (SELECT 1 FROM team_messages m WHERE m.to_user_id = u.id::text AND m.created_by = 'Arthur' AND m.body = txt);
  END IF;

  RAISE NOTICE 'staff_eye_notice_296 done';
END
$n296$;
