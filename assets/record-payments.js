/* Staff desk › Payments › Record payments (Arthur, 5 Dec 2026, design B2).
 * Left: every MoMo payment with its SMS proof. The screenshot is read for free in the
 * browser (Tesseract.js, same reader as the calling screen) and saved through the same
 * proof path, so King still approves each payment claim exactly as before.
 * Right: today's balance (opening + recorded = should be, against the balance photo),
 * the transfer to the company bank (Absa UGX) and King's daily "money arrived" check.
 * Every label is a fixed phrase in the site language packs (all 9 languages); numbers
 * sit in their own elements so the phrases still match. Phones show the last 3 digits only. */
(function () {
  'use strict';
  if (window.makaugRecordPayments) return;
  var VER = '20261206-rp3';
  var S = { day: '', account: '', data: null, pay: {}, bal: {}, xfer: {}, busy: false, host: null, person: '' };
  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(v) { return Number(v || 0).toLocaleString('en-GB'); }
  function ugx(v) { return v == null ? '—' : 'UGX ' + fmt(v); }
  function digits(v) { return String(v || '').replace(/\D/g, ''); }
  function masked(v) { var d = digits(v); return d.length >= 3 ? '•••' + d.slice(-3) : ''; }
  function time(iso) { if (!iso) return ''; try { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }); } catch (x) { return ''; } }
  function niceDay(day) { var p = String(day || '').split('-'); if (p.length < 3) return ''; return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function kampalaToday() { return new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); }
  function addDays(day, n) { var d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function api(path, opts) {
    opts = opts || {};
    var h = { Accept: 'application/json' };
    if (typeof window.adminAuthHeaders === 'function') { try { Object.assign(h, window.adminAuthHeaders()); } catch (x) { /* cookie auth */ } }
    if (opts.body) h['Content-Type'] = 'application/json';
    return fetch('/api/admin' + path, { method: opts.method || 'GET', credentials: 'same-origin', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || j.ok === false) { var e = new Error(j.error || j.message || ('Error ' + r.status)); e.status = r.status; throw e; } return j.data !== undefined ? j.data : j; });
    });
  }
  var CSS = [
    '.rp-two{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:12px;align-items:start}@media(max-width:900px){.rp-two{grid-template-columns:minmax(0,1fr)}}',
    '.rp-side>.sd-card{margin-bottom:12px}.rp-side>.sd-card.rp-main{border:2px solid #15603f}',
    '.rp-add{background:#f0fdf4;border:1px dashed #16a34a;border-radius:12px;padding:12px;margin:10px 0}',
    '.rp-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:640px){.rp-grid{grid-template-columns:1fr}}',
    '.rp-grid label,.rp-lab{display:grid;gap:4px;font-size:12px;font-weight:800;color:#334155}',
    '.rp-in{border:1px solid #cbd5e1;border-radius:10px;padding:10px;font-size:15px;font-weight:600;background:#fff;color:#0f172a;width:100%;box-sizing:border-box}',
    '.rp-drop{display:flex;gap:12px;align-items:center;border:2px dashed #94a3b8;border-radius:12px;padding:10px;background:#fff;cursor:pointer;margin-bottom:10px}',
    '.rp-drop img{width:72px;height:96px;object-fit:cover;border-radius:8px;border:1px solid #e2e8f0}.rp-drop .ph{width:72px;height:96px;border-radius:8px;background:#f1f5f9;display:grid;place-items:center;font-size:28px;flex:0 0 72px}',
    '.rp-eq{display:grid;gap:6px;font-size:14px}.rp-eq div{display:flex;justify-content:space-between;gap:10px}.rp-eq .tot{border-top:2px solid #0f172a;padding-top:6px;font-weight:900}',
    '.rp-eq .bad{color:#b45309;font-weight:900}.rp-eq .good{color:#166534;font-weight:900}',
    '.rp-tag{display:inline-block;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:900;white-space:nowrap}.rp-tag.ok{background:#dcfce7;color:#166534}.rp-tag.amber{background:#fef3c7;color:#92400e}.rp-tag.red{background:#ffe4e6;color:#be123c}.rp-tag.grey{background:#e2e8f0;color:#334155}',
    '.rp-chips{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.rp-chip{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:6px 12px;font-weight:800;font-size:13px;cursor:pointer;color:#0f172a}.rp-chip.on{background:#14532d;border-color:#14532d;color:#fff}',
    '.rp-msg{font-size:13px;font-weight:700;min-height:18px;margin-top:6px}.rp-msg.err{color:#be123c}.rp-msg.ok{color:#166534}',
    '.rp-step{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#15603f;color:#fff;font-size:12px;font-weight:900;margin-right:6px}',
    '.rp-help{font-size:12px;color:#64748b;margin:4px 0 0}.rp-scroll{overflow-x:auto}',
    'textarea.rp-in{resize:vertical;font-family:inherit;font-weight:500}',
    '.rp-read{background:#fff;border:2px solid #15603f;border-radius:12px;padding:10px;margin:10px 0}.rp-facts{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;margin-top:6px}@media(max-width:640px){.rp-facts{grid-template-columns:1fr}}',
    '.rp-fact{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #e2e8f0;padding:4px 0;font-size:14px}.rp-fact span{color:#475569}.rp-fact b{text-align:right;white-space:nowrap}.rp-fact.wide{grid-column:1/-1}',
    '.rp-who{margin-top:12px;border-top:1px solid #bbf7d0;padding-top:10px}.rp-person{display:flex;justify-content:space-between;align-items:center;gap:10px;border:1px solid #cbd5e1;background:#fff;border-radius:12px;padding:8px 10px;margin-top:8px}.rp-person.strong{border:2px solid #16a34a}',
    '.rp-why{display:inline-block;background:#f1f5f9;border-radius:6px;padding:1px 7px;font-size:11px;font-weight:700;color:#334155;margin:3px 4px 0 0}.rp-why.amber{background:#fef3c7;color:#92400e}'
  ].join('\n');
  function injectCss() { if (q('#rp-css')) return; var st = document.createElement('style'); st.id = 'rp-css'; st.textContent = CSS; document.head.appendChild(st); }

  // ---- free OCR in the browser (same files as the calling screen) ----
  var OCR = null;
  function loadTesseract() {
    if (OCR) return OCR;
    OCR = new Promise(function (resolve, reject) {
      if (window.Tesseract) return resolve(window.Tesseract);
      var sc = document.createElement('script'); sc.src = '/vendor/tesseract/tesseract.min.js'; sc.async = true;
      sc.onload = function () { resolve(window.Tesseract); }; sc.onerror = function () { OCR = null; reject(new Error('The text reader could not load. Type the details by hand.')); };
      document.head.appendChild(sc);
    });
    return OCR;
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onerror = function () { reject(new Error('Could not read that file.')); };
      r.onload = function () {
        var img = new Image();
        img.onload = function () { var max = 1800; var sc = Math.min(1, max / Math.max(img.width, img.height)); var c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); resolve(c.toDataURL('image/jpeg', 0.88)); };
        img.onerror = function () { reject(new Error('That is not a picture. Use a PNG or JPG screenshot.')); };
        img.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  function readText(dataUrl) {
    return loadTesseract().then(function (T) { return T.recognize(dataUrl, 'eng', { workerPath: '/vendor/tesseract/worker.min.js', corePath: '/vendor/tesseract/core', langPath: '/vendor/tesseract/lang' }); })
      .then(function (r) { return { text: (r && r.data && r.data.text) || '', confidence: r && r.data ? r.data.confidence : null }; });
  }
  function balanceFrom(text) {
    var t = String(text || '').replace(/U\s*G\s*X/gi, 'UGX').replace(/\s+/g, ' ');
    var m = t.match(/bal(?:ance)?[^0-9]{0,40}?(?:UGX|USh|Shs?)?\.?\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (m) return Math.round(Number(m[1].replace(/,/g, '')));
    var all = []; t.replace(/(?:UGX|USh|Shs?)\.?\s*([\d,]+)/gi, function (_a, v) { all.push(Number(v.replace(/,/g, ''))); return _a; });
    return all.length ? Math.max.apply(null, all) : null;
  }

  // ---- drawing ----
  function tag(cls, text) { return '<span class="rp-tag ' + cls + '">' + esc(text) + '</span>'; }
  function row(label, value, cls) { return '<div><span>' + esc(label) + '</span><b' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</b></div>'; }
  function draw() {
    var d = S.data; var host = S.host; if (!host || !d) return;
    var today = d.today; var isToday = d.day === today;
    var accts = (d.accounts || []).length > 1 ? '<label class="rp-lab" style="max-width:260px">MoMo account<select class="rp-in" data-rp-account>' + d.accounts.map(function (a) { return '<option value="' + esc(a.key) + '"' + (a.key === d.account.key ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></label>' : '';
    var pays = (d.payments || []).map(function (p) {
      return '<tr data-rp-pay><td>' + esc(time(p.at)) + '</td><td><b>' + esc(ugx(p.amount_ugx)) + '</b></td><td>' + esc(p.payer_name || p.payer || '—') + (p.payer_name && p.payer ? ' <span class="sd-muted">' + esc(p.payer) + '</span>' : '') + (p.fee_ugx ? ' <span class="sd-muted">(-' + esc(fmt(p.fee_ugx)) + ')</span>' : '') + '</td><td>' + esc(p.for_name || p.for_phone || '—') + '</td><td>'
        + (p.proof ? tag('ok', '✓ SMS proof') : tag('amber', 'No SMS proof')) + ' ' + (p.status === 'confirmed' ? tag('ok', 'Confirmed by King') : p.status === 'in the ledger' ? tag('grey', 'In the ledger') : tag('grey', 'Waiting for King')) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="sd-muted">No payments recorded yet.</td></tr>';
    var b = d.balance; var t = d.transfer; var chk = d.bank_check || {};
    var diffCls = d.difference_ugx == null ? '' : (d.mismatch ? 'bad' : 'good');
    var diffTxt = d.difference_ugx == null ? '—' : (d.difference_ugx > 0 ? '+' : d.difference_ugx < 0 ? '−' : '') + fmt(Math.abs(d.difference_ugx)) + (d.mismatch ? ' ⚠' : ' ✓');
    var checkTag = chk.status === 'arrived' ? tag('ok', '✓ Money arrived') : chk.status === 'not_arrived' ? tag('red', '✗ Not arrived') : chk.status === 'waiting' ? tag('amber', '⏳ Waiting for King to check the bank') : tag('grey', 'No transfer yet');
    host.innerHTML = '<div class="sd-page" data-rp-page>'
      + '<div class="sd-row"><div><h1 class="sd-h1">🧾 Record payments</h1><p class="sd-muted" style="margin:4px 0 0"><span>' + esc(d.account.name) + '</span> · <span>' + esc(niceDay(d.day)) + '</span></p></div>' + accts + '</div>'
      + '<div class="rp-chips"><button type="button" class="rp-chip' + (isToday ? ' on' : '') + '" data-rp-day="' + esc(today) + '">Today</button><button type="button" class="rp-chip' + (d.day === addDays(today, -1) ? ' on' : '') + '" data-rp-day="' + esc(addDays(today, -1)) + '">Yesterday</button></div>'
      + '<div class="rp-two"><div>'
      // Left: payments
      + '<div class="sd-card"><div class="sd-row"><h3 style="margin:0"><span class="rp-step">1</span><span>Payments today</span></h3><b data-rp-total>' + esc(ugx(d.recorded_ugx)) + '</b></div>'
      + addBox()
      + '<div class="rp-scroll"><table class="sd-table" data-rp-pays><tr><th>Time</th><th>Amount</th><th>Payer</th><th>Paid for</th><th>Proof</th></tr>' + pays + '</table></div></div>'
      + '</div><div class="rp-side">'
      // Right: balance
      + '<div class="sd-card rp-main" data-rp-balance><h3><span class="rp-step">2</span><span>End of day balance</span></h3><div class="rp-eq">'
      + row('Opening balance', d.opening_ugx == null ? '—' : esc(fmt(d.opening_ugx)))
      + row('Payments recorded', esc(fmt(d.recorded_ugx)) + ' <span class="sd-muted">(' + (d.payments || []).length + ')</span>')
      + (d.fees_ugx ? row('Fees taken by MoMo', '−' + esc(fmt(d.fees_ugx))) : '')
      + '<div class="tot"><span>Should be</span><b>' + (d.expected_ugx == null ? '—' : esc(fmt(d.expected_ugx))) + '</b></div>'
      + row('Photo reads', b ? esc(fmt(b.ugx)) : '—')
      + row('Difference', esc(diffTxt), diffCls) + '</div>'
      + (d.opening_ugx == null ? '<p class="rp-help">First day: today’s photo becomes the opening balance for tomorrow.</p>' : '')
      + (d.mismatch ? '<div class="sd-banner behind" style="margin:10px 0;padding:8px 10px;border-radius:10px;font-size:13px;font-weight:700">⚠ The photo does not match the payments recorded. Check for a missing payment or money that went out. King sees this.</div>' : '')
      + '<div class="rp-drop" data-rp-pick="bal" style="margin-top:10px">' + (S.bal.img ? '<img alt="" src="' + esc(S.bal.img) + '">' : '<span class="ph">📷</span>') + '<div><b>Photo of the MoMo balance</b><p class="rp-help">Take it at the end of the day, before the transfer.</p><div class="rp-msg" data-rp-balmsg-read></div></div></div>'
      + '<label class="rp-lab">Balance on the photo (UGX)<input class="rp-in" inputmode="numeric" data-rp-bal value="' + esc(S.bal.ugx != null ? S.bal.ugx : (b ? b.ugx : '')) + '"></label>'
      + '<div style="margin-top:8px"><button type="button" class="sd-btn" data-rp-save-bal>Save balance</button></div><div class="rp-msg" data-rp-balmsg></div>'
      + (b ? '<p class="rp-help"><span>Saved at</span> <span>' + esc(time(b.at)) + '</span></p>' : '') + '</div>'
      // Transfer
      + '<div class="sd-card" data-rp-transfer><h3><span class="rp-step">3</span><span>Transfer to the company bank</span></h3><div class="rp-eq">' + row('Send to', esc(d.bank.name)) + (t ? row('Amount sent', esc(ugx(t.ugx))) + row('Reference', esc(t.ref)) : '') + '</div>'
      + (t ? '<p class="rp-help"><span>Saved at</span> <span>' + esc(time(t.at)) + '</span></p>' : '')
      + (chk.status === 'arrived' ? '' : '<div class="rp-grid" style="margin-top:10px"><label>Amount sent (UGX)<input class="rp-in" inputmode="numeric" data-rp-xamt value="' + esc(S.xfer.amount || '') + '"></label><label>Transfer reference<input class="rp-in" data-rp-xref value="' + esc(S.xfer.ref || '') + '"></label></div>'
      + '<div class="rp-drop" data-rp-pick="xfer" style="margin-top:10px">' + (S.xfer.img ? '<img alt="" src="' + esc(S.xfer.img) + '">' : '<span class="ph">🏦</span>') + '<div><b>Transfer message (optional)</b><p class="rp-help">A screenshot of the message that confirms the transfer.</p></div></div>'
      + '<button type="button" class="sd-btn" data-rp-save-xfer>' + (t ? 'Change transfer' : 'Log transfer') + '</button><div class="rp-msg" data-rp-xmsg></div>') + '</div>'
      // Daily check
      + '<div class="sd-card" data-rp-check><h3><span class="rp-step">4</span><span>Daily check</span></h3>' + checkTag + '<p class="rp-help">King checks the bank every morning and ticks it here.</p>' + (chk.note ? '<p class="rp-help">' + esc(chk.note) + '</p>' : '') + '</div>'
      + '</div></div></div>';
    bind();
  }
  function msg(sel, text, ok) { var el = q(sel, S.host); if (!el) return; el.textContent = text || ''; el.className = 'rp-msg ' + (ok ? 'ok' : (text ? 'err' : '')); }

  // ---- the add box: paste the SMS, see what was read, pick who paid, save ----
  function pill(label, value, cls) { return '<div class="rp-fact' + (cls ? ' ' + cls : '') + '"><span>' + esc(label) + '</span><b>' + value + '</b></div>'; }
  function personLine(c, on) {
    var tagKind = c.kind === 'owner' ? 'Listing owner' : 'Agent';
    var facts = (c.reasons || []).map(function (r) { return '<span class="rp-why">' + esc(r) + '</span>'; }).join('')
      + (c.owed_ugx ? '<span class="rp-why amber"><span>Owes</span> <b>' + esc(ugx(c.owed_ugx)) + '</b></span>' : '')
      + (c.paid_until ? '<span class="rp-why"><span>Paid until</span> <b>' + esc(c.paid_until) + '</b></span>' : '');
    return '<div class="rp-person' + (c.strength === 'strong' ? ' strong' : '') + '" data-rp-person="' + esc(c.token) + '"><div><b>' + esc(c.name || '—') + '</b> ' + tag('grey', tagKind) + (c.phone ? ' <span class="sd-muted">' + esc(c.phone) + '</span>' : '')
      + (c.listing ? '<div class="sd-muted" style="font-size:12px">' + esc(c.listing) + '</div>' : '') + '<div>' + facts + '</div></div>'
      + '<button type="button" class="sd-btn" data-rp-choose="' + esc(c.token) + '">' + (on ? '✓ ' : '') + 'This is them</button></div>';
  }
  function whoBlock() {
    var P = S.pay; var out = '<div class="rp-who" data-rp-who-block><b>Who is this payment for?</b>';
    if (P.who) {
      out += '<div class="rp-person strong" data-rp-chosen><div><span class="rp-tag ok">✓ Chosen</span> <b>' + esc(P.who.name || '') + '</b>' + (P.who.phone ? ' <span class="sd-muted">' + esc(P.who.phone) + '</span>' : '') + '</div><button type="button" class="sd-btn ghost" data-rp-unchoose>Change</button></div></div>';
      return out;
    }
    var sug = P.sugg || [];
    if (P.read && sug.length) out += '<p class="rp-help">Suggested from the name on the SMS. Check it, then tap the right one.</p>' + sug.map(function (c) { return personLine(c, false); }).join('');
    else if (P.read) out += '<p class="rp-help">No name matched. Search below or type their phone number.</p>';
    out += '<label class="rp-lab" style="margin-top:8px">Search an agent or owner by name or number<span style="display:flex;gap:6px"><input class="rp-in" data-rp-q value="' + esc(P.q || '') + '"><button type="button" class="sd-btn ghost" data-rp-search>Search</button></span></label>';
    if (P.results) out += P.results.length ? P.results.map(function (c) { return personLine(c, false); }).join('') : '<p class="rp-help">No one found. Try another spelling or type a phone number.</p>';
    out += '<label class="rp-lab" style="margin-top:8px">Agent or owner phone number<input class="rp-in" inputmode="tel" data-rp-f="for_phone" value=""></label><span class="rp-help">Only if you know their number. Leave it empty if you picked someone above.</span></div>';
    return out;
  }
  function addBox() {
    var P = S.pay; var r = P.parsed || {};
    var read = '';
    if (P.read) {
      read = '<div class="rp-read" data-rp-read><b>What I read</b><div class="rp-facts">'
        + pill('Name on the SMS', esc(P.sender_name || '—'))
        + pill('Amount', esc(ugx(P.amount_ugx)))
        + pill('Fee', esc(P.fee_ugx ? ugx(P.fee_ugx) : '—'))
        + pill('Net after fee', esc(P.amount_ugx ? ugx(Math.max(0, Number(P.amount_ugx) - Number(P.fee_ugx || 0))) : '—'))
        + pill('Time (Kampala)', esc(P.paid_at_kampala || '—'), 'wide')
        + pill('Till', esc(P.till || '—'))
        + pill('Transaction ID', esc(P.txn_id || '—'))
        + '</div></div>';
    }
    var dup = P.dup ? '<div class="sd-banner behind rp-dup" data-rp-dup style="margin:8px 0;padding:8px 10px;border-radius:10px;font-size:13px;font-weight:700"><span>This payment is already recorded</span> <span class="sd-muted">' + esc(P.dup.replace(/^already /, '')) + '</span></div>' : '';
    return '<div class="rp-add" data-rp-add>'
      + '<label class="rp-lab">Paste the SMS text<textarea class="rp-in" rows="3" data-rp-text placeholder="">' + esc(P.text || '') + '</textarea></label>'
      + '<p class="rp-help">Paste the MoMo message here. Everything fills in by itself.</p>'
      + '<div style="margin:6px 0 10px"><button type="button" class="sd-btn ghost" data-rp-read-btn>Read the text</button><span class="rp-msg" data-rp-paymsg-read style="display:inline-block;margin-left:8px"></span></div>'
      + '<div class="rp-drop" data-rp-pick="pay">' + (P.img ? '<img alt="" src="' + esc(P.img) + '">' : '<span class="ph">📩</span>') + '<div><b>SMS proof screenshot</b><p class="rp-help">Or tap here and choose the screenshot of the MoMo message.</p></div></div>'
      + dup + read
      + '<div class="rp-grid"><label>Amount received (UGX)<input class="rp-in" inputmode="numeric" data-rp-f="amount_ugx" value="' + esc(P.amount_ugx || '') + '"></label>'
      + '<label>Fee (UGX)<input class="rp-in" inputmode="numeric" data-rp-f="fee_ugx" value="' + esc(P.fee_ugx || '') + '"></label>'
      + '<label>Transaction ID<input class="rp-in" data-rp-f="txn_id" value="' + esc(P.txn_id || '') + '"></label>'
      + '<label>Name on the SMS<input class="rp-in" data-rp-f="sender_name" value="' + esc(P.sender_name || '') + '"></label>'
      + '<label style="grid-column:1/-1">Date and time on the SMS<input class="rp-in" type="datetime-local" step="1" data-rp-f="paid_at" value="' + esc(P.paid_local || '') + '"></label></div>'
      + whoBlock()
      + '<div style="margin-top:10px"><button type="button" class="sd-btn" data-rp-save-pay>Save payment</button></div><div class="rp-msg" data-rp-paymsg></div></div>';
  }
  function applyRead(d) {
    var x = d.parsed || {};
    var P = S.pay;
    P.read = Boolean(d.read); P.dup = d.duplicate || ''; P.sugg = d.suggestions || []; P.results = null;
    if (d.read) {
      P.amount_ugx = x.amount_ugx || ''; P.fee_ugx = x.fee_ugx || ''; P.txn_id = x.txn_id || ''; P.sender_name = x.sender_name || '';
      P.till = x.till || ''; P.network = x.network || ''; P.paid_at = x.paid_at || ''; P.paid_local = x.paid_at ? toLocal(x.paid_at) : ''; P.paid_at_kampala = x.paid_at_kampala || '';
    }
  }
  function readNow() {
    keepInputs(); var P = S.pay; var text = (P.text || '').trim();
    if (!text) return msg('[data-rp-paymsg-read]', 'Paste the SMS text first.');
    msg('[data-rp-paymsg-read]', 'Reading…', true);
    return api('/desk/payments/read', { method: 'POST', body: { text: text } }).then(function (d) {
      if (P.text.trim() !== text) return;
      P.lastRead = text; applyRead(d); draw(); msg('[data-rp-paymsg-read]', d.read ? 'Read. Check the numbers.' : 'Could not read that text. Type the details.', d.read);
    }, function (e) { msg('[data-rp-paymsg-read]', e.message); });
  }
  function choose(token) {
    var c = (S.pay.sugg || []).concat(S.pay.results || []).filter(function (x) { return x.token === token; })[0];
    if (!c) return; S.pay.who = { token: c.token, name: c.name, phone: c.phone }; keepInputs(); draw();
  }
  function search() {
    var inp = q('[data-rp-q]', S.host); S.pay.q = inp ? inp.value : ''; if (S.pay.q.trim().length < 2) return;
    api('/desk/payments/find?q=' + encodeURIComponent(S.pay.q)).then(function (d) { keepInputs(); S.pay.results = d.results || []; draw(); var i2 = q('[data-rp-q]', S.host); if (i2) i2.focus(); }, function (e) { msg('[data-rp-paymsg]', e.message); });
  }

  function pickFile(kind) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      shrink(f).then(function (img) {
        if (kind === 'xfer') { S.xfer.img = img; keepInputs(); draw(); return; }
        if (kind === 'bal') { S.bal.img = img; S.bal.text = ''; keepInputs(); draw(); msg('[data-rp-balmsg-read]', 'Reading the photo…', true); }
        else { S.pay.img = img; S.pay.text = ''; keepInputs(); draw(); msg('[data-rp-paymsg-read]', 'Reading the screenshot…', true); }
        return readText(img).then(function (r) {
          if (kind === 'bal') {
            S.bal.text = r.text; S.bal.conf = r.confidence; var v = balanceFrom(r.text);
            if (v != null) { S.bal.ugx = v; keepInputs(['bal']); draw(); msg('[data-rp-balmsg-read]', 'Read. Check the number.', true); } else msg('[data-rp-balmsg-read]', 'Could not read the balance. Type it.');
            return;
          }
          S.pay.text = r.text; S.pay.conf = r.confidence; draw(); return readNow();
        });
      }).catch(function (e) { msg(kind === 'bal' ? '[data-rp-balmsg-read]' : '[data-rp-paymsg-read]', e.message); });
    };
    inp.click();
  }
  function toLocal(iso) { var d = new Date(new Date(iso).getTime() + 3 * 3600000); return d.toISOString().slice(0, 19); }
  function fromLocal(v) { if (!v) return ''; var s = v.length <= 16 ? v + ':00' : v; return new Date(s + '+03:00').toISOString(); }
  // Keep what was typed when the page redraws (skip the fields just filled from a reading).
  function keepInputs(skip) {
    skip = skip || [];
    qa('[data-rp-f]', S.host).forEach(function (i) {
      var k = i.getAttribute('data-rp-f'); if (skip.indexOf(k) >= 0 || !i.value) return;
      if (k === 'paid_at') { S.pay.paid_local = i.value; S.pay.paid_at = fromLocal(i.value); } else S.pay[k] = i.value;
    });
    var tx = q('[data-rp-text]', S.host); if (tx) S.pay.text = tx.value;
    var bi = q('[data-rp-bal]', S.host); if (bi && bi.value && skip.indexOf('bal') < 0) S.bal.ugx = bi.value;
    var xa = q('[data-rp-xamt]', S.host); if (xa && xa.value) S.xfer.amount = xa.value;
    var xr = q('[data-rp-xref]', S.host); if (xr && xr.value) S.xfer.ref = xr.value;
  }
  function savePay() {
    keepInputs(); var P = S.pay;
    if (!(P.text || '').trim() && !P.img) return msg('[data-rp-paymsg]', 'Paste the SMS text first.');
    var who = P.who ? { token: P.who.token } : (digits(P.for_phone).length >= 9 ? { phone: P.for_phone } : null);
    if (!who) return msg('[data-rp-paymsg]', 'Pick who this payment is for, or type their phone number.');
    var btn = q('[data-rp-save-pay]', S.host); if (btn) btn.disabled = true;
    api('/desk/payments/record', { method: 'POST', body: { confirmed: true, who: who, text: P.text || '', image: P.img || '', ocr_confidence: P.conf,
      fields: { amount_ugx: P.amount_ugx, fee_ugx: P.fee_ugx, txn_id: P.txn_id, paid_at: P.paid_at, sender_name: P.sender_name, till: P.till, network: P.network } } })
      .then(function (r) { S.pay = {}; if (r && r.account) S.account = r.account; return load(true).then(function () { msg('[data-rp-paymsg]', 'Saved. King will confirm it.', true); }); },
        function (e) { if (btn) btn.disabled = false; msg('[data-rp-paymsg]', e.message); });
  }
  function saveBal() {
    keepInputs();
    if (!S.bal.img) return msg('[data-rp-balmsg]', 'Add the photo of the MoMo balance.');
    var btn = q('[data-rp-save-bal]', S.host); if (btn) btn.disabled = true;
    api('/desk/payments/balance', { method: 'POST', body: { day: S.data.day, account: S.data.account.key, image: S.bal.img, ocr_text: S.bal.text || '', ocr_confidence: S.bal.conf, balance_ugx: S.bal.ugx } })
      .then(function (d) { S.bal = {}; S.data = d; draw(); msg('[data-rp-balmsg]', d.mismatch ? 'Saved. It does not match: King will see it.' : 'Saved.', !d.mismatch); },
        function (e) { if (btn) btn.disabled = false; msg('[data-rp-balmsg]', e.message); });
  }
  function saveXfer() {
    keepInputs();
    var btn = q('[data-rp-save-xfer]', S.host); if (btn) btn.disabled = true;
    api('/desk/payments/transfer', { method: 'POST', body: { day: S.data.day, account: S.data.account.key, amount_ugx: S.xfer.amount, reference: S.xfer.ref, image: S.xfer.img || '' } })
      .then(function (d) { S.xfer = {}; S.data = d; draw(); msg('[data-rp-xmsg]', 'Saved. King will check the bank tomorrow morning.', true); },
        function (e) { if (btn) btn.disabled = false; msg('[data-rp-xmsg]', e.message); });
  }
  function bind() {
    var h = S.host;
    qa('[data-rp-pick]', h).forEach(function (el) { el.onclick = function () { pickFile(el.getAttribute('data-rp-pick')); }; });
    qa('[data-rp-day]', h).forEach(function (el) { el.onclick = function () { S.day = el.getAttribute('data-rp-day'); load(); }; });
    var ac = q('[data-rp-account]', h); if (ac) ac.onchange = function () { S.account = ac.value; load(); };
    var tx = q('[data-rp-text]', h);
    if (tx) {
      var t = null; var kick = function () { clearTimeout(t); t = setTimeout(function () { keepInputs(); if ((S.pay.text || '').trim().length > 20 && S.pay.text.trim() !== S.pay.lastRead) readNow(); }, 700); };
      tx.addEventListener('paste', kick); tx.addEventListener('input', kick);
    }
    var rb = q('[data-rp-read-btn]', h); if (rb) rb.onclick = readNow;
    qa('[data-rp-choose]', h).forEach(function (el) { el.onclick = function () { choose(el.getAttribute('data-rp-choose')); }; });
    var uc = q('[data-rp-unchoose]', h); if (uc) uc.onclick = function () { keepInputs(); S.pay.who = null; draw(); };
    var sb = q('[data-rp-search]', h); if (sb) sb.onclick = search;
    var sq = q('[data-rp-q]', h); if (sq) sq.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); search(); } };
    var fp = q('[data-rp-f="for_phone"]', h); if (fp) fp.onchange = function () { S.pay.for_phone = fp.value; };
    var a = q('[data-rp-save-pay]', h); if (a) a.onclick = savePay;
    var b = q('[data-rp-save-bal]', h); if (b) b.onclick = saveBal;
    var c = q('[data-rp-save-xfer]', h); if (c) c.onclick = saveXfer;
  }
  function load(silent) {
    if (!S.host) return Promise.resolve();
    if (!silent && !S.data) S.host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">🧾 Record payments</h1><p class="sd-muted">Loading…</p></div>';
    var qs = '?day=' + encodeURIComponent(S.day || kampalaToday()) + (S.account ? '&account=' + encodeURIComponent(S.account) : '');
    return api('/desk/payments' + qs).then(function (d) { S.data = d; S.day = d.day; S.account = d.account.key; draw(); },
      function (e) { S.host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">🧾 Record payments</h1><div class="sd-card">' + esc(e.message) + '</div></div>'; });
  }
  window.makaugRecordPayments = {
    version: VER,
    mount: function (host, ctx) { injectCss(); S.host = host; S.person = (ctx && ctx.person) || ''; S.data = null; return load(); },
    balanceFrom: balanceFrom
  };
})();
