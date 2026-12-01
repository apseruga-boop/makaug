/* Posted on website roster (Arthur, 1 Dec 2026).
 * Lists every poster by channel. Phones are masked to the last 3 digits. */
(function () {
  'use strict';
  if (window.__kingPosters) return; window.__kingPosters = true;

  var STATE = { channel: 'website', followUp: false, search: '', page: 1, request: 0, loaded: false };

  function q(sel, el) { return (el || document).querySelector(sel); }
  function qa(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function when(d) {
    if (!d) return '—';
    try {
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }).format(new Date(d));
    } catch (x) { return ''; }
  }
  function authHeaders() {
    var h = { Accept: 'application/json' };
    if (typeof window.adminAuthHeaders === 'function') {
      try { Object.assign(h, window.adminAuthHeaders()); } catch (x) { /* cookie auth */ }
    }
    return h;
  }
  function root() {
    var desk = q('#page-admin-dashboard [data-poster-roster-root]') || q('#admin-poster-roster');
    var staff = q('#page-staff-dashboard [data-poster-roster-root]:not(.hidden)') || q('#staff-poster-roster');
    if (typeof window.activeAdminWorkflowTab !== 'undefined' && window.activeAdminWorkflowTab === 'posters' && desk) return desk;
    var staffTab = q('#staff-king-tools [data-staff-tools-panel="posters"]:not(.hidden) [data-poster-roster-root]');
    return staffTab || desk || staff || q('[data-poster-roster-root]');
  }

  function channelLabel(ch) {
    return ({
      website: 'Website / desktop',
      whatsapp: 'WhatsApp',
      staff_added: 'Staff-added',
      found_online: 'Found online',
      other: 'Other'
    })[ch] || ch || 'Unknown';
  }

  function paymentLabel(status) {
    return ({
      paid: 'Paid',
      pay_link_opened: 'Pay link opened, not paid',
      pay_link_sent: 'Pay link sent, not paid',
      unpaid: 'Unpaid — no pay link'
    })[status] || 'Unpaid';
  }

  function followLabel(row) {
    if (!row.needs_follow_up) return '';
    if (row.follow_up_reason === 'removed') return 'Needs follow-up: listing was removed';
    if (row.follow_up_reason === 'unpaid') return 'Needs follow-up: live, unpaid';
    return 'Needs follow-up';
  }

  function countsLine(c) {
    c = c || {};
    var parts = [];
    if (c.approved) parts.push(c.approved + ' live');
    if (c.pending) parts.push(c.pending + ' pending');
    if (c.rejected) parts.push(c.rejected + ' rejected');
    if (c.hidden) parts.push(c.hidden + ' hidden');
    if (c.deleted) parts.push(c.deleted + ' deleted');
    if (c.other) parts.push(c.other + ' other');
    return parts.join(' · ') || 'No listings';
  }

  async function api(path) {
    var res = await fetch('/api/admin' + path, { credentials: 'same-origin', headers: authHeaders() });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok || body.ok === false) {
      var err = new Error(body.error || ('Error ' + res.status));
      err.status = res.status;
      throw err;
    }
    return body;
  }

  function filtersHtml() {
    var channels = [
      ['website', 'Website / desktop'],
      ['whatsapp', 'WhatsApp'],
      ['staff_added', 'Staff-added'],
      ['found_online', 'Found online'],
      ['all', 'All channels']
    ];
    return '<div class="kd-row" style="margin:12px 0;gap:8px">'
      + '<div class="kd-chips">' + channels.map(function (c) {
        return '<button type="button" class="kd-vc' + (STATE.channel === c[0] ? ' on' : '') + '" data-poster-channel="' + c[0] + '">' + esc(c[1]) + '</button>';
      }).join('') + '</div>'
      + '<label class="text-xs font-bold" style="display:flex;align-items:center;gap:6px">'
      + '<input type="checkbox" data-poster-followup' + (STATE.followUp ? ' checked' : '') + '> Needs follow-up only</label>'
      + '</div>'
      + '<form data-poster-search class="mt-2 flex flex-wrap gap-2">'
      + '<input name="search" type="search" value="' + esc(STATE.search) + '" placeholder="Name, email, reference, or last 3 digits" class="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm" aria-label="Search posters">'
      + '<button class="kd-btn" type="submit">Search</button></form>';
  }

  function rowHtml(row) {
    var flag = followLabel(row);
    var channels = (row.channels || []).map(channelLabel).join(', ');
    return '<article class="rounded-xl border border-gray-200 p-3" data-poster-key="' + esc(row.person_key) + '">'
      + '<div class="flex items-start justify-between gap-2 flex-wrap">'
      + '<div><p class="font-black text-gray-900">' + esc(row.name) + '</p>'
      + '<p class="mt-1 text-xs text-gray-600">' + esc(channels || channelLabel(row.primary_channel))
      + (row.phone_masked ? ' · ' + esc(row.phone_masked) : ' · No phone')
      + (row.email ? ' · ' + esc(row.email) : ' · No email') + '</p></div>'
      + (row.dial_url ? '<a class="kd-btn ghost" href="' + esc(row.dial_url) + '">Call</a>' : '')
      + '</div>'
      + '<p class="mt-2 text-xs text-gray-600">' + esc(countsLine(row.status_counts))
      + ' · ' + esc(paymentLabel(row.payment_status))
      + ' · Last activity ' + esc(when(row.last_activity_at))
      + ' · Last contact ' + esc(row.last_contact_kind ? (row.last_contact_kind + ' · ' + when(row.last_contact_at)) : 'none recorded')
      + '</p>'
      + (flag ? '<p class="mt-2 text-xs font-bold" style="color:#92400e">' + esc(flag) + (row.removal_reason ? ' — ' + esc(row.removal_reason) : '') + '</p>' : '')
      + '<button type="button" class="mt-2 text-xs font-bold text-green-800 underline" data-poster-open="' + esc(row.person_key) + '">Open and draft a follow-up</button>'
      + '<div data-poster-detail></div>'
      + '</article>';
  }

  function pageHtml(response) {
    var rows = (response && response.data) || [];
    var pagination = (response && response.pagination) || {};
    var summary = (response && response.summary) || {};
    var empty = STATE.search
      ? 'No posters match this search.'
      : (STATE.channel === 'website'
        ? 'No website or desktop posters yet. People who list on makaug.com themselves will appear here, even if the listing was later removed or unpaid.'
        : 'No posters on this channel.');
    return '<div class="kd-page" data-no-translate>'
      + '<h2 class="kd-h1">Posted on website</h2>'
      + '<p class="kd-sub">Everyone who has posted, by how they posted. Website / desktop is the default, so people who list themselves on a laptop are never lost. Phones show only the last 3 digits.</p>'
      + filtersHtml()
      + '<p class="mt-3 text-xs text-gray-500">' + esc(String(pagination.total || 0)) + ' people'
      + (summary.follow_up_total != null ? ' · ' + summary.follow_up_total + ' need follow-up' : '')
      + '</p>'
      + '<div class="mt-3 space-y-2">' + (rows.length ? rows.map(rowHtml).join('') : '<div class="rounded-xl border border-dashed border-gray-300 p-5 text-sm text-gray-500">' + esc(empty) + '</div>') + '</div>'
      + (Number(pagination.pages || 1) > 1
        ? '<div class="mt-3 flex items-center justify-between text-xs"><button type="button" class="rounded-lg border px-3 py-2" data-poster-page="' + (STATE.page - 1) + '"' + (STATE.page <= 1 ? ' disabled' : '') + '>Previous</button><span>Page ' + STATE.page + ' of ' + pagination.pages + '</span><button type="button" class="rounded-lg border px-3 py-2" data-poster-page="' + (STATE.page + 1) + '"' + (STATE.page >= pagination.pages ? ' disabled' : '') + '>Next</button></div>'
        : '')
      + '</div>';
  }

  function textsHtml(proposed) {
    if (!proposed || !proposed.texts) return '';
    var langs = Object.keys(proposed.texts);
    return '<label class="block text-xs font-bold mt-3">Draft follow-up (not sent)'
      + '<select data-poster-lang class="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm">'
      + langs.map(function (lang) {
        return '<option value="' + esc(lang) + '"' + (lang === (proposed.language || 'en') ? ' selected' : '') + '>' + esc((proposed.language_name && lang === proposed.language ? proposed.language_name : lang) + (lang === 'en' ? ' — English' : '')) + '</option>';
      }).join('')
      + '</select></label>'
      + '<textarea data-poster-draft class="kd-copybox mt-2" readonly>' + esc(proposed.texts[proposed.language || 'en'] || proposed.text || '') + '</textarea>'
      + '<p class="mt-1 text-xs text-gray-500">Email and in-app drafts can be saved without sending. WhatsApp is a suggested text only — nothing is sent from here.</p>';
  }

  async function load() {
    var el = root();
    if (!el) return;
    var n = ++STATE.request;
    el.innerHTML = '<div class="kd-page" data-no-translate><p class="kd-muted">Loading posters…</p></div>';
    try {
      var params = new URLSearchParams({
        channel: STATE.channel,
        follow_up: STATE.followUp ? '1' : '',
        search: STATE.search,
        page: String(STATE.page),
        limit: '25'
      });
      var response = await api('/agent-manager/posters?' + params);
      if (n !== STATE.request) return;
      STATE.loaded = true;
      el.innerHTML = pageHtml(response);
      bind(el);
    } catch (error) {
      if (n !== STATE.request) return;
      el.innerHTML = '<div class="kd-page"><p class="text-sm text-red-800">' + esc(error.message || 'Could not load posters.') + '</p>'
        + '<button type="button" class="mt-2 text-sm underline" data-poster-reload>Try again</button></div>';
      bind(el);
    }
  }

  function bind(el) {
    qa('[data-poster-channel]', el).forEach(function (btn) {
      btn.addEventListener('click', function () {
        STATE.channel = btn.getAttribute('data-poster-channel') || 'website';
        STATE.page = 1;
        load();
      });
    });
    var follow = q('[data-poster-followup]', el);
    if (follow) follow.addEventListener('change', function () { STATE.followUp = !!follow.checked; STATE.page = 1; load(); });
    var form = q('[data-poster-search]', el);
    if (form) form.addEventListener('submit', function (event) {
      event.preventDefault();
      STATE.search = String(form.search && form.search.value || '').trim();
      STATE.page = 1;
      load();
    });
    qa('[data-poster-page]', el).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var page = Number(btn.getAttribute('data-poster-page') || 1);
        if (page >= 1 && !btn.disabled) { STATE.page = page; load(); }
      });
    });
    var retry = q('[data-poster-reload]', el);
    if (retry) retry.addEventListener('click', load);
    qa('[data-poster-open]', el).forEach(function (btn) {
      btn.addEventListener('click', function () { openDetail(btn.getAttribute('data-poster-open'), btn.closest('article')); });
    });
  }

  async function openDetail(key, article) {
    if (!article) return;
    var box = q('[data-poster-detail]', article);
    box.innerHTML = '<p class="text-xs text-gray-500 mt-2">Loading…</p>';
    try {
      var response = await api('/agent-manager/posters/' + encodeURIComponent(key));
      var person = response.data || {};
      var listings = (person.listings || []).map(function (item) {
        return '<li class="text-xs text-gray-700 py-1">' + esc(item.inquiry_reference || '') + ' · ' + esc(item.title || 'Untitled')
          + ' · ' + esc(item.status) + ' · ' + esc(channelLabel(item.channel))
          + (item.moderation_reason ? ' — ' + esc(item.moderation_reason) : '') + '</li>';
      }).join('');
      box.innerHTML = '<div class="mt-3 rounded-lg bg-gray-50 p-3">'
        + '<p class="text-xs font-bold">Listings</p><ul class="mt-1">' + (listings || '<li class="text-xs text-gray-500">None</li>') + '</ul>'
        + textsHtml(person.proposed_follow_up)
        + '<button type="button" class="kd-btn mt-2" data-poster-draft-save>Save draft only (do not send)</button>'
        + '<p class="text-xs text-gray-500 mt-1" data-poster-draft-status></p>'
        + '</div>';
      var lang = q('[data-poster-lang]', box);
      var area = q('[data-poster-draft]', box);
      if (lang && area && person.proposed_follow_up && person.proposed_follow_up.texts) {
        lang.addEventListener('change', function () {
          area.value = person.proposed_follow_up.texts[lang.value] || '';
        });
      }
      var save = q('[data-poster-draft-save]', box);
      if (save) save.addEventListener('click', function () { saveDraft(key, box, lang && lang.value); });
    } catch (error) {
      box.innerHTML = '<p class="text-xs text-red-800 mt-2">' + esc(error.message || 'Could not open this person.') + '</p>';
    }
  }

  async function saveDraft(key, box, language) {
    var status = q('[data-poster-draft-status]', box);
    if (status) status.textContent = 'Saving draft…';
    try {
      var res = await fetch('/api/admin/agent-manager/posters/' + encodeURIComponent(key) + '/draft-followup', {
        method: 'POST',
        credentials: 'same-origin',
        headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
        body: JSON.stringify({ language: language || 'en' })
      });
      var body = await res.json().catch(function () { return {}; });
      if (!res.ok || body.ok === false) throw new Error(body.error || ('Error ' + res.status));
      if (status) status.textContent = 'Draft saved. Nothing was sent.';
    } catch (error) {
      if (status) status.textContent = error.message || 'Could not save the draft.';
    }
  }

  window.adminPosterRosterLoad = function adminPosterRosterLoad() {
    load();
  };
  window.adminPosterRosterRender = function adminPosterRosterRender(response) {
    return pageHtml(response || { data: [], pagination: { total: 0, pages: 1 } });
  };
})();
