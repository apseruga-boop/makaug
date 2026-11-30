'use strict';

// Plays X (Twitter) property videos inside makaug. X's embedded post card
// shows "this video can't be played" in many browsers, so the page asks this
// route for the post's own mp4 and cover and plays them in a plain <video>.
// Uses X's free public syndication endpoint (the one its embed uses); no API key.
const express = require('express');

const router = express.Router();
const CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 2000;
const cache = new Map();

function syndicationToken(id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
}

function isTwimgUrl(value) {
  try {
    const host = new URL(String(value || '')).hostname.toLowerCase();
    return host === 'video.twimg.com' || host === 'pbs.twimg.com';
  } catch (_error) {
    return false;
  }
}

// Picks the best mp4 at or below 720p wide so phones don't pull a 1080p file.
function pickXVideo(payload = {}) {
  const media = [
    ...(Array.isArray(payload.mediaDetails) ? payload.mediaDetails : []),
    ...(Array.isArray(payload.quoted_tweet?.mediaDetails) ? payload.quoted_tweet.mediaDetails : [])
  ];
  for (const item of media) {
    if (!item || !['video', 'animated_gif'].includes(item.type)) continue;
    const variants = (item.video_info?.variants || [])
      .filter((v) => v && v.content_type === 'video/mp4' && isTwimgUrl(v.url))
      .map((v) => ({ url: v.url, bitrate: Number(v.bitrate) || 0, width: Number((String(v.url).match(/\/(\d+)x(\d+)\//) || [])[1]) || 0 }));
    if (!variants.length) continue;
    const small = variants.filter((v) => !v.width || v.width <= 720).sort((a, b) => b.bitrate - a.bitrate);
    const best = small[0] || variants.sort((a, b) => a.bitrate - b.bitrate)[0];
    return {
      available: true,
      mp4: best.url,
      poster: isTwimgUrl(item.media_url_https) ? item.media_url_https : '',
      aspect: item.original_info?.width && item.original_info?.height
        ? Number((item.original_info.width / item.original_info.height).toFixed(4))
        : null
    };
  }
  const photo = media.find((item) => item && item.type === 'photo' && isTwimgUrl(item.media_url_https));
  return { available: false, mp4: '', poster: photo ? photo.media_url_https : '', aspect: null, reason: media.length ? 'no_video' : 'no_media' };
}

async function lookupXVideo(id, fetchImpl = fetch) {
  const hit = cache.get(id);
  if (hit && hit.expires > Date.now()) return hit.value;
  let value;
  try {
    const url = `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${syndicationToken(id)}`;
    const response = await fetchImpl(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; makaug video preview)' }, signal: AbortSignal.timeout(8000) });
    if (response.status === 404) {
      value = { available: false, mp4: '', poster: '', aspect: null, reason: 'post_gone' };
    } else if (!response.ok) {
      return { available: false, mp4: '', poster: '', aspect: null, reason: 'lookup_failed', transient: true };
    } else {
      const text = await response.text();
      const payload = text ? JSON.parse(text) : {};
      value = payload && payload.__typename === 'TweetTombstone'
        ? { available: false, mp4: '', poster: '', aspect: null, reason: 'post_gone' }
        : pickXVideo(payload || {});
    }
  } catch (_error) {
    return { available: false, mp4: '', poster: '', aspect: null, reason: 'lookup_failed', transient: true };
  }
  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(id, { value, expires: Date.now() + CACHE_MS });
  return value;
}

router.get('/x/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^\d{6,25}$/.test(id)) return res.status(400).json({ ok: false, error: 'bad_id' });
  const value = await lookupXVideo(id);
  res.set('Cache-Control', value.transient ? 'no-store' : 'public, max-age=3600, s-maxage=21600');
  const { transient, ...body } = value;
  return res.json({ ok: true, id, ...body });
});

router._test = { syndicationToken, pickXVideo, lookupXVideo, cache };

module.exports = router;
