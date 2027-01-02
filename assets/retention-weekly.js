(function () {
  'use strict';

  var WA_DISPLAY = '0780 863 394';

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function kampalaPartOfDay() {
    try {
      var h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Kampala' }).format(new Date())) % 24;
      if (h < 12) return 'morning';
      if (h < 17) return 'afternoon';
      return 'evening';
    } catch (_) {
      return 'morning';
    }
  }

  function fmtPrice(p) {
    if (p.price_on_application || p.price == null || Number(p.price) === 0) return 'POA';
    var v = Number(p.price);
    var cur = p.price_currency || 'UGX';
    var s = cur + ' ' + (v >= 1e9 ? (v / 1e9).toFixed(2) + 'bn' : v >= 1e6 ? Math.round(v / 1e6) + 'M' : v.toLocaleString('en-US'));
    if (p.price_period === 'acre') s += ' /acre';
    else if (p.price_period === 'plot') s += ' /plot';
    else if (p.price_period === 'month') s += ' /mo';
    return s;
  }

  function fmtShortDate(iso) {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Kampala' }).format(new Date(iso));
    } catch (_) {
      return String(iso).slice(0, 10);
    }
  }

  function fmtDayTime(iso) {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }).format(new Date(iso));
    } catch (_) {
      return String(iso).slice(0, 16);
    }
  }

  function injectCss() {
    if (q('#mkr-css')) return;
    var s = document.createElement('style');
    s.id = 'mkr-css';
    s.textContent = [
      '.mkr-root{font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,"Noto Sans Arabic",sans-serif;color:#111827;font-size:12.5px;padding:10px;background:#f1f5f9;min-height:calc(100vh - 64px)}',
      '.mkr-subbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:8px 12px;margin-bottom:10px}',
      '.mkr-cov{min-width:210px;flex:1;max-width:340px}.mkr-cov b{font-size:13px}.mkr-bar{height:6px;background:#e2e8f0;border-radius:4px;overflow:hidden;margin-top:3px}.mkr-bar i{display:block;height:100%;background:#10b981;transition:width .2s}',
      '.mkr-wrap{display:grid;grid-template-columns:235px minmax(0,1fr) 320px;gap:10px;align-items:start}',
      '.mkr-panel{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px;min-width:0}',
      '.mkr-panel h4{margin:0 0 2px;font-size:13px;font-weight:900;color:#0f172a}',
      '.mkr-muted{color:#64748b;font-size:11px}',
      '.mkr-qlist{max-height:calc(100vh - 220px);overflow-y:auto;margin-top:4px}',
      '.mkr-qi{display:flex;gap:7px;align-items:center;padding:6px 7px;border-radius:8px;border:1px solid transparent;cursor:pointer;width:100%;text-align:start;background:transparent;font:inherit;color:inherit}',
      '.mkr-qi:hover{background:#f8fafc}.mkr-qi.on{background:#ecfdf5;border-color:#6ee7b7}.mkr-qi.done{opacity:.65}.mkr-qi.locked{background:#fffbeb;border-color:#fde68a}',
      '.mkr-qi .n{font-weight:700;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.mkr-av{width:28px;height:28px;border-radius:50%;background:#e2e8f0;color:#475569;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;flex:none;overflow:hidden}',
      '.mkr-av img{width:100%;height:100%;object-fit:cover}',
      '.mkr-tag{display:inline-block;border-radius:999px;padding:2px 7px;font-size:10.5px;font-weight:700;background:#f1f5f9;color:#475569;white-space:nowrap}',
      '.mkr-tag.red{background:#fef2f2;color:#b91c1c}.mkr-tag.amber{background:#fffbeb;color:#b45309}.mkr-tag.green{background:#ecfdf5;color:#047857}.mkr-tag.blue{background:#eff6ff;color:#1d4ed8}',
      '.mkr-agent{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.mkr-agent img.ph{width:54px;height:54px;border-radius:12px;object-fit:cover;flex:none;background:#e2e8f0}',
      '.mkr-agent .ph-init{width:54px;height:54px;border-radius:12px;background:#e2e8f0;color:#334155;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:20px;flex:none}',
      '.mkr-agent h3{margin:0;font-size:16px;font-weight:900;color:#064e3b}',
      '.mkr-miss{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;align-items:center}',
      '.mkr-btn{border:0;border-radius:9px;padding:6px 11px;font-weight:800;font-size:12px;cursor:pointer;background:#f3f4f6;color:#111827;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-family:inherit;text-decoration:none;white-space:nowrap}',
      '.mkr-btn.go{background:#047857;color:#fff}.mkr-btn.call{background:#16a34a;color:#fff}.mkr-btn.sm{padding:4px 8px;font-size:11.5px;border-radius:7px}',
      '.mkr-btn.ghost{background:#fff;border:1px solid #cbd5e1;color:#111827}.mkr-btn.danger{background:#fff;border:1px solid #fca5a5;color:#b91c1c}',
      '.mkr-btn.danger-solid{background:#b91c1c;color:#fff}.mkr-btn.ok{background:#047857;color:#fff;border:1px solid #047857}',
      '.mkr-btn:disabled,.mkr-btn.lock{background:#e2e8f0;color:#64748b;cursor:not-allowed;border-color:#e2e8f0}',
      '.mkr-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:6px}',
      '.mkr-tile{border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:#fff;display:flex;flex-direction:column}',
      '.mkr-tile.ok{border-color:#6ee7b7}.mkr-tile.rm{opacity:.75;border-color:#fca5a5}.mkr-tile.off{opacity:.78;background:#f8fafc}',
      '.mkr-tile .pic{position:relative;height:152px;background:#e2e8f0;cursor:pointer}.mkr-tile .pic img{width:100%;height:100%;object-fit:cover;display:block}',
      '.mkr-tile .pic .nopic{display:flex;align-items:center;justify-content:center;height:100%;color:#64748b;font-weight:700;font-size:11px}',
      '.mkr-tile .cnt{position:absolute;bottom:5px;inset-inline-end:5px;background:rgba(15,23,42,.78);color:#fff;border-radius:6px;padding:1px 6px;font-size:10.5px;font-weight:700}',
      '.mkr-tile .bdg{position:absolute;top:5px;inset-inline-start:5px;border-radius:6px;padding:2px 6px;font-size:10.5px;font-weight:800}',
      '.mkr-tile .cap{padding:6px 7px;display:flex;flex-direction:column;gap:2px;flex:1}',
      '.mkr-tile .tt{font-weight:800;font-size:12px;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.mkr-tile .meta{color:#64748b;font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.mkr-tile .acts{display:flex;gap:4px;margin-top:auto;padding-top:5px}.mkr-tile .acts .mkr-btn{flex:1}',
      '.mkr-right{display:flex;flex-direction:column;gap:8px;position:sticky;top:64px}',
      'details.mkr-script{border:1px solid #fde68a;background:#fffbeb;border-radius:10px;padding:7px 10px}',
      'details.mkr-script summary{font-weight:900;font-size:12.5px;cursor:pointer;color:#92400e}',
      '.mkr-sl{margin:6px 0 0}.mkr-sl b{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;color:#b45309}.mkr-sl span{font-size:12px;line-height:1.38;display:block}',
      '.mkr-outs{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}',
      '.mkr-chip{border:1px solid #cbd5e1;border-radius:999px;padding:4px 9px;font-size:11.5px;font-weight:700;background:#fff;cursor:pointer;font-family:inherit}',
      '.mkr-chip.on{background:#0f172a;color:#fff;border-color:#0f172a}',
      '.mkr-input{width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:6px 8px;font:inherit;font-size:12px;margin-top:6px;box-sizing:border-box}',
      '.mkr-modal-bg{position:fixed;inset:0;z-index:2147483200;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:14px}',
      '.mkr-modal{background:#fff;border-radius:14px;padding:14px;max-width:440px;width:100%;box-shadow:0 16px 40px rgba(15,23,42,.3);max-height:90vh;overflow:auto}',
      '.mkr-modal.dark{background:#0f172a;color:#fff;max-width:620px}',
      '.mkr-radio{display:flex;gap:8px;align-items:center;padding:7px 9px;border:1px solid #e2e8f0;border-radius:9px;margin:5px 0;font-weight:700;cursor:pointer}',
      '.mkr-radio.on{border-color:#047857;background:#ecfdf5}',
      '.mkr-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:8px}',
      '.mkr-kpi{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:7px 9px}.mkr-kpi b{display:block;font-size:18px;font-weight:900;color:#0f172a}.mkr-kpi span{font-size:10.5px;color:#64748b;font-weight:700}',
      '.mkr-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%}',
      '.mkr-tbl{width:100%;border-collapse:collapse;font-size:11.5px;min-width:520px}',
      '.mkr-tbl th{text-align:start;color:#64748b;font-weight:700;font-size:10.5px;padding:5px 6px;border-bottom:1px solid #e2e8f0;white-space:nowrap}',
      '.mkr-tbl td{padding:5px 6px;border-bottom:1px solid #f1f5f9;vertical-align:middle}',
      '.mkr-mobq-bar{display:none}',
      '.mkr-dash-grid{display:grid;grid-template-columns:1.6fr 1fr;gap:10px;margin-top:10px}',
      '@media (max-width:1024px){.mkr-wrap{grid-template-columns:210px minmax(0,1fr) 280px}.mkr-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '@media (max-width:780px){',
      '  .mkr-root{padding:8px 8px 250px}',
      '  .mkr-wrap{grid-template-columns:minmax(0,1fr)}',
      '  .mkr-qcol{display:none}.mkr-qcol.open{display:block}',
      '  .mkr-mobq-bar{display:flex;gap:8px;align-items:center;justify-content:space-between;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:7px 10px;margin-bottom:8px}',
      '  .mkr-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}',
      '  .mkr-tile .pic{height:118px}',
      '  .mkr-tile .acts .mkr-btn{padding:4px 4px;font-size:11px}',
      '  .mkr-right{position:fixed;left:0;right:0;bottom:0;top:auto;z-index:2147483050;background:#fff;border-top:1px solid #cbd5e1;border-radius:16px 16px 0 0;box-shadow:0 -8px 24px rgba(15,23,42,.18);padding:8px 10px 10px;max-height:58vh;overflow-y:auto}',
      '  .mkr-right .mkr-panel{border:0;padding:0}',
      '  .mkr-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}',
      '  .mkr-dash-grid{grid-template-columns:minmax(0,1fr)}',
      '}'
    ].join('');
    document.head.appendChild(s);
  }

  function makeTranslator(i18n, getLang) {
    var dict = (i18n && i18n.STRINGS) || {};
    var greets = (i18n && i18n.GREETINGS) || {};
    function tr(key, vars) {
      var l = getLang() || 'en';
      var s = (dict[l] && dict[l][key]) || (dict.en && dict.en[key]) || key;
      if (vars) {
        Object.keys(vars).forEach(function (k) {
          s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k] == null ? '' : vars[k]));
        });
      }
      return s;
    }
    function greeting() {
      var l = getLang() || 'en';
      var pod = kampalaPartOfDay();
      var g = greets[l] || greets.en || { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' };
      return g[pod] || g.morning;
    }
    return { tr: tr, greeting: greeting };
  }

  function buildScriptLines(tr, greeting, detail, callerName) {
    var ag = detail.agent || {};
    var miss = detail.missing || {};
    var batch = detail.batch || {};
    var firstName = String(ag.full_name || 'there').trim().split(/\s+/)[0];
    var missBits = [];
    if (miss.missing_id) missBits.push(tr('miss_id').toLowerCase());
    if (miss.missing_photo) missBits.push(tr('miss_photo').toLowerCase());
    if (miss.missing_bio) missBits.push(tr('miss_bio').toLowerCase());
    if (miss.live_no_photos > 0) missBits.push(tr('miss_listing_photos', { n: miss.live_no_photos }));
    var firstLive = (detail.listings || []).filter(function (x) { return x.required; })[0];
    var vars = {
      greeting: greeting(),
      name: firstName,
      caller: callerName || 'the team',
      missing: missBits.join(', '),
      live: batch.total_live || 0,
      batch: batch.required_count || 0,
      first_prop: firstLive ? firstLive.title : '',
      wa: WA_DISPLAY
    };
    return [
      [tr('s_greet_t'), tr('s_greet', vars)],
      [tr('s_missing_t'), missBits.length ? tr('s_missing_some', vars) : tr('s_missing_none', vars)],
      [tr('s_props_t'), (batch.required_count || 0) > 0 ? tr('s_props_some', vars) : tr('s_props_none', vars)],
      [tr('s_new_t'), tr('s_new', vars)],
      [tr('s_close_t'), tr('s_close', vars)]
    ];
  }

  function renderReportHtml(rep, tr) {
    var cov = rep.coverage || {};
    var t = rep.totals || {};
    var kpis = [
      [(cov.done || 0) + ' / ' + (cov.total || 0), tr('m_done')],
      [cov.not_called || 0, tr('m_not_yet')],
      [cov.called_not_done || 0, tr('m_in_prog')],
      [t.attempts || 0, tr('m_attempts')],
      [t.confirmed_available || 0, tr('m_avail')],
      [t.removed_sold || 0, tr('m_sold')],
      [t.removed_total || 0, tr('m_removed')],
      [t.added_after_call || 0, tr('m_added')]
    ];
    var callersRows = (rep.callers || []).concat([Object.assign({ name: 'Total', _tot: true }, t)]).map(function (c) {
      return '<tr' + (c._tot ? ' style="font-weight:800"' : '') + '><td>' + esc(c.name || c.person_key) + '</td><td>' + (c.agents_done || 0) + '</td><td>' + (c.reached || 0) + '</td><td>' + (c.no_answer || 0) + '</td><td>' + (c.call_back || 0) + '</td><td>' + (c.wrong_number || 0) + '</td><td>' + (c.do_not_contact || 0) + '</td><td>' + (c.confirmed_available || 0) + '</td><td>' + (c.removed_total || 0) + '</td><td>' + (c.added_after_call || 0) + '</td></tr>';
    }).join('');
    var otherHtml = (rep.other_notes || []).length
      ? '<div class="mkr-muted" style="margin-top:4px">' + rep.other_notes.map(function (x) { return '• ' + esc(x.title || x.ref) + ': “' + esc(x.note) + '”'; }).join('<br>') + '</div>'
      : '';
    var remUndoHtml = (rep.active_removals || []).length
      ? '<div style="margin-top:6px">' + rep.active_removals.slice(0, 8).map(function (r) {
        return '<div style="display:flex;gap:6px;align-items:center;padding:3px 0;border-bottom:1px solid #f1f5f9"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>' + esc(r.title || r.ref) + '</b> <span class="mkr-tag ' + (r.reason === 'sold' ? 'red' : 'amber') + '">' + esc(r.reason === 'sold' ? tr('sold') : tr('other')) + '</span>' + (r.note ? ' <span class="mkr-muted">' + esc(r.note) + '</span>' : '') + '</span><button type="button" class="mkr-btn sm ghost" data-mkr-dash-undo="' + esc(r.id) + '">' + esc(tr('undo')) + '</button></div>';
      }).join('') + '</div>'
      : '';
    var notYetHtml = (rep.not_yet_called || []).length
      ? rep.not_yet_called.slice(0, 12).map(function (a) {
        return '<div style="display:flex;gap:6px;align-items:center;padding:4px 0;border-bottom:1px solid #f1f5f9"><div class="mkr-av">' + esc((a.full_name || 'A')[0].toUpperCase()) + '</div><div style="flex:1;min-width:0"><div style="font-weight:700;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(a.full_name) + '</div><div class="mkr-muted">' + a.live_count + ' ' + esc(tr('live')) + ' · ' + esc(a.state === 'called_not_done' ? tr('called_nd') + ' (' + a.attempts + ')' : tr('not_called')) + '</div></div></div>';
      }).join('') + (rep.not_yet_called.length > 12 ? '<div class="mkr-muted" style="margin-top:4px">+ ' + (rep.not_yet_called.length - 12) + ' …</div>' : '')
      : '<p class="mkr-muted">' + esc(tr('all_done')) + '</p>';
    var flagHtml = (rep.flagged_for_king || []).length
      ? '<h4 style="margin-top:10px">🚩 ' + esc(tr('flagged_king')) + ' (' + rep.flagged_for_king.length + ')</h4>' + rep.flagged_for_king.map(function (f) {
        return '<div style="padding:4px 0;border-bottom:1px solid #f1f5f9"><b>' + esc(f.full_name) + '</b> <span class="mkr-muted">' + esc(f.phone_masked || '') + '</span> · <span class="mkr-tag red">' + esc(f.flag_reason || '') + '</span></div>';
      }).join('')
      : '';
    var logRows = (rep.call_log || []).length
      ? rep.call_log.map(function (x) {
        var cls = x.outcome === 'reached' ? 'green' : (x.outcome === 'no_answer' || x.outcome === 'call_back' ? 'amber' : 'red');
        return '<tr><td>' + esc(fmtDayTime(x.at)) + '</td><td>' + esc(x.caller_name || x.caller) + '</td><td>' + esc(x.agent_name) + ' <span class="mkr-muted">' + esc(x.phone_masked || '') + '</span></td><td><span class="mkr-tag ' + cls + '">' + esc(tr('o_' + x.outcome)) + '</span></td><td>' + x.confirmed + '</td><td>' + x.available + '</td><td>' + x.sold + '</td><td>' + x.removed + '</td><td>' + x.added_after + '</td></tr>';
      }).join('')
      : '<tr><td colspan="9" class="mkr-muted">No retention calls logged this week yet.</td></tr>';

    return '<div class="mkr-panel" style="border-color:#d1fae5">'
      + '<div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><h4 style="font-size:14px">📞 ' + esc(tr('dash_title')) + '</h4><span class="mkr-muted">' + esc(rep.week_start || '') + ' → ' + esc(rep.week_end || '') + ' · ' + esc(tr('dash_sub')) + '</span><span style="flex:1"></span><a class="mkr-btn sm ghost" href="/api/admin/calling/retention-weekly/report?format=csv&week_start=' + encodeURIComponent(rep.week_start || '') + '" target="_blank" rel="noopener">CSV</a></div>'
      + '<div style="margin-top:6px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><span class="mkr-muted">' + esc(tr('done_week')) + ': <b>' + (cov.done || 0) + ' ' + esc(tr('of')) + ' ' + (cov.total || 0) + '</b></span><span class="mkr-muted">' + esc(tr('not_yet')) + ': <b>' + (cov.remaining || 0) + '</b></span></div><div class="mkr-bar"><i style="width:' + (cov.pct || 0) + '%"></i></div></div>'
      + '<div class="mkr-kpis">' + kpis.map(function (k) { return '<div class="mkr-kpi"><b>' + esc(k[0]) + '</b><span>' + esc(k[1]) + '</span></div>'; }).join('') + '</div>'
      + '<div class="mkr-dash-grid"><div><h4>' + esc(tr('by_caller')) + '</h4><div class="mkr-scroll"><table class="mkr-tbl"><tr><th>Caller</th><th>Done</th><th>Reached</th><th>No ans</th><th>Call back</th><th>Wrong #</th><th>DNC</th><th>Avail</th><th>Removed</th><th>Added</th></tr>' + callersRows + '</table></div>'
      + '<h4 style="margin-top:10px">' + esc(tr('reasons')) + '</h4><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><span class="mkr-tag red">' + esc(tr('sold')) + ' · ' + (t.removed_sold || 0) + '</span><span class="mkr-tag amber">' + esc(tr('other')) + ' · ' + (t.removed_other || 0) + '</span></div>' + otherHtml + remUndoHtml + flagHtml + '</div>'
      + '<div><h4>' + esc(tr('not_yet_list')) + ' · ' + (rep.not_yet_called || []).length + '</h4>' + notYetHtml + '</div></div>'
      + '<h4 style="margin-top:10px">' + esc(tr('call_log')) + '</h4><div class="mkr-scroll"><table class="mkr-tbl"><tr><th>When</th><th>Caller</th><th>Agent</th><th>Outcome</th><th>Checked</th><th>Avail</th><th>Sold</th><th>Removed</th><th>Added</th></tr>' + logRows + '</table></div>'
      + '</div>';
  }

  function mount(host, ctx) {
    injectCss();
    var state = {
      lang: ctx.lang || 'en',
      view: 'calls', // 'calls' | 'report'
      queue: null,
      detail: null,
      report: null,
      outcome: 'reached',
      note: '',
      scriptOpen: window.innerWidth > 780,
      mobQueueOpen: false,
      busy: false,
      destroyed: false
    };
    var tHelper = makeTranslator(ctx.i18n, function () { return state.lang; });
    var tr = tHelper.tr;

    function isRtl() { return state.lang === 'ar'; }
    function notifyCoverage() {
      if (ctx.onCoverageChange && state.queue && state.queue.coverage) ctx.onCoverageChange(state.queue.coverage);
    }

    function loadQueue(autoOpenNext) {
      return ctx.api('/retention-weekly/queue?person_key=' + encodeURIComponent(ctx.personKey || ''))
        .then(function (d) {
          if (state.destroyed) return;
          state.queue = d;
          notifyCoverage();
          if (autoOpenNext && !state.detail) {
            var next = (d.items || []).filter(function (x) { return x.state !== 'done' && (!x.locked_by || x.locked_by_me); })[0]
              || (d.items || []).filter(function (x) { return !x.locked_by || x.locked_by_me; })[0];
            if (next) return openAgent(next.agent_id);
          }
          render();
        }, function (e) {
          if (!state.destroyed && ctx.toast) ctx.toast(e.message || 'Could not load retention queue.', 'bad');
        });
    }

    function openAgent(agentId) {
      state.busy = true;
      render();
      return ctx.api('/retention-weekly/agents/' + encodeURIComponent(agentId) + '/open', {
        method: 'POST',
        body: { person_key: ctx.personKey || '', session_id: ctx.sessionId || '' }
      }).then(function (d) {
        if (state.destroyed) return;
        state.detail = d;
        state.outcome = 'reached';
        state.note = '';
        state.mobQueueOpen = false;
        state.busy = false;
        return loadQueue(false);
      }, function (e) {
        if (state.destroyed) return;
        state.busy = false;
        if (ctx.toast) ctx.toast(e.message || 'Could not open agent.', 'bad');
        render();
      });
    }

    function loadReport() {
      return ctx.api('/retention-weekly/report').then(function (d) {
        if (state.destroyed) return;
        state.report = d;
        render();
      }, function (e) {
        if (!state.destroyed && ctx.toast) ctx.toast(e.message || 'Could not load report.', 'bad');
      });
    }

    function openRemoveModal(listing) {
      var bg = document.createElement('div');
      bg.className = 'mkr-modal-bg';
      bg.setAttribute('dir', isRtl() ? 'rtl' : 'ltr');
      var picked = 'sold';
      function drawM() {
        bg.innerHTML = '<div class="mkr-modal">'
          + '<h5 style="margin:0 0 8px;font-size:14px;font-weight:900">' + esc(tr('confirm_t')) + '</h5>'
          + '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">'
          + (listing.thumb_url ? '<img src="' + esc(listing.thumb_url) + '" style="width:68px;height:48px;object-fit:cover;border-radius:7px;flex:none">' : '')
          + '<div><b>' + esc(listing.title) + '</b><div class="mkr-muted">' + esc(listing.ref) + ' · ' + esc(fmtPrice(listing)) + '</div></div></div>'
          + '<div class="mkr-muted" style="font-weight:800">' + esc(tr('confirm_q')) + '</div>'
          + '<label class="mkr-radio' + (picked === 'sold' ? ' on' : '') + '"><input type="radio" name="mkr-r" value="sold"' + (picked === 'sold' ? ' checked' : '') + '> ' + esc(tr('sold')) + '</label>'
          + '<label class="mkr-radio' + (picked === 'other' ? ' on' : '') + '"><input type="radio" name="mkr-r" value="other"' + (picked === 'other' ? ' checked' : '') + '> ' + esc(tr('other')) + '</label>'
          + '<input class="mkr-input" data-mkr-rm-note placeholder="' + esc(tr('other_ph')) + '" style="display:' + (picked === 'other' ? 'block' : 'none') + '">'
          + '<div class="mkr-muted" style="margin-top:6px">' + esc(tr('confirm_note')) + '</div>'
          + '<div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px">'
          + '<button type="button" class="mkr-btn ghost" data-mkr-x>' + esc(tr('cancel')) + '</button>'
          + '<button type="button" class="mkr-btn danger-solid" data-mkr-go>' + esc(tr('confirm_rm')) + '</button></div></div>';
        qa('input[name="mkr-r"]', bg).forEach(function (r) {
          r.onchange = function () { picked = r.value; drawM(); };
        });
        q('[data-mkr-x]', bg).onclick = function () { bg.remove(); };
        q('[data-mkr-go]', bg).onclick = function () {
          var noteEl = q('[data-mkr-rm-note]', bg);
          var note = noteEl ? noteEl.value.trim() : '';
          if (picked === 'other' && note.length < 2) {
            if (ctx.toast) ctx.toast(tr('other_ph'), 'bad');
            if (noteEl) noteEl.focus();
            return;
          }
          q('[data-mkr-go]', bg).disabled = true;
          ctx.api('/retention-weekly/attempts/' + encodeURIComponent(state.detail.attempt.id) + '/remove', {
            method: 'POST',
            body: { property_id: listing.id, reason: picked, note: note, person_key: ctx.personKey || '' }
          }).then(function (res) {
            bg.remove();
            listing.status = 'removed_this_call';
            listing.check = { result: res.result, note: note };
            listing.removal_id = res.removal && res.removal.id;
            if (res.batch) state.detail.batch = res.batch;
            if (ctx.toast) ctx.toast(tr('removed') + ' · ' + (picked === 'sold' ? tr('sold') : tr('other')));
            render();
          }, function (e) {
            q('[data-mkr-go]', bg).disabled = false;
            if (ctx.toast) ctx.toast(e.message || 'Could not remove property.', 'bad');
          });
        };
      }
      drawM();
      bg.onclick = function (e) { if (e.target === bg) bg.remove(); };
      document.body.appendChild(bg);
    }

    function openGallery(listing) {
      var bg = document.createElement('div');
      bg.className = 'mkr-modal-bg';
      bg.setAttribute('dir', isRtl() ? 'rtl' : 'ltr');
      bg.innerHTML = '<div class="mkr-modal dark"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>' + esc(listing.title) + '</b><span style="flex:1"></span><button type="button" class="mkr-btn sm ghost" data-mkr-x>✕ ' + esc(tr('close')) + '</button></div><div data-mkr-gbody class="mkr-muted" style="color:#cbd5e1">' + esc(tr('loading')) + '</div></div>';
      q('[data-mkr-x]', bg).onclick = function () { bg.remove(); };
      bg.onclick = function (e) { if (e.target === bg) bg.remove(); };
      document.body.appendChild(bg);
      ctx.api('/retention-weekly/properties/' + encodeURIComponent(listing.id) + '/photos').then(function (d) {
        var photos = (d && d.photos) || [];
        var active = photos[0] ? photos[0].url : listing.thumb_url;
        var box = q('[data-mkr-gbody]', bg);
        if (!box) return;
        function drawG() {
          box.innerHTML = (active ? '<img src="' + esc(active) + '" style="width:100%;max-height:360px;object-fit:contain;border-radius:8px;background:#1e293b">' : '<div style="padding:30px;text-align:center">No photos</div>')
            + (photos.length > 1 ? '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-top:6px">' + photos.map(function (ph) {
              return '<img src="' + esc(ph.url) + '" data-mkr-gthumb="' + esc(ph.url) + '" style="width:100%;height:56px;object-fit:cover;border-radius:6px;cursor:pointer;border:2px solid ' + (ph.url === active ? '#10b981' : 'transparent') + '">';
            }).join('') + '</div>' : '')
            + (listing.required && listing.status === 'approved' ? '<div style="display:flex;gap:6px;margin-top:10px"><button type="button" class="mkr-btn ok" style="flex:1" data-mkr-gok>✓ ' + esc(tr('still')) + '</button><button type="button" class="mkr-btn danger" style="flex:1" data-mkr-grm>' + esc(tr('remove')) + '</button></div>' : '');
          qa('[data-mkr-gthumb]', box).forEach(function (im) { im.onclick = function () { active = im.getAttribute('data-mkr-gthumb'); drawG(); }; });
          var gok = q('[data-mkr-gok]', box);
          if (gok) gok.onclick = function () { bg.remove(); doCheck(listing); };
          var grm = q('[data-mkr-grm]', box);
          if (grm) grm.onclick = function () { bg.remove(); openRemoveModal(listing); };
        }
        drawG();
      }, function (e) {
        var box = q('[data-mkr-gbody]', bg);
        if (box) box.textContent = e.message || 'Could not load photos.';
      });
    }

    function doCheck(listing) {
      ctx.api('/retention-weekly/attempts/' + encodeURIComponent(state.detail.attempt.id) + '/check', {
        method: 'POST',
        body: { property_id: listing.id, person_key: ctx.personKey || '' }
      }).then(function (res) {
        listing.check = { result: 'available', note: '' };
        if (res.batch) state.detail.batch = res.batch;
        render();
      }, function (e) {
        if (ctx.toast) ctx.toast(e.message || 'Could not confirm listing.', 'bad');
      });
    }

    function doUndo(removalId, listing) {
      ctx.api('/retention-weekly/removals/' + encodeURIComponent(removalId) + '/undo', {
        method: 'POST',
        body: { person_key: ctx.personKey || '' }
      }).then(function (res) {
        if (listing) {
          listing.status = 'approved';
          listing.check = null;
          listing.removal_id = null;
          if (res.batch) state.detail.batch = res.batch;
        }
        if (ctx.toast) ctx.toast(tr('undo') + ' ✓');
        if (state.view === 'report') loadReport(); else render();
      }, function (e) {
        if (ctx.toast) ctx.toast(e.message || 'Could not undo removal.', 'bad');
      });
    }

    function doComplete() {
      if (!state.detail || !state.detail.attempt) return;
      state.busy = true;
      render();
      ctx.api('/retention-weekly/attempts/' + encodeURIComponent(state.detail.attempt.id) + '/complete', {
        method: 'POST',
        body: { outcome: state.outcome, note: state.note, person_key: ctx.personKey || '' }
      }).then(function (res) {
        if (state.destroyed) return;
        state.busy = false;
        state.detail = null;
        if (ctx.toast) ctx.toast(tr('o_' + res.outcome) + ' ✓');
        if (res.next_agent_id) return openAgent(res.next_agent_id);
        return loadQueue(false);
      }, function (e) {
        if (state.destroyed) return;
        state.busy = false;
        if (ctx.toast) ctx.toast(e.message || 'Could not complete call.', 'bad');
        render();
      });
    }

    function render() {
      if (state.destroyed) return;
      var qData = state.queue;
      var cov = (qData && qData.coverage) || { total: 0, done: 0, not_called: 0, called_not_done: 0, remaining: 0, pct: 0 };
      var langOpts = ((ctx.i18n && ctx.i18n.LANG_OPTIONS) || [{ code: 'en', label: 'English' }]).map(function (l) {
        return '<option value="' + esc(l.code) + '"' + (l.code === state.lang ? ' selected' : '') + '>' + esc(l.label) + '</option>';
      }).join('');

      var subbar = '<div class="mkr-subbar">'
        + '<div class="mkr-cov">' + esc(tr('done_week')) + ': <b>' + cov.done + ' ' + esc(tr('of')) + ' ' + cov.total + '</b> ' + esc(tr('agents_w')) + ' · ' + esc(tr('not_yet')) + ': <b>' + cov.remaining + '</b>'
        + (qData ? '<div class="mkr-muted">' + esc(qData.week_start) + ' → ' + esc(qData.week_end) + '</div>' : '')
        + '<div class="mkr-bar"><i style="width:' + (cov.pct || 0) + '%"></i></div></div>'
        + '<span style="flex:1"></span>'
        + '<select class="mkr-btn sm ghost" data-mkr-lang aria-label="Language">' + langOpts + '</select>'
        + '<button type="button" class="mkr-btn sm ' + (state.view === 'report' ? 'go' : 'ghost') + '" data-mkr-view>' + (state.view === 'report' ? '📞 ' + esc(tr('back_to_calls')) : '📊 ' + esc(tr('report_btn'))) + '</button>'
        + '</div>';

      var body = '';
      if (state.view === 'report') {
        body = state.report ? renderReportHtml(state.report, tr) : '<div class="mkr-panel"><p class="mkr-muted">' + esc(tr('loading')) + '</p></div>';
      } else {
        var qItems = (qData && qData.items) || [];
        var qHtml = '<div class="mkr-panel mkr-qcol' + (state.mobQueueOpen ? ' open' : '') + '">'
          + '<h4>' + esc(tr('queue')) + '</h4>'
          + '<div class="mkr-muted">' + esc(tr('queue_hint')) + '</div>'
          + '<div style="display:flex;gap:4px;flex-wrap:wrap;margin:5px 0">'
          + '<span class="mkr-tag blue">' + esc(tr('not_called')) + ' ' + cov.not_called + '</span>'
          + '<span class="mkr-tag amber">' + esc(tr('called_nd')) + ' ' + cov.called_not_done + '</span>'
          + '<span class="mkr-tag green">' + esc(tr('done')) + ' ' + cov.done + '</span></div>'
          + '<div class="mkr-qlist">' + qItems.map(function (a) {
            var on = state.detail && state.detail.agent && state.detail.agent.id === a.agent_id;
            var lockedOther = a.locked_by && !a.locked_by_me;
            var cls = 'mkr-qi' + (on ? ' on' : '') + (a.state === 'done' ? ' done' : '') + (lockedOther ? ' locked' : '');
            var av = a.profile_photo_url ? '<img src="' + esc(a.profile_photo_url) + '">' : esc((a.full_name || 'A')[0].toUpperCase());
            var sub = lockedOther
              ? tr('locked_by', { who: a.locked_by })
              : (a.state === 'done' ? tr('done') : a.state === 'called_not_done' ? tr('called_nd') + ' (' + a.attempts + ')' : (a.last_ever_call_at ? tr('last_call') + ' ' + fmtShortDate(a.last_ever_call_at) : tr('never'))) + ' · ' + a.live_count + ' ' + tr('live');
            return '<button type="button" class="' + cls + '" data-mkr-open="' + esc(a.agent_id) + '"' + (lockedOther ? ' disabled' : '') + '>'
              + '<div class="mkr-av">' + av + '</div>'
              + '<div style="min-width:0;flex:1"><div class="n">' + esc(a.full_name) + '</div><div class="mkr-muted">' + esc(sub) + '</div></div>'
              + (a.missing && a.missing.count ? '<span class="mkr-tag amber">' + a.missing.count + ' ' + esc(tr('miss_short')) + '</span>' : '')
              + '</button>';
          }).join('') + '</div></div>';

        var mobBar = '<div class="mkr-mobq-bar"><b>' + esc(tr('queue')) + '</b><span class="mkr-muted">' + esc(tr('not_yet')) + ' ' + cov.remaining + '</span><button type="button" class="mkr-btn sm ghost" data-mkr-mobq>☰</button></div>';

        var midHtml = '';
        var rightHtml = '';
        if (!state.detail) {
          midHtml = '<div class="mkr-panel"><p class="mkr-muted">' + esc(qData ? (cov.remaining === 0 ? tr('all_done') : tr('pick_agent')) : tr('loading')) + '</p></div>';
        } else {
          var ag = state.detail.agent || {};
          var miss = state.detail.missing || {};
          var batch = state.detail.batch || {};
          var counts = state.detail.counts || {};
          var ph = ag.profile_photo_url
            ? '<img class="ph" src="' + esc(ag.profile_photo_url) + '">'
            : '<div class="ph-init">' + esc((ag.full_name || 'A')[0].toUpperCase()) + '</div>';
          var missTags = [];
          if (miss.missing_id) missTags.push('<span class="mkr-tag red">⚠ ' + esc(tr('miss_id')) + '</span>');
          if (miss.missing_photo) missTags.push('<span class="mkr-tag amber">' + esc(tr('miss_photo')) + '</span>');
          if (miss.missing_bio) missTags.push('<span class="mkr-tag amber">' + esc(tr('miss_bio')) + '</span>');
          if (miss.live_no_photos > 0) missTags.push('<span class="mkr-tag red">⚠ ' + esc(tr('miss_listing_photos', { n: miss.live_no_photos })) + '</span>');
          else missTags.push('<span class="mkr-tag green">✓ ' + esc(tr('all_have_photos')) + '</span>');

          var pct = batch.required_count ? Math.round((100 * batch.confirmed_count) / batch.required_count) : 100;
          var tilesHtml = (state.detail.listings || []).length
            ? '<div class="mkr-grid">' + state.detail.listings.map(function (p) {
              var ck = p.check;
              var isOk = ck && ck.result === 'available';
              var isRm = p.status === 'removed_this_call' || (ck && (ck.result === 'removed_sold' || ck.result === 'removed_other'));
              var isLive = p.status === 'approved';
              var cls = 'mkr-tile' + (isOk ? ' ok' : isRm ? ' rm' : '') + (!isLive && !isRm ? ' off' : '');
              var bdg = '';
              if (isOk) bdg = '<span class="bdg" style="background:#047857;color:#fff">✓ ' + esc(tr('still')) + '</span>';
              else if (isRm) bdg = '<span class="bdg" style="background:#b91c1c;color:#fff">' + esc(tr('removed')) + ' · ' + esc(ck && ck.result === 'removed_sold' ? tr('sold') : tr('other')) + '</span>';
              else if (!isLive) bdg = '<span class="bdg" style="background:#fff;color:#475569;border:1px solid #cbd5e1">' + esc(tr('st_' + p.status)) + '</span>';
              var pic = p.thumb_url ? '<img src="' + esc(p.thumb_url) + '" loading="lazy">' : '<div class="nopic">No photo</div>';
              var cnt = '<span class="cnt">📷 ' + (p.photo_count || 0) + (p.photo_count > 1 ? ' · ' + esc(tr('tap_more')) : '') + '</span>';
              var acts = '';
              if (isRm && p.removal_id) {
                acts = '<div class="acts"><button type="button" class="mkr-btn sm ghost" data-mkr-undo="' + esc(p.removal_id) + '" data-mkr-pid="' + esc(p.id) + '">' + esc(tr('undo')) + '</button></div>';
              } else if (!isLive) {
                acts = '<div class="mkr-muted" style="margin-top:auto;padding-top:4px">' + esc(tr('not_live')) + '</div>';
              } else if (!p.required) {
                acts = '<div class="mkr-muted" style="margin-top:auto;padding-top:4px">Next week’s rotation</div>';
              } else {
                acts = '<div class="acts">'
                  + '<button type="button" class="mkr-btn sm ' + (isOk ? 'ok' : 'ghost') + '" data-mkr-ok="' + esc(p.id) + '">✓ ' + esc(tr('still')) + '</button>'
                  + '<button type="button" class="mkr-btn sm danger" data-mkr-rm="' + esc(p.id) + '">' + esc(tr('remove')) + '</button>'
                  + '</div>';
              }
              return '<div class="' + cls + '" data-mkr-tile="' + esc(p.id) + '">'
                + '<div class="pic" data-mkr-gal="' + esc(p.id) + '">' + pic + bdg + cnt + '</div>'
                + '<div class="cap"><div class="tt">' + esc(p.title) + '</div>'
                + '<div class="meta">' + esc((p.ref || '').replace(/^MK-/, '')) + ' · ' + esc(fmtPrice(p)) + ' · ' + esc(fmtShortDate(p.updated_at)) + '</div>'
                + acts + '</div></div>';
            }).join('') + '</div>'
            : '<p class="mkr-muted" style="margin-top:8px">' + esc(tr('no_listings')) + '</p>';

          midHtml = '<div class="mkr-panel">'
            + '<div class="mkr-agent">' + ph
            + '<div style="flex:1;min-width:0"><h3>' + esc(ag.full_name) + '</h3>'
            + '<div class="mkr-muted">' + (ag.agent_number ? esc(ag.agent_number) + ' · ' : '') + esc(tr('joined')) + ' ' + esc(fmtShortDate(ag.created_at)) + '</div>'
            + '<div class="mkr-muted" style="margin-top:2px">' + esc(tr('phone')) + ': <b data-mkr-phone>' + esc(ag.phone || ag.phone_masked || '—') + '</b> · <span class="mkr-tag green">' + (counts.total_live || 0) + ' ' + esc(tr('live')) + '</span> <span class="mkr-tag">' + (counts.total_all || 0) + ' ' + esc(tr('all_props')) + '</span></div></div>'
            + (ag.phone ? '<a class="mkr-btn call" href="tel:' + esc(String(ag.phone).replace(/[^0-9+]/g, '')) + '">📞 ' + esc(tr('call_now')) + '</a>' : '')
            + '</div>'
            + '<div class="mkr-miss"><span class="mkr-muted" style="font-weight:800">' + esc(tr('missing')) + ':</span> ' + missTags.join(' ') + '</div>'
            + '<div style="margin-top:10px"><div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><h4>' + esc(tr('props')) + '</h4>'
            + '<span class="mkr-muted">' + esc(tr('props_n', { all: counts.total_all || 0, live: counts.total_live || 0, pending: counts.pending || 0, rejected: counts.rejected || 0 })) + '</span>'
            + '<span style="flex:1"></span><b style="color:#047857;font-size:12.5px" data-mkr-progress>' + esc(tr('progress', { n: batch.confirmed_count || 0, m: batch.required_count || 0 })) + '</b></div>'
            + (batch.is_capped ? '<div class="mkr-tag blue" style="margin-top:3px">' + esc(tr('batch_note', { batch: batch.required_count, live: batch.total_live })) + '</div>' : '')
            + '<div class="mkr-bar"><i style="width:' + pct + '%"></i></div>'
            + '<div class="mkr-muted" style="margin-top:2px">' + esc(tr('must_confirm')) + '</div></div>'
            + tilesHtml + '</div>';

          var scriptLines = buildScriptLines(tr, tHelper.greeting, state.detail, ctx.personName || ctx.personKey);
          var outcomes = ['reached', 'no_answer', 'call_back', 'wrong_number', 'do_not_contact'];
          var locked = state.outcome === 'reached' && !batch.can_complete;
          rightHtml = '<div class="mkr-right">'
            + '<details class="mkr-script"' + (state.scriptOpen ? ' open' : '') + ' data-mkr-script><summary>📝 ' + esc(tr('script')) + ' <span class="mkr-muted" style="font-weight:600">· ' + esc(tr('script_hint')) + '</span></summary>'
            + scriptLines.map(function (ln) { return '<div class="mkr-sl"><b>' + esc(ln[0]) + '</b><span>' + esc(ln[1]) + '</span></div>'; }).join('')
            + '</details>'
            + '<div class="mkr-panel">'
            + '<div class="mkr-muted" style="font-weight:800">' + esc(tr('outcome')) + '</div>'
            + '<div class="mkr-outs">' + outcomes.map(function (o) {
              return '<button type="button" class="mkr-chip' + (state.outcome === o ? ' on' : '') + '" data-mkr-out="' + esc(o) + '">' + esc(tr('o_' + o)) + '</button>';
            }).join('') + '</div>'
            + '<input class="mkr-input" data-mkr-note value="' + esc(state.note) + '" placeholder="' + esc(tr('note_ph')) + '">'
            + '<button type="button" class="mkr-btn ' + (locked ? 'lock' : 'go') + '" style="width:100%;margin-top:7px" data-mkr-complete' + (locked || state.busy ? ' disabled' : '') + '>' + (locked ? '🔒 ' + esc(tr('blocked')) : esc(tr('complete'))) + '</button>'
            + (locked ? '<div class="mkr-muted" style="color:#b45309;margin-top:4px">' + esc(tr('blocked_why', { k: batch.remaining_count })) + '</div>' : '')
            + '<div class="mkr-muted" style="margin-top:3px">' + esc(tr('na_note')) + '</div>'
            + '</div></div>';
        }
        body = mobBar + '<div class="mkr-wrap">' + qHtml + midHtml + rightHtml + '</div>';
      }

      host.innerHTML = '<div class="mkr-root" dir="' + (isRtl() ? 'rtl' : 'ltr') + '">' + subbar + body + '</div>';

      // Bind events
      var langSel = q('[data-mkr-lang]', host);
      if (langSel) langSel.onchange = function () { state.lang = langSel.value; render(); };
      var viewBtn = q('[data-mkr-view]', host);
      if (viewBtn) viewBtn.onclick = function () {
        state.view = state.view === 'report' ? 'calls' : 'report';
        if (state.view === 'report') loadReport(); else render();
      };
      var mobQ = q('[data-mkr-mobq]', host);
      if (mobQ) mobQ.onclick = function () { state.mobQueueOpen = !state.mobQueueOpen; render(); };
      qa('[data-mkr-open]', host).forEach(function (b) {
        b.onclick = function () { openAgent(b.getAttribute('data-mkr-open')); };
      });
      var sc = q('[data-mkr-script]', host);
      if (sc) sc.ontoggle = function () { state.scriptOpen = sc.open; };
      qa('[data-mkr-out]', host).forEach(function (b) {
        b.onclick = function () { state.outcome = b.getAttribute('data-mkr-out'); render(); };
      });
      var noteEl = q('[data-mkr-note]', host);
      if (noteEl) noteEl.oninput = function () { state.note = noteEl.value; };
      var compBtn = q('[data-mkr-complete]', host);
      if (compBtn) compBtn.onclick = doComplete;

      if (state.detail) {
        var byId = {};
        (state.detail.listings || []).forEach(function (p) { byId[p.id] = p; });
        qa('[data-mkr-ok]', host).forEach(function (b) {
          b.onclick = function () { var p = byId[b.getAttribute('data-mkr-ok')]; if (p) doCheck(p); };
        });
        qa('[data-mkr-rm]', host).forEach(function (b) {
          b.onclick = function () { var p = byId[b.getAttribute('data-mkr-rm')]; if (p) openRemoveModal(p); };
        });
        qa('[data-mkr-undo]', host).forEach(function (b) {
          b.onclick = function () { doUndo(b.getAttribute('data-mkr-undo'), byId[b.getAttribute('data-mkr-pid')]); };
        });
        qa('[data-mkr-gal]', host).forEach(function (el) {
          el.onclick = function () { var p = byId[el.getAttribute('data-mkr-gal')]; if (p) openGallery(p); };
        });
      }
      qa('[data-mkr-dash-undo]', host).forEach(function (b) {
        b.onclick = function () { doUndo(b.getAttribute('data-mkr-dash-undo'), null); };
      });
    }

    render();
    loadQueue(true);

    return {
      setLang: function (l) { state.lang = l || 'en'; render(); },
      destroy: function () {
        state.destroyed = true;
        if (state.detail && state.detail.agent && state.detail.agent.id) {
          ctx.api('/retention-weekly/agents/' + encodeURIComponent(state.detail.agent.id) + '/release', {
            method: 'POST', body: { person_key: ctx.personKey || '' }
          }).catch(function () {});
        }
      }
    };
  }

  function drawKingPanel(host, ctx) {
    injectCss();
    if (q('[data-k-retweekly]', host)) return;
    var anchor = q('[data-k-calls]', host);
    var box = document.createElement('div');
    box.setAttribute('data-k-retweekly', '');
    box.setAttribute('data-kpart', 'team');
    box.style.marginTop = '14px';
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else host.appendChild(box);
    var tHelper = makeTranslator(ctx.i18n, function () { return ctx.lang || 'en'; });
    box.innerHTML = '<div class="mkr-panel"><h4>📞 ' + esc(tHelper.tr('dash_title')) + '</h4><p class="mkr-muted">' + esc(tHelper.tr('loading')) + '</p></div>';
    function load() {
      ctx.api('/retention-weekly/report').then(function (rep) {
        box.innerHTML = renderReportHtml(rep, tHelper.tr);
        qa('[data-mkr-dash-undo]', box).forEach(function (b) {
          b.onclick = function () {
            ctx.api('/retention-weekly/removals/' + encodeURIComponent(b.getAttribute('data-mkr-dash-undo')) + '/undo', { method: 'POST', body: {} })
              .then(function () { if (ctx.toast) ctx.toast('Restored ✓'); load(); }, function (e) { if (ctx.toast) ctx.toast(e.message, 'bad'); });
          };
        });
      }, function (e) {
        box.innerHTML = '<div class="mkr-panel"><h4>📞 Retention this week</h4><p class="mkr-muted">' + esc((e && e.message) || 'Could not load retention report.') + '</p></div>';
      });
    }
    load();
  }

  window.MakaRetentionWeekly = {
    mount: mount,
    drawKingPanel: drawKingPanel
  };
})();
