# makaug-waha-bridge

Adapter between **WAHA** (GOWS / whatsmeow engine) and the existing **makaug**
`web-bridge` API.

It replaces the Playwright + WhatsApp Web transport. **No changes are required
to makaug's conversation logic** — Agent 007, the admin WhatsApp Inbox, the
outbox queue and the AI runtime all keep working exactly as they do today.
Only the transport underneath changes.

```
  customer ──► WhatsApp ──► WAHA (GOWS) ──webhook──►  bridge  ──► makaug /web-bridge/inbound
  customer ◄── WhatsApp ◄── WAHA (GOWS) ◄──send────  bridge  ◄── makaug /web-bridge/outbox
```

## Why

The old transport drove a headless Chromium against web.whatsapp.com. It broke
on every WhatsApp UI change, needed ~1GB of RAM, corrupted its Chrome profile on
unclean restarts, and required a **manual re-pair by a human** every time the
session dropped. GOWS speaks the WhatsApp protocol directly: no browser, a
fraction of the memory, and it is currently the only engine that implements
WhatsApp's passkey (WebAuthn) pairing step.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness + WAHA session status + counters. Use as the Render health check. |
| `POST` | `/waha/webhook` | Receives WAHA events. HMAC-SHA512 verified when `WAHA_HOOK_HMAC_KEY` is set. |
| `GET` | `/media?p=…&s=…` | Signed proxy for inbound media. |

### Why media is proxied

WAHA serves media from `/api/files/...` behind its API key. makaug must not
hold that key, and the raw URL must not be made public. The bridge hands makaug
a short signed URL on its own domain and streams the bytes through, verifying
an HMAC signature on every request.

## Configuration

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `WAHA_URL` | ✅ | — | e.g. `https://makaug-waha.onrender.com` |
| `WAHA_API_KEY` | ✅ | — | Must match WAHA's `WAHA_API_KEY`. |
| `WHATSAPP_WEB_BRIDGE_TOKEN` | ✅ | — | Must match makaug's value. |
| `WAHA_SESSION` | | `default` | WAHA session name. |
| `WAHA_HOOK_HMAC_KEY` | | — | Must match WAHA's `WHATSAPP_HOOK_HMAC_KEY`. **Set this.** |
| `MAKAUG_BASE_URL` | | `https://makaug.com` | |
| `ADAPTER_PUBLIC_URL` | | — | This service's public URL. **Inbound media is dropped without it.** |
| `ADAPTER_MEDIA_SECRET` | | bridge token | Signs media URLs. |
| `BRIDGE_CLIENT_ID` | | `makaug-waha-gows` | Shown in the admin inbox. |
| `OUTBOX_POLL_MS` | | `2000` | |
| `SEND_MIN_INTERVAL_MS` | | `3000` | Anti-ban pacing; floor is 1000. |
| `SEND_JITTER_MS` | | `1500` | Randomises the gap; fixed intervals look automated. |
| `HEARTBEAT_MS` | | `30000` | |
| `CALL_EVENTS` | | on | `off` stops listening for WhatsApp calls (see below). |
| `AUTO_RESTART_STUCK_SESSION` | | on | `off` stops the automatic restart of a stuck session (see below). |
| `AUTO_RESTART_AFTER_MS` | | `900000` | How long in `STARTING` or `FAILED` before the first restart (15 min). |
| `AUTO_RESTART_EVERY_MS` | | `3600000` | At most one restart this often while it stays stuck (1 h). |

### WhatsApp calls

Nobody answers calls on the number, so each call is told to makaug
(`POST /api/whatsapp/web-bridge/call`) once it is over: `answered`, or
`missed`. makaug then tells the team to call back. Calls are read from WAHA's
websocket (`/ws`, only the three call events, with the API key this service
already holds) because the session's webhook carries messages only and the
session is not changed for this. The webhook is handled too, should it ever
carry calls; a call heard both ways is told once.

- `call.received` starts a call; `call.accepted` (answered on the phone) ends
  it as answered; `call.rejected` (declined, or the caller gave up) ends it as
  missed. A call never said to have ended is counted missed after two minutes.
- A call from a LID gets its number from the event or WAHA's mapping table.
  When WhatsApp did not share it, makaug is told the number is hidden: a LID's
  digits are never sent as a phone number.
