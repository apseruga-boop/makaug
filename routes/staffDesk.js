'use strict';

const desk = require('../services/staffDesk');
const pipe = require('../services/staffPipeline');
const leadsDesk = require('../services/staffLeads');
const teamHub = require('../services/teamHub');
const teamLearnings = require('../services/teamLearnings');
const staffNotices = require('../services/staffNotices');
const owesMoney = require('../services/owesMoneyPage');
const payslips = require('../services/staffPayslips');
const blackboard = require('../services/staffBlackboardService');
const db = require('../config/database');

/**
 * Staff desk pages (Arthur, 21 Nov 2026). Shared with staff logins through
 * utils/staffSharedKingTools.js. A staff login always gets its own data: the
 * person key comes from the signed-in user, never from the request.
 */
function registerStaffDeskRoutes(router) {
  const isKing = (req) => Boolean(req.adminAuth && req.adminAuth.type !== 'moderator');
  const me = (req) => {
    const u = req.userAuth || {};
    const p = u.profile_data && typeof u.profile_data === 'object' ? u.profile_data : {};
    return { userId: String(u.id || req.staffAuth?.userId || ''), personKey: String(p.person_key || ''), name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || 'staff' };
  };
  const personFor = (req) => (isKing(req) && req.query?.person_key ? String(req.query.person_key) : me(req).personKey);
  const wrap = (fn) => async (req, res, next) => {
    try { res.set('Cache-Control', 'no-store'); return await fn(req, res); } catch (error) {
      if (error.status) return res.status(error.status).json({ ok: false, error: error.message });
      return next(error);
    }
  };
  // Record payments (Arthur, 5 Dec 2026, design B2): the day's MoMo payments (recorded with SMS proof
  // through /calling/sms-proof, King approves the claim as before), the balance photo and the transfer
  // to Absa UGX. King ticks "money arrived" on the King desk, not here.
  const dayClose = require('../services/momoDayClose');
  const byOf = (req) => me(req).name || 'staff';
  router.get('/desk/payments', wrap(async (req, res) => res.json({ ok: true, data: await dayClose.dayView({ day: req.query?.day, account: req.query?.account }) })));
  router.post('/desk/payments/balance', wrap(async (req, res) => res.json({ ok: true, data: await dayClose.saveBalance({
    day: req.body?.day, account: req.body?.account, by: byOf(req), king: isKing(req), imageDataUrl: req.body?.image, ocrText: req.body?.ocr_text, ocrConfidence: req.body?.ocr_confidence, balanceUgx: req.body?.balance_ugx
  }) })));
  router.post('/desk/payments/transfer', wrap(async (req, res) => res.json({ ok: true, data: await dayClose.saveTransfer({
    day: req.body?.day, account: req.body?.account, by: byOf(req), king: isKing(req), amountUgx: req.body?.amount_ugx, reference: req.body?.reference, imageDataUrl: req.body?.image
  }) })));
  // Paste the MoMo SMS (or the text read from its screenshot): every field is read, a repeat is refused, and
  // the likely payers are suggested by name. Nothing is saved or assigned here.
  router.post('/desk/payments/read', wrap(async (req, res) => {
    const smsProof = require('../services/paymentSmsProof');
    const match = require('../services/momoPayerMatch');
    const text = String(req.body?.text || '').slice(0, 4000);
    const parsed = smsProof.parseSmsText(text);
    if (!text.trim() || !parsed.amount_ugx) return res.json({ ok: true, data: { read: false, parsed, duplicate: null, suggestions: [], hint: 'I could not find an amount in that text. Paste the whole SMS, or type the details.' } });
    const duplicate = parsed.txn_id ? await smsProof.txnUsed(parsed.txn_id) : null;
    const suggestions = parsed.direction === 'out' ? [] : await match.suggest({ name: parsed.sender_name || '', amount: parsed.amount_ugx, phone: parsed.sender_phone || '' });
    const masked = { ...parsed, sender_phone: parsed.sender_phone ? `•••${String(parsed.sender_phone).replace(/\D/g, '').slice(-3)}` : null };
    return res.json({ ok: true, data: { read: true, parsed: masked, duplicate, suggestions, outgoing: parsed.direction === 'out' } });
  }));
  router.get('/desk/payments/find', wrap(async (req, res) => res.json({ ok: true, data: { results: await require('../services/momoPayerMatch').search(req.query?.q) } })));
  // Ronald confirmed: save the payment for the person he chose. It becomes a payment claim for King, exactly as
  // an SMS screenshot did before; paid-until and the Owes list move when King confirms it. `confirmed` and a
  // chosen person (or a typed number) are required: there is never an automatic assignment.
  router.post('/desk/payments/record', wrap(async (req, res) => {
    const smsProof = require('../services/paymentSmsProof');
    const match = require('../services/momoPayerMatch');
    const b = req.body || {};
    if (b.confirmed !== true) return res.status(400).json({ ok: false, error: 'Check the details and tap Save payment.' });
    const who = b.who && typeof b.who === 'object' ? b.who : {};
    let phone = '';
    if (who.token) phone = await match.phoneFor(who.token);
    else if (who.phone) phone = String(who.phone);
    if (String(phone).replace(/\D/g, '').length < 9) return res.status(400).json({ ok: false, error: who.token ? 'That person has no phone number on record. Type their number.' : 'Pick who this payment is for, or type their phone number.' });
    const m = me(req);
    try {
      const r = await smsProof.submitProof({ phone, personKey: m.personKey || m.name, imageDataUrl: b.image || '', ocrText: String(b.text || '').slice(0, 4000), ocrConfidence: b.ocr_confidence, fields: b.fields || {}, pasted: true });
      return res.json({ ok: true, data: r });
    } catch (e) {
      if (e instanceof smsProof.ProofError) return res.status(e.status).json({ ok: false, error: e.message, code: e.code });
      throw e;
    }
  }));
  router.get('/desk/payments/photo/:day/:account/:kind', wrap(async (req, res) => {
    const img = await dayClose.photoFor(req.params.day, req.params.account, req.params.kind === 'transfer' ? 'transfer' : 'balance');
    res.set('Cache-Control', 'private, no-store');
    if (img.redirect) return res.redirect(302, img.redirect);
    res.type(img.type); return res.send(img.buffer);
  }));
  router.get('/desk/home', wrap(async (req, res) => {
    const pk = personFor(req);
    // The team's properties from calls (17 Dec 2026), for King's view and the review desk.
    const teamCallProperties = () => require('../services/callingProperties').forTeam().catch(() => null);
    if (!pk && isKing(req)) return res.json({ ok: true, data: { king_view: true, me: { first_name: 'King', name: 'King', scope: '', king: true, photo: '' }, profile_missing: [], call_properties_team: await teamCallProperties() } });
    // A staff login with no calling name (a moderator who reviews listings but
    // takes no calls) used to get 400 "no calling name yet" and a desk that
    // would not load (5 Dec 2026). The desk opens on the team counts instead.
    if (!pk) {
      const u = req.userAuth || {};
      const first = String(u.first_name || '').trim() || 'Staff';
      return res.json({ ok: true, data: { king_view: true, no_calling_name: true, me: { first_name: first, name: me(req).name, scope: scopeOf(req), king: false, photo: '' }, profile_missing: [], call_properties_team: await teamCallProperties() } });
    }
    return res.json({ ok: true, data: await desk.home(pk) });
  }));
  router.get('/desk/performance', wrap(async (req, res) => res.json({ ok: true, data: await desk.performance(personFor(req)) })));
  router.get('/desk/pay', wrap(async (req, res) => res.json({ ok: true, data: await desk.myPay(personFor(req)) })));
  router.get('/desk/profile', wrap(async (req, res) => {
    const m = me(req); if (!m.userId) return res.status(401).json({ ok: false, error: 'Sign in first.' });
    return res.json({ ok: true, data: await desk.profileOf(m.userId) });
  }));
  router.put('/desk/profile', wrap(async (req, res) => {
    const m = me(req); if (!m.userId) return res.status(401).json({ ok: false, error: 'Sign in first.' });
    return res.json({ ok: true, data: await desk.saveProfile(m.userId, m.personKey, req.body || {}, { actor: m.name }) });
  }));
  // 3b pipeline pages. Writes always act as the signed-in person.
  const scopeOf = (req) => { const u = req.userAuth || {}; const p = u.profile_data && typeof u.profile_data === 'object' ? u.profile_data : {}; return String(p.staff_scope || ''); };
  const needMe = (req) => { const pk = me(req).personKey; if (!pk) { const e = new Error('Your login has no calling name yet. Ask King.'); e.status = 403; throw e; } return pk; };
  router.get('/desk/owed', wrap(async (req, res) => res.json({ ok: true, data: await pipe.owed(personFor(req)) })));
  router.post('/desk/owed/:id', wrap(async (req, res) => res.json({ ok: true, data: await pipe.lateOutcome(needMe(req), req.params.id, req.body || {}) })));
  router.get('/desk/pipeline', wrap(async (req, res) => res.json({ ok: true, data: await pipe.pipeline(personFor(req)) })));
  router.post('/desk/pipeline/call-again', wrap(async (req, res) => res.json({ ok: true, data: await pipe.callAgain(needMe(req), req.body?.attempt_id) })));
  router.get('/desk/approve', wrap(async (req, res) => res.json({ ok: true, data: await pipe.toApprove(personFor(req), { caller: !isKing(req) && scopeOf(req) === 'caller' }) })));
  // Opened on a call, waiting for their Hi (Arthur, 25 Nov 2026: King listed them, the staff desk said 0).
  router.get('/desk/approve/awaiting-hi', wrap(async (req, res) => res.json({ ok: true, data: await pipe.toApprove(personFor(req), { caller: !isKing(req) && scopeOf(req) === 'caller', awaitingHi: true }) })));
  router.get('/desk/owes', wrap(async (req, res) => res.json({ ok: true, data: await owesMoney.enrich(await pipe.owes(personFor(req))) })));
  router.post('/desk/owes/:id/chase', wrap(async (req, res) => res.json({ ok: true, data: await pipe.chase(needMe(req), req.params.id, { note: req.body?.note }) })));
  // Phone eye on the desk lists (15 Dec 2026): one number for 10 seconds, logged.
  // Lists themselves still carry only the last 3 digits.
  const phoneReveal = require('../services/staffDeskPhoneReveal');
  router.post('/desk/reveal-phone', wrap(async (req, res) => {
    const kind = String(req.body?.kind || '');
    const id = String(req.body?.id || '');
    const found = await phoneReveal.lookup(kind, id, { personKey: me(req).personKey, king: isKing(req) });
    const who = me(req);
    await phoneReveal.logLook({ kind, id, name: found.name, userId: who.userId, by: who.name });
    return res.json({ ok: true, data: { phone: found.phone, seconds: 10 } });
  }));
  router.get('/desk/missed', wrap(async (req, res) => res.json({ ok: true, data: await pipe.missed(personFor(req)) })));
  router.post('/desk/missed/wa/:id/call-back', wrap(async (req, res) => res.json({ ok: true, data: await pipe.takeWhatsappMissed(needMe(req), req.params.id) })));
  // Sidebar badges (Arthur, 22 Nov 2026): each count comes from the same function as its page.
  router.get('/desk/badges', wrap(async (req, res) => {
    const pk = personFor(req);
    const caller = !isKing(req) && scopeOf(req) === 'caller';
    const calling = require('../services/callingScreen');
    const [queue, due, approve, owes, missed, owed, openJobs] = await Promise.all([
      pk ? calling.queueCounts(pk).catch(() => null) : Promise.resolve(null),
      pipe.followUpsDue(pk).catch(() => 0),
      pipe.toApprove(pk, { caller }).catch(() => []),
      pipe.owes(pk).catch(() => ({ items: [] })),
      pipe.missed(pk).catch(() => []),
      pipe.owed(pk).catch(() => []),
      // King with no person chosen: everybody's open jobs.
      pk || isKing(req) ? require('../services/staffJobs').openCount(db, pk).catch(() => 0) : Promise.resolve(0)
    ]);
    const toCall = queue ? Object.entries(queue).filter(([k]) => !['housekeeping', 'international'].includes(k)).reduce((t, [, v]) => t + (Number(v) || 0), 0) : null;
    return res.json({ ok: true, data: {
      to_call: toCall, follow_ups_due: due, approve: approve.length, owes: (owes.items || []).length,
      missed: missed.filter((m) => !m.called_back_at).length, missed_whatsapp: missed.filter((m) => m.source === 'whatsapp' && !m.called_back_at).length,
      outcome_owed: owed.length, jobs: openJobs, king_view: isKing(req) && !pk, at: new Date().toISOString()
    } });
  }));
  router.post('/desk/missed', wrap(async (req, res) => res.status(201).json({ ok: true, data: await pipe.logMissed(needMe(req), req.body || {}) })));
  router.post('/desk/missed/:id/dismiss', wrap(async (req, res) => res.json({ ok: true, data: await pipe.dismissMissed(needMe(req), req.params.id) })));
  // Staff Leads & WhatsApp (read only). Callers do not get this page.
  const leadUser = (req) => {
    if (!isKing(req) && scopeOf(req) === 'caller') { const e = new Error('Your login is for the calling screen only.'); e.status = 403; throw e; }
    const u = req.userAuth || {};
    return { userId: String(u.id || req.adminAuth?.userId || req.staffAuth?.userId || '') || null, name: me(req).name, king: isKing(req) };
  };
  router.get('/desk/leads', wrap(async (req, res) => res.json({ ok: true, data: await leadsDesk.desk(leadUser(req), { filter: String(req.query?.filter || 'action') }) })));
  router.post('/desk/leads/from-chat', wrap(async (req, res) => res.status(201).json({ ok: true, data: await leadsDesk.addFromChat(leadUser(req), req.body?.message_id) })));
  router.post('/desk/leads/:key/outcome', wrap(async (req, res) => res.json({ ok: true, data: await leadsDesk.outcome(leadUser(req), req.params.key, req.body || {}) })));
  // Team hub (ops 3c): King's messages to the team or to me, Rules, T&Cs, Working hours, how-to videos. Read only, plus "Got it".
  // How-to videos (Arthur, 6 Dec 2026): the recorded files are only sent to a signed-in staff login,
  // never from the public /assets folder. Range requests work, so the player can seek.
  router.get('/desk/howto/:file', (req, res, next) => {
    const howTo = require('../config/staffHowToVideos');
    const f = howTo.fileFor(req.params.file);
    if (!f) return res.status(404).json({ ok: false, error: 'Video not found.' });
    res.set('Cache-Control', 'private, max-age=86400');
    res.set('X-Robots-Tag', 'noindex');
    return res.sendFile(f.file, { root: require('path').join(__dirname, '..', 'media', 'staff-howto'), headers: { 'Content-Type': f.type } }, (err) => {
      if (err && !res.headersSent) res.status(err.status === 404 ? 404 : 500).json({ ok: false, error: 'Video not found.' });
      else if (err) next(err);
    });
  });
  router.get('/desk/hub', wrap(async (req, res) => res.json({ ok: true, data: await teamHub.staffHub(me(req).userId) })));
  // Message from Arthur banner: unacknowledged notices for the signed-in staff user, and Got it.
  router.get('/desk/notices', wrap(async (req, res) => {
    const m = me(req); if (!m.userId) return res.status(401).json({ ok: false, error: 'Sign in first.' });
    const u = req.userAuth || {};
    return res.json({ ok: true, data: await staffNotices.unreadFor(m.userId, { personKey: m.personKey, scope: isKing(req) ? '' : scopeOf(req), firstName: u.first_name || '' }) });
  }));
  router.post('/desk/notices/:id/ack', wrap(async (req, res) => {
    const m = me(req); if (!m.userId) return res.status(401).json({ ok: false, error: 'Sign in first.' });
    return res.json({ ok: true, data: await staffNotices.acknowledge(m.userId, req.params.id) });
  }));
  // Payslips (Arthur, 15 Dec 2026): my own released payslips, and the file.
  // Someone else's slip, or one not released yet, is a 404 like a missing one.
  // Private salary documents: never cached anywhere (browser, Cloudflare).
  router.get('/desk/payslips', wrap(async (req, res) => {
    const m = me(req); if (!m.userId && !isKing(req)) return res.status(401).json({ ok: false, error: 'Sign in first.' });
    return res.json({ ok: true, data: { items: m.userId ? await payslips.listMine(m.userId) : [], king: isKing(req) } });
  }));
  router.get('/desk/payslips/:id/file', wrap(async (req, res) => {
    const m = me(req); const king = isKing(req);
    if (!m.userId && !king) return res.status(401).json({ ok: false, error: 'Sign in first.' });
    const f = await payslips.fileFor(king ? { king: true } : { userId: m.userId }, req.params.id);
    const download = String(req.query?.download || '') === '1';
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(f.bytes.length),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${f.file_name}"`,
      'Cache-Control': 'private, no-store, no-cache, must-revalidate, max-age=0',
      Pragma: 'no-cache',
      Expires: '0',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow'
    });
    return res.status(200).end(f.bytes);
  }));
  // King only: every payslip, and upload (or replace) one for a staff login and month.
  router.get('/king/payslips', wrap(async (req, res) => {
    if (!isKing(req)) return res.status(403).json({ ok: false, error: 'King only.' });
    return res.json({ ok: true, data: await payslips.kingList() });
  }));
  router.post('/king/payslips', wrap(async (req, res) => {
    if (!isKing(req)) return res.status(403).json({ ok: false, error: 'King only.' });
    return res.status(201).json({ ok: true, data: await payslips.upload({ by: 'King' }, req.body || {}) });
  }));
  router.post('/desk/hub/read', wrap(async (req, res) => res.json({ ok: true, data: await teamHub.markRead(me(req).userId, req.body?.ids) })));
  // Rejections & lessons (ops 3c part 2): team counts (no names or numbers), approved lessons, my suggestions.
  router.get('/desk/lessons', wrap(async (req, res) => res.json({ ok: true, data: await teamLearnings.staffView({ userId: me(req).userId }) })));
  router.post('/desk/lessons', wrap(async (req, res) => res.status(201).json({ ok: true, data: await teamLearnings.suggest({ userId: me(req).userId, name: me(req).name, king: false }, req.body || {}) })));
  // Notification Blackboard (Arthur, 19 Dec 2026): agents missing IDs, clean
  // real names, or social links + Monday calling script & inline quick-edit.
  router.get('/desk/blackboard', wrap(async (req, res) => res.json({
    ok: true,
    data: await blackboard.getBlackboardData(db, { filter: req.query?.filter })
  })));
  router.patch('/desk/blackboard/agents/:id', wrap(async (req, res) => res.json({
    ok: true,
    data: await blackboard.updateBlackboardAgent(db, req.params.id, req.body || {}, { actor: me(req).name })
  })));
  // Jobs from Phillip (Arthur, 2 Jan 2027): what the team was asked to do on
  // WhatsApp, answered "Was this done?" on their own desk. A staff login always
  // acts as itself; the board shows a colleague's open jobs so they can share.
  const jobs = require('../services/staffJobs');
  const phoneForPerson = (person) => require('./whatsapp').staffPhoneForPerson(person);
  const myBoard = async (pk) => {
    const [mine, hi] = await Promise.all([jobs.board(db, pk), jobs.sayHi(db, pk, { phoneForPerson }).catch(() => null)]);
    return { ...mine, say_hi: hi };
  };
  const kingsBoard = () => jobs.kingBoard(db, { phoneForPerson });
  router.get('/desk/jobs', wrap(async (req, res) => {
    const pk = personFor(req);
    if (!pk && isKing(req)) return res.json({ ok: true, data: { king_view: true, me: '', team: [], mine: [], others: [], done: [], counts: { mine: 0, ask_now: 0 } } });
    return res.json({ ok: true, data: await myBoard(pk) });
  }));
  router.post('/desk/jobs/:id/answer', wrap(async (req, res) => {
    const pk = needMe(req);
    await jobs.answer(db, { id: req.params.id, personKey: pk, done: req.body?.done, text: req.body?.text });
    return res.json({ ok: true, data: await myBoard(pk) });
  }));
  router.post('/desk/jobs/:id/share', wrap(async (req, res) => {
    const pk = needMe(req);
    await jobs.share(db, { id: req.params.id, by: pk, withKey: req.body?.with });
    return res.json({ ok: true, data: await myBoard(pk) });
  }));
  router.post('/desk/jobs/:id/take', wrap(async (req, res) => {
    const pk = needMe(req);
    await jobs.share(db, { id: req.params.id, by: pk, withKey: pk });
    return res.json({ ok: true, data: await myBoard(pk) });
  }));
  router.post('/desk/jobs/:id/reopen', wrap(async (req, res) => {
    const pk = needMe(req);
    await jobs.reopen(db, { id: req.params.id, personKey: pk });
    return res.json({ ok: true, data: await myBoard(pk) });
  }));
  const kingOnly = (req) => { if (!isKing(req)) { const e = new Error('King only.'); e.status = 403; throw e; } };
  router.get('/king/jobs', wrap(async (req, res) => { kingOnly(req); return res.json({ ok: true, data: await kingsBoard() }); }));
  router.post('/king/jobs', wrap(async (req, res) => {
    kingOnly(req);
    const b = req.body || {};
    const made = await jobs.kingAdd(db, {
      personKeys: b.people, title: b.title, detail: b.detail, needsAnswer: b.needs_answer === true, message: String(b.message || ''), briefedAt: b.briefed_at, from: b.from, items: b.items
    });
    return res.status(201).json({ ok: true, data: { ...made, board: await kingsBoard() } });
  }));
  router.post('/king/jobs/:id', wrap(async (req, res) => {
    kingOnly(req);
    const b = req.body || {};
    await jobs.kingChange(db, { id: req.params.id, action: String(b.action || ''), personKeys: b.people, title: b.title, detail: b.detail, text: b.text });
    return res.json({ ok: true, data: await kingsBoard() });
  }));
  // King only: one staff member's full profile, ID number included.
  router.get('/king/staff/:id/profile', wrap(async (req, res) => {
    if (!isKing(req)) return res.status(403).json({ ok: false, error: 'King only.' });
    if (!/^[0-9a-f-]{36}$/i.test(String(req.params.id || ''))) return res.status(400).json({ ok: false, error: 'Invalid staff id.' });
    return res.json({ ok: true, data: await desk.profileOf(req.params.id, { king: true }) });
  }));
}

/**
 * Own data only: a staff login that has its own calling name can only ask the
 * calling routes about itself, whatever person_key it sends.
 */
function ownPersonOnly(req, _res, next) {
  const king = Boolean(req.adminAuth && req.adminAuth.type !== 'moderator');
  if (!king) {
    const p = req.userAuth && req.userAuth.profile_data && typeof req.userAuth.profile_data === 'object' ? req.userAuth.profile_data : {};
    const own = String(p.person_key || '');
    if (own) {
      if (req.query && Object.prototype.hasOwnProperty.call(req.query, 'person_key')) req.query.person_key = own;
      if (req.body && typeof req.body === 'object' && Object.prototype.hasOwnProperty.call(req.body, 'person_key')) req.body.person_key = own;
    }
  }
  return next();
}

module.exports = { registerStaffDeskRoutes, ownPersonOnly };
