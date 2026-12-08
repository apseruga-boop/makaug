# Emma conversation log

Every Emma call on the test page is saved in the `emma_conversations` table
(migration 283). Rollback: `scripts/rollback-283-emma-conversations.sql`.

What one row holds:

- `transcript`: both sides' words, in order (`role` user or emma, `t` = ms
  from the start). Phone numbers are masked to the last 3 digits and email
  addresses become `[email]` before they are stored. Contact details typed on
  the page are never in it (they go on the lead).
- `tool_calls`: every `search_listings` (with its filters) and `open_listing`
  (with the card number it resolved).
- `cards_shown`: the listing ids of each set of numbered cards.
- `card_opens`: which card opened and how: `tool` (Emma called open_listing),
  `voice` (the page heard "open six" and opened it itself because Emma did
  not), `tap` (the visitor tapped it).
- `notices`: greeting retries and any error/info event from the call.
- `lead_id`, `contact_captured`, `contact_channel`: set when the visitor left
  an email or WhatsApp number.
- `duration_seconds`, `language`, `outcome` (`contact_left`, `opened_listing`,
  `searched`, `talked`, `no_conversation`; `started` = a token was made but no
  call was logged), `end_reason`.
- `credits_used_before` / `credits_used_after`: the provider's daily credit
  counter when the call started and when it ended, so the cost of one call can
  be read straight off (only exact when one call runs at a time, which is the
  current limit).

No IP address, name, phone number or email address is stored in this table.

## Weekly pull (to improve Emma's prompt)

Signed in to the King admin, open:

    https://makaug.com/api/admin/emma/conversations?days=7&format=jsonl

That downloads one line per conversation for the last 7 days (`days` can be
1 to 90; leave out `format` for plain JSON). Read-only.

What to look for each week:

1. `card_opens` with `via: "voice"`: the visitor asked for a card and Emma
   did not call the tool; read the user line just before it and tighten the
   open_listing wording in `services/emmaConsultantService.js`.
2. `tool_calls` with `results: 0`: areas or roads people ask for that find
   nothing; add places to the road list or the pronunciation guide.
3. `notices` with `greeting_retry`: Emma was slow to greet.
4. `outcome` counts: how many calls end in a lead (`contact_left`).
5. `credits_used_after - credits_used_before`: what one call costs.

## Public use (8 Dec 2026, migration 284)

Emma is on the AI page (/discover-ai-chatbot) as the "Maka AI online consultant" button. It opens /emma-consultant in a full-screen overlay; a call only starts when the visitor presses Start.

- Calls are 2 minutes (120 s). Emma is asked to wrap up at 15 s left; a visitor who says nothing for 20 s after the greeting is ended (`idle`). The server also ends any Nuance call still running 145 s after it started.
- Limits (server-side): 1 call at a time, EMMA_DAILY_SESSION_CAP calls a day (default 10), EMMA_VISITOR_DAILY_LIMIT per visitor cookie (default 1), EMMA_IP_DAILY_LIMIT per IP hash (default 3, phone networks share IPs). Kill switch: EMMA_PUBLIC_ENABLED=false. Days are UTC days, the same as Nuance's daily credits.
- GET /api/emma/status: available | busy | out_of_credits | disabled (+ `visitor_used`). Based on Nuance's own GET /usage balance (cached 45 s) plus our counts. No credit is spent. When Nuance refuses a call for credits, the button stays grey until 00:00 UTC.
- Log: each row has `source` (public/test), `page`, and salted hashes of the visitor cookie and IP (no raw IP). Refused starts are rows with outcome `refused` and the reason in `end_reason` (busy, out_of_credits, daily_cap, visitor_limit, ip_limit, disabled, unavailable). End reasons for calls: completed, timeout, idle, closed, error, out_of_credits, busy.
- Admin: GET /api/admin/emma/usage?days=7 (per-day sessions, seconds, average, leads, searches, cards opened, refusals, end reasons, today's Nuance balance). GET /api/admin/emma/conversations as before.
