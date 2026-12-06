# Staff how-to videos

The 12 short videos on the staff desk page **How-to videos** (Team section).
Each one is a recording of the real desk running on a local copy, with
practice data only: made-up names, `+2567…` numbers that belong to nobody, and
no real payments. **Never record against makaug.com or a copy of real data.**
`record.js` refuses a makaug.com address.

- The list (titles, notes, lengths) is in `config/staffHowToVideos.js`.
- The files are in `media/staff-howto/<id>.mp4` and `<id>.jpg`. They are outside
  `/assets` and are only served to signed-in staff:
  `GET /api/admin/desk/howto/<id>.mp4` (`routes/staffDesk.js`). Every staff login
  (callers, moderators, managers, King) can fetch them; see
  `utils/staffSharedKingTools.js`.
- Titles and notes are in all 9 language packs. The voice and the captions
  burned into the video are in English.

## Making or re-making a video

You need: a local Postgres with the migrations applied and practice data,
`node server.js` running on it (default `http://127.0.0.1:5291`, change with
`HOWTO_BASE`), Google Chrome, Playwright, ffmpeg, and the free offline voice
[piper](https://github.com/rhasspy/piper) with the `en_US-lessac-medium` voice
(`PIPER_BIN`, `PIPER_VOICE`).

```sh
node scripts/staff-howto/render.js tts <id>      # voice clips, one per step
node scripts/staff-howto/record.js <id> --dry    # optional: screenshots only
node scripts/staff-howto/record.js <id>          # records the desk (raw.webm)
node scripts/staff-howto/render.js final <id>    # captions + voice -> media/staff-howto
```

The steps, captions and spoken lines for each video are in
`scripts/staff-howto/videos.js`. Start each recording from fresh practice data,
so earlier test calls do not show. Then update `seconds` in
`config/staffHowToVideos.js` and add any new title or note to the language packs.

The edit-listing video answers "Improve with AI" with a fixed practice draft,
because the local copy has no AI account. Everything else on screen is the real desk.
