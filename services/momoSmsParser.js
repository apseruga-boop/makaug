'use strict';

/**
 * One reader for a MoMo / Airtel "money received" SMS, used by everything that
 * takes the text of one: Ronald pasting it (or a screenshot of it, read in the
 * browser) on Staff desk › Record payments, and the MoMo forwarder phone
 * (routes/moneySms.js › revenueService.ingestMoneySms).
 *
 * The merchant-till format (6 Dec 2026) has no payer number, only a name:
 *
 *   You have received UGX 50000 from HALIMAH NANTAMBI at 2026-12-06 14:30:16.
 *   Fee: 250. Message: Till:27248497. Transaction ID: 45659457213. Download ...
 *
 * It reads the pieces, not one fixed template, so commas ("UGX 50,000"),
 * lower case, doubled spaces, a payer number when there is one, and the older
 * "on 06/12/2026 14:30" style all work. Pure functions, no database.
 */

const UG_PHONE = /(?:\+?256|\b0)\s?7\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/;
const MERCHANT_TILL = '27248497';

const num = (v) => {
  const n = Math.round(Number(String(v == null ? '' : v).replace(/[^\d.]/g, '')));
  return Number.isFinite(n) && String(v == null ? '' : v).replace(/[^\d]/g, '') !== '' ? n : null;
};

