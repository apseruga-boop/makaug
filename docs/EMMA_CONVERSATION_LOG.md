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
