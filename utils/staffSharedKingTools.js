'use strict';

const { isIdentityDocumentPath } = require('./identityPrivacy');

/**
 * King tools that staff (Ronald, and other moderators) may also use from the
 * staff dashboard. Everything else on /api/admin stays admin-only — including
 * the old lead-outreach WhatsApp/email send routes, billing, Staff Ops, and
 * temporary passwords.
 */
function normalizeAdminPath(path = '') {
  const raw = String(path || '').split('?')[0];
  const trimmed = raw.replace(/\/+$/, '') || '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function isStaffSharedKingTool(path, method = 'GET') {
  const p = normalizeAdminPath(path);
  const m = String(method || 'GET').toUpperCase();

  // People's IDs are King's alone (Arthur, 19 Dec 2026): no ID document, ID
  // file or ID file's details is ever a shared tool (utils/identityPrivacy.js).
  if (isIdentityDocumentPath(p)) return false;

  // Never share the old opt-in outreach senders. Those message the public.
  if (p === '/outreach/email/send' || p === '/outreach/whatsapp/send') return false;

  if (p === '/outreach-tracker' || p.startsWith('/outreach-tracker/')) return true;
  if (p === '/agent-prospects' && m === 'GET') return true;
  // Staff Performance: everyone reads it, calls, logs outcomes and adds list
  // numbers. Targets, points and the paid rate (PUT …/settings) are King-only.
  if (p === '/staff-performance' && m === 'GET') return true;
  if (/^\/staff-performance\/prospects\/[^/]+\/(call|outcome)$/.test(p) && m === 'POST') return true;
  if (p === '/staff-performance/lists' && m === 'POST') return true;
  if (/^\/staff-performance\/lists\/[^/]+\/number$/.test(p) && m === 'POST') return true;
  // Calling screen: staff run their own sessions, calls, wrap-ups, added
  // numbers, feed, stats and day report. The team view, evidence trail,
  // targets and number review stay King-only.
  // Staff desk (Arthur, 21 Nov 2026): own home, pay and profile only.
  if (['/desk/home', '/desk/performance', '/desk/pay', '/desk/profile'].includes(p) && m === 'GET') return true;
  // Notification Blackboard (19 Dec 2026): the staff desk loads it on every
  // visit, but it was never shared, so staff and callers got 401. Reading is
  // shared; it only says whether an agent has an ID, never the number.
  // Saving (PATCH …/agents/:id) can write an ID number and stays King-only.
  if (p === '/desk/blackboard' && m === 'GET') return true;
  // Jobs from Phillip (2 Jan 2027): read the board, answer "Was this done?", share, take, undo. King's list is /king/jobs.
  if (p === '/desk/jobs' && m === 'GET') return true;
  if (/^\/desk\/jobs\/[0-9a-f-]{36}\/(answer|share|take|reopen)$/i.test(p) && m === 'POST') return true;
  if (p === '/desk/profile' && m === 'PUT') return true;
  // Staff desk 3b: own pipeline pages (outcome owed, pipeline, agents to approve, owes us money, missed calls).
  if (['/desk/owed', '/desk/pipeline', '/desk/approve', '/desk/approve/awaiting-hi', '/desk/owes', '/desk/missed', '/desk/badges'].includes(p) && m === 'GET') return true;
  // Staff Leads & WhatsApp (ops 3): read the queue, add a chat as a lead, record an outcome. Never sends.
  if (p === '/desk/pipeline/call-again' && m === 'POST') return true;
  // Phone eye on the desk lists (15 Dec 2026): one masked number, shown for 10 seconds, logged.
  if (p === '/desk/reveal-phone' && m === 'POST') return true;
  if (p === '/desk/leads' && m === 'GET') return true;
  if (m === 'POST' && (p === '/desk/leads/from-chat' || /^\/desk\/leads\/(ss:)?[0-9a-f-]{36}\/outcome$/i.test(p))) return true;
  // Team hub (ops 3c): read King's messages and the team pages, and say "Got it". King writes from /king/hub only.
  if (p === '/desk/hub' && m === 'GET') return true;
  // How-to video files and posters (every staff login, callers included).
  if (/^\/desk\/howto\/[a-z0-9-]{3,40}\.(mp4|jpg)$/.test(p) && (m === 'GET' || m === 'HEAD')) return true;
  if (p === '/desk/hub/read' && m === 'POST') return true;
  // Message from Arthur banner: read my unacknowledged notices, and say Got it.
  if (p === '/desk/notices' && m === 'GET') return true;
  if (/^\/desk\/notices\/\d+\/ack$/.test(p) && m === 'POST') return true;
  // Payslips (15 Dec 2026): my own released payslips and their files. Upload is King-only (/king/payslips).
  if (p === '/desk/payslips' && m === 'GET') return true;
  if (/^\/desk\/payslips\/\d{1,15}\/file$/.test(p) && m === 'GET') return true;
  // Rejections & lessons (ops 3c part 2): read, and suggest a lesson. Only King approves (/king/lessons).
  if (p === '/desk/lessons' && (m === 'GET' || m === 'POST')) return true;
  if (m === 'POST' && (/^\/desk\/owed\/[0-9a-f-]{36}$/i.test(p) || /^\/desk\/owes\/([0-9a-f-]{36}|pay:MK[A-Za-z0-9]+)\/chase$/i.test(p) || p === '/desk/missed' || /^\/desk\/missed\/\d+\/dismiss$/.test(p) || /^\/desk\/missed\/wa\/[0-9a-f-]{36}\/call-back$/i.test(p))) return true;
  // Record payments (5 Dec 2026): the day's MoMo payments, balance photo and transfer to the bank.
  if (p === '/desk/payments' && m === 'GET') return true;
  if (['/desk/payments/read', '/desk/payments/record'].includes(p) && m === 'POST') return true;
  if (p === '/desk/payments/find' && m === 'GET') return true;
  if (['/desk/payments/balance', '/desk/payments/transfer'].includes(p) && m === 'POST') return true;
  if (/^\/desk\/payments\/photo\/\d{4}-\d{2}-\d{2}\/[a-z_]+\/(balance|transfer)$/.test(p) && m === 'GET') return true;
  if (p === '/calling/bootstrap' && m === 'GET') return true;
  if (p === '/calling/sessions' && m === 'POST') return true;
  if (/^\/calling\/sessions\/[^/]+\/(heartbeat|task|next|end|claim|inbound|callback)$/.test(p) && m === 'POST') return true;
  if (/^\/calling\/attempts\/[^/]+\/contact$/.test(p) && m === 'GET') return true;
  // "Hi arrived?" on the call (script v2): reads stored inbound WhatsApp only, sends nothing.
  if (/^\/calling\/attempts\/[^/]+\/hi-check$/.test(p) && m === 'GET') return true;
  // Weekly agent check-in: the listings picker for the call on the caller's own screen.
  if (/^\/calling\/retention\/attempts\/[^/]+\/(listings|context)$/.test(p) && m === 'GET') return true;
  // Weekly retention calling workflow (Option A, 2 Jan 2027): queue, open/lock, photos, check, remove, undo, complete, report.
  // Settings (PUT /calling/retention-weekly/settings) stay King-only.
  if (['/calling/retention-weekly/queue', '/calling/retention-weekly/report'].includes(p) && m === 'GET') return true;
  if (/^\/calling\/retention-weekly\/properties\/[0-9a-f-]{36}\/photos$/i.test(p) && m === 'GET') return true;
  if (/^\/calling\/retention-weekly\/agents\/[0-9a-f-]{36}\/(open|release)$/i.test(p) && m === 'POST') return true;
  if (/^\/calling\/retention-weekly\/attempts\/[0-9a-f-]{36}\/(check|remove|complete)$/i.test(p) && m === 'POST') return true;
  if (/^\/calling\/retention-weekly\/removals\/[0-9a-f-]{36}\/undo$/i.test(p) && m === 'POST') return true;
  if (/^\/calling\/attempts\/[^/]+\/(sms|video-request|seeker)$/.test(p) && m === 'POST') return true;
  if (['/calling/sms-proof/parse', '/calling/sms-proof'].includes(p) && m === 'POST') return true;
  if (['/calling/meeting', '/calling/meeting/report'].includes(p) && m === 'GET') return true;
  if (p === '/calling/meeting/notes' && m === 'POST') return true;
  if (/^\/calling\/sms-proofs\/[^/]+\/image$/.test(p) && m === 'GET') return true;
  if (['/calling/search', '/calling/my-money', '/calling/lookup', '/calling/live', '/calling/connect-status'].includes(p) && m === 'GET') return true;
  if (['/calling/day-split', '/calling/housekeeping'].includes(p) && m === 'GET') return true;
  if (p === '/calling/housekeeping/done' && m === 'POST') return true;
  if (/^\/calling\/attempts\/[^/]+\/(tap|end|no-answer|wrapup|skip|pay|paid-claim)$/.test(p) && m === 'POST') return true;
  if (/^\/calling\/attempts\/[^/]+\/payment$/.test(p) && m === 'GET') return true;
  if (['/calling/plan', '/calling/cash'].includes(p) && (m === 'GET' || m === 'POST')) return true;
  if (p === '/calling/numbers' && m === 'POST') return true;
  if (['/calling/stats', '/calling/counts', '/calling/say-hi', '/calling/callback/search', '/calling/callback/recent', '/calling/feed', '/calling/report', '/calling/summary', '/calling/whatsapp', '/calling/leads', '/calling/timeline'].includes(p) && m === 'GET') return true;
  // Read-only WhatsApp conversation view (no sending anywhere on the calling screen).
  if (/^\/calling\/whatsapp\/[^/]+$/.test(p) && m === 'GET') return true;
  // A voice note in that chat, played (1 Jan 2027). Photos and videos in a chat are King's: one can be an ID.
  if (/^\/calling\/whatsapp\/voice\/[0-9a-f-]{36}$/i.test(p) && m === 'GET') return true;
  // Free days are a billing decision, King's alone (4 Dec 2026).
  if (/^\/agent-manager\/agents\/[^/]+\/free-days$/.test(p)) return false;
  if (p.startsWith('/agent-manager/')) return true;
  if (p === '/featured-rotation' && m === 'GET') return true;
  if (p === '/featured-rotation/run-once' && m === 'POST') return true;
  if (p === '/properties/live' && m === 'GET') return true;
  if (/^\/properties\/[^/]+\/featured$/.test(p) && m === 'PATCH') return true;
  if (p === '/agents' && (m === 'GET' || m === 'POST')) return true;
  if (p === '/agents/invite' || p === '/agents/direct-onboarding') return true;
  if (/^\/agents\/[^/]+\/(status|featured|greeting-name|profile-photo|profile|registration-status|public-profile-approval)$/.test(p)) return true;
  // Staff never remove agents (Arthur, 21 Nov 2026): they send King a removal
  // request with a reason. Remove and its preview are King-only. Reinstating a
  // removed agent is shared (Arthur, 15 Dec 2026: "they can reinstate an agent.
  // But what they can't do, they can't remove an agent").
  if (/^\/agents\/[^/]+\/removal-request$/.test(p) && m === 'POST') return true;
  if (/^\/agents\/[0-9a-f-]{36}\/restore$/i.test(p) && m === 'POST') return true;
  return false;
}

/**
 * Agents & owners on the staff desk (Arthur, 15 Dec 2026): callers (Ronald,
 * Zam) get the same agents view staff have: the list, opening an agent,
 * filling in details, listing actions, reinstating and asking King to remove.
 * Phone numbers reach a staff login masked (routes/adminAgentManager.js).
 * Never remove, its preview, free days or anything else King-only.
 */
const CALLER_AGENT_ACTIONS = /^\/agents\/[0-9a-f-]{36}\/(status|featured|greeting-name|profile-photo|registration-status|public-profile-approval|removal-request|restore)$/i;
function isCallerAgentsTool(path, method = 'GET') {
  const p = normalizeAdminPath(path);
  if (!isStaffSharedKingTool(p, method)) return false;
  return p.startsWith('/agent-manager/') || CALLER_AGENT_ACTIONS.test(p);
}

module.exports = {
  normalizeAdminPath,
  isStaffSharedKingTool,
  isCallerAgentsTool
};
