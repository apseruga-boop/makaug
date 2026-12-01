'use strict';

const roster = require('../services/staffPosterRosterService');

function sendError(res, error, next) {
  return error.status ? res.status(error.status).json({ ok: false, error: error.message }) : next(error);
}

function registerPosterRosterRoutes(router, { db, cleanText }) {
  router.get('/agent-manager/posters', async (req, res, next) => {
    try {
      const result = await roster.listPosters(db, {
        channel: cleanText(req.query.channel || 'website'),
        follow_up: req.query.follow_up,
        search: cleanText(req.query.search || ''),
        page: req.query.page,
        limit: req.query.limit
      });
      return res.json({ ok: true, ...result });
    } catch (error) { return next(error); }
  });

  router.get('/agent-manager/posters/:key', async (req, res, next) => {
    try {
      const person = await roster.getPoster(db, decodeURIComponent(req.params.key || ''));
      if (!person) return res.status(404).json({ ok: false, error: 'Poster not found' });
      return res.json({ ok: true, data: person });
    } catch (error) { return next(error); }
  });

  // Create or refresh a follow-up draft. Never sends WhatsApp or email.
  router.post('/agent-manager/posters/:key/draft-followup', async (req, res, next) => {
    try {
      const key = decodeURIComponent(req.params.key || '');
      const person = await roster.getPoster(db, key);
      if (!person) return res.status(404).json({ ok: false, error: 'Poster not found' });
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const raw = await db.query(
        `SELECT p.* FROM properties p WHERE ${roster.personKeySql('p')} = $1
         ORDER BY CASE WHEN p.status IN ('rejected','deleted','hidden') THEN 0 ELSE 1 END, p.updated_at DESC
         LIMIT 1`,
        [key]
      );
      if (!raw.rows[0]) return res.status(404).json({ ok: false, error: 'Poster listing not found' });
      const draft = await roster.recordRemovalFollowUpDraft(db, {
        listing: raw.rows[0],
        status: body.status || raw.rows[0].status,
        reason: body.reason || raw.rows[0].moderation_reason,
        language: body.language || 'en'
      });
      return res.json({ ok: true, data: { person, draft } });
    } catch (error) { return sendError(res, error, next); }
  });
}

module.exports = { registerPosterRosterRoutes };