/** "HALIMAH NANTAMBI" → "Halimah Nantambi"; keeps O'Neil, Mary-Ann, McDonald-style words readable. */
function titleCaseName(name = '') {
  return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase()
    .replace(/(^|[\s\-'’])([a-z\u00c0-\u024f])/g, (_m, sep, ch) => sep + ch.toUpperCase());
}

/** The date and time in the SMS as Kampala time (EAT, UTC+3). Keeps the seconds. ISO (UTC) or null. */
function parseSmsDateTime(text = '') {
  const t = String(text || '');
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const clock = '(?:[ T,]+(?:at\\s+)?(\\d{1,2})[:. ](\\d{2})(?:[:. ](\\d{2})(?!\\d))?\\s*([AaPp][Mm])?)?';
  let y; let mo; let d; let m;
  m = t.match(new RegExp(`\\b(20\\d{2})[-/.](\\d{1,2})[-/.](\\d{1,2})${clock}`));
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else {
    m = t.match(new RegExp(`\\b(\\d{1,2})[-/.](\\d{1,2})[-/.](20\\d{2}|\\d{2})${clock}`));
    if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000; } else {
      m = t.match(new RegExp(`\\b(\\d{1,2})[ -]([A-Za-z]{3,9})[ -,]+(20\\d{2})${clock}`));
      if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) { d = +m[1]; mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; y = +m[3]; } else m = null;
    }
  }
  if (!m || !y || !mo || !d || mo > 12 || d > 31) return null;
  let h = 12; let mi = 0; let s = 0;
  if (m[4] != null) { h = +m[4]; mi = +m[5]; s = m[6] != null ? +m[6] : 0; if (m[7]) h = (h % 12) + (/p/i.test(m[7]) ? 12 : 0); }
  if (h > 23 || mi > 59 || s > 59) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const at = new Date(`${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}+03:00`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** "2026-12-06 14:30:16 EAT" for showing back to Ronald. */
function kampalaLabel(iso) {
  if (!iso) return '';
  const k = new Date(new Date(iso).getTime() + 3 * 3600000).toISOString();
  return `${k.slice(0, 10)} ${k.slice(11, 19)} EAT`;
}

/**
 * Read one money SMS. Always returns an object; `recognised` says whether it
 * looks like a money SMS at all (an amount and a direction were found).
 */
function parseMomoSms(raw = '') {
  const text = String(raw || '').replace(/\r/g, ' ').replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  const out = {
    recognised: false, network: '', direction: 'unknown', amount_ugx: null, fee_ugx: null, net_ugx: null,
    payer_name: null, payer_name_raw: null, payer_phone: null, paid_at: null, paid_at_kampala: '',
    till: null, txn_id: null, balance_ugx: null, to_makaug: false
  };
  if (!text) return out;

  out.direction = /\b(?:you have received|received|deposit(?:ed)?|credited|payment (?:of|from)|has sent you)\b/.test(lower)
    ? 'in'
    : (/\b(?:you have sent|sent|withdr(?:awn|aw)|paid to|payment to|debited|transferred)\b/.test(lower) ? 'out' : 'unknown');

  // Amount: the first UGX figure (before any balance line and before the fee).
  const head = text.split(/new balance|bal(?:ance)?[:\s]|\bfee\b/i)[0];
  const amt = head.match(/(?:UGX|USh|Ush|Shs?)\.?\s*([\d][\d,]*(?:\.\d+)?)/i) || head.match(/([\d][\d,]{2,}(?:\.\d+)?)\s*(?:UGX|USh|Ush|Shs?)\b/i);
  out.amount_ugx = amt ? num(amt[1]) : null;

  const fee = text.match(/\bfee\b[\s:=-]*(?:UGX|USh|Ush|Shs?)?\.?\s*([\d][\d,]*(?:\.\d+)?)/i);
  out.fee_ugx = fee ? num(fee[1]) : null;
  out.net_ugx = out.amount_ugx == null ? null : Math.max(0, out.amount_ugx - (out.fee_ugx || 0));

  const till = text.match(/\b(?:till|merchant(?:\s*code)?)\b\s*(?:no\.?|number|code|#)?[\s:=-]*(\d{5,10})\b/i);
  out.till = till ? till[1] : null;

  const txn = text.match(/(?:Financial Transaction Id|Transaction\s*ID|Trans(?:action)?\.?\s*ID|Txn\s*ID|TID)[\s:.#]*([A-Z0-9][A-Z0-9.\-]{3,})/i)
    || text.match(/\bID[\s:.#]+(\d[\d.\-]{5,})/)
    || text.match(/\bRef(?:erence)?(?:\s*No)?[\s:.#]*((?=[A-Z0-9.\-]*\d)[A-Z0-9][A-Z0-9.\-]{3,})/i);
  out.txn_id = txn ? txn[1].replace(/[.\-]+$/, '').toUpperCase() : null;

  const bal = text.match(/(?:new balance|bal(?:ance)?)\s*(?:is|:)?\s*(?:UGX|USh|Ush|Shs?)?\s*([\d][\d,]*(?:\.\d+)?)/i);
  out.balance_ugx = bal ? num(bal[1]) : null;

  const phone = text.match(UG_PHONE);
  out.payer_phone = phone ? phone[0].replace(/[\s-]+/g, '') : null;

  // The payer's name: after "from", up to the time, a number in brackets or the next label.
  let name = null;
  const from = text.match(/\bfrom\s+([A-Za-z][A-Za-z .'’-]{1,70}?)(?=\s*(?:\(|,|;|:|\.\s|\.$|\s+(?:at|on|fee|message|msg|ref|reference|reason|transaction|tid|txn|id|till|bal|balance|new)\b|\s+\+?\d|$))/i);
  if (from && !/^(?:your|you|the|mtn|airtel|momo|mobile)\b/i.test(from[1])) name = from[1];
  if (!name) {
    const afterPhone = text.match(/\b(?:\+?256|0)7\d{8}\s*(?:,|-|–)\s*([A-Za-z][A-Za-z .'’-]{2,60}?)\s*(?:[.,(]|$|\s+(?:on|at|ref|reference|reason|transaction|tid|id)\b)/i);
    if (afterPhone) name = afterPhone[1];
  }
  if (name) {
    name = name.replace(/\s+/g, ' ').replace(/[ .'’-]+$/, '').trim();
    if (out.direction !== 'out' && name.length >= 2) { out.payer_name_raw = name; out.payer_name = titleCaseName(name); }
  }

  out.paid_at = parseSmsDateTime(text);
  out.paid_at_kampala = kampalaLabel(out.paid_at);
  out.network = /airtel/.test(lower) ? 'airtel' : (/\bmtn\b|momo|mobile\s?money|y'ello/.test(lower) ? 'mtn' : (/\bTID\b/.test(text) ? 'airtel' : (/financial transaction id/i.test(text) ? 'mtn' : (out.till || /transaction id/i.test(text) ? 'mtn' : ''))));
  out.to_makaug = /makaug/i.test(text) || out.till === MERCHANT_TILL || text.includes(MERCHANT_TILL);
  out.recognised = Boolean(out.amount_ugx && out.direction !== 'unknown');
  return out;
}

module.exports = { parseMomoSms, parseSmsDateTime, titleCaseName, kampalaLabel, MERCHANT_TILL, UG_PHONE };