- Group calls are ignored. The Neondaku child never listens.
- `/health` has a `calls` section (listening, counts, what makaug was told), and
  a blocker appears when the websocket has been down for ten minutes. Log lines
  show callers by their last three digits.

### A stuck session is restarted by itself

When makaug's session has been in `STARTING` or `FAILED` for 15 minutes,
the service asks WAHA to restart it (`POST /api/sessions/{session}/restart`).
That keeps the link: no QR code. While it stays stuck it asks again at most
once an hour. It never restarts a session that wants its QR code or passkey
(only a person with the makaug phone can fix that), one that was stopped on
purpose, or one WAHA cannot be reached for. The Neondaku child never does.

When WhatsApp itself refuses our login, as on 14 Dec 2026 from 07:28 Kampala
(`Got 500/biz vname fetch error connect failure` every 90 seconds in the
makaug-waha log), a restart changes nothing and the session comes back when
WhatsApp does. The restart is for a session stuck on our side.
The heartbeat and `/health` carry `auto_restart`: how long it has been stuck,
how many restarts, the last one and whether WAHA took it.

### Messages with nothing to hand over

An album's opening message (`albumMessage`), a sticker, an edit or a deletion
has no words, no file and no place. makaug refuses an empty message, so these
are settled here and not counted as failing to reach makaug: until 14 Dec 2026
every album an agent forwarded showed up as a blocker on `/health`. `/health`
counts them under `stats.empty_skipped` and `stats.empty_skipped_kinds`, and
the log names each one's kind.

`DRY_RUN` no longer exists. It used to make the service accept messages and
drop them while still reporting healthy — the one failure mode you cannot see
from outside. If the service is up, it delivers. A leftover `DRY_RUN` variable
is ignored (with a warning on boot). For a no-network dry run, use `npm test`.

### Is it actually working?

`GET /health` answers that in one field:

```json
{ "ready_to_reply": true, "blockers": [],
  "makaug_link": { "ok": true, "token_configured": true, "last_http_status": 200 } }
```

`waha_status: WORKING` only means WhatsApp is linked. `makaug_link.ok` is the
one that proves this service can actually reach makaug — a wrong
`WHATSAPP_WEB_BRIDGE_TOKEN` fails silently inside the heartbeat and looks
identical to a healthy bridge. `blockers` spells out anything missing in plain
English.

## Deploy (Render)

Web Service, Node runtime, `npm start`, health check path `/health`.
Single instance only — **never run two instances against one WhatsApp session**,
it is a documented cause of a permanent `device_removed` unlink.

## Test

```bash
npm test
```

Spins up a mock WAHA and a mock makaug and exercises the full path: inbound text,
inbound media through the signed proxy, echo suppression, forged-webhook
rejection, outbound text and image, failure reporting, and heartbeat. No network
and no real WhatsApp involved.

## Known limits

- **Buttons do not work** on any WhatsApp library; list menus are 1:1 only and
  may stop working without notice. Keep the bot on numbered text menus.
- **Albums arrive as separate events**, one per image. Grouping several photos
  into one submission has to happen in makaug, not here.
- `session.status: WORKING` is **not** proof the session is healthy — there are
  open WAHA issues where sends fail or webhooks stop while the status stays
  green. The bridge no longer relays that claim unchallenged: three consecutive
  send failures override it, so `/health` reports `bridge_status: degraded` and
  the admin inbox heartbeat says `degraded` with the reason attached.
- This is an unofficial transport and remains against WhatsApp's terms. It can
  get the number banned. Inbound-reply-only, which is what makaug does, is the
  single biggest protective factor.

## Second WAHA session (Neondaku)
Set all three to route the `neondaku` session to Neondaku; leave any unset and the bridge behaves exactly as before:
- `NEONDAKU_WAHA_SESSION` (e.g. `neondaku`), `NEONDAKU_BASE_URL` (e.g. `https://neondaku.com`), `NEONDAKU_WEB_BRIDGE_TOKEN` (same value as `WHATSAPP_WEB_BRIDGE_TOKEN` on fanadako-web).
- Optional: `NEONDAKU_CHILD_PORT` (default 10001), `NEONDAKU_BRIDGE_CLIENT_ID`.

The parent spawns a child copy of the bridge for that session (own outbox poll, heartbeat, dedupe) and hands it only events whose `session` matches. MakaUG events never touch the child. Health: `GET /health/neondaku`.
