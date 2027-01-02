/* Staff desk (Arthur, 21 Nov 2026).
 * A sidebar for every staff login and a "Good morning <name>" home: today's
 * numbers against targets, this week vs last week, this month vs last month,
 * today's checklist and day planner, and a "behind" nudge.
 * Plus My performance, My pay, Connect your phone, Profile (photo, private ID)
 * and Settings. Everything is the signed-in person's own data.
 * The old staff sections stay where they are in the page; the sidebar only
 * shows or hides them, so the calling screen is never moved or reloaded. */
(function () {
  'use strict';
  if (window.staffDesk) return;
  var S = { mounted: false, page: '', scope: '', home: null, homeErr: '', timer: null, busy: false };
  var KMS = 3 * 3600000;
  function q(sel, root) { return (root || document).querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n(v) { return Number(v || 0); }
  function fmt(v) { return n(v).toLocaleString('en-GB'); }
  function ugx(v) { return 'UGX ' + fmt(v); }
  function pad(x) { return (x < 10 ? '0' : '') + x; }
  function dur(s) { s = Math.round(n(s)); if (s < 60) return s + 's'; var m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + pad(m % 60); }
  function niceDay(day) { if (!day) return ''; var p = String(day).slice(0, 10).split('-'); var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function monthName(day) { var p = String(day || '').split('-'); if (p.length < 2) return ''; return new Date(Date.UTC(+p[0], +p[1] - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  function api(path, opts) {
    opts = opts || {};
    var h = { Accept: 'application/json' };
    if (typeof window.adminAuthHeaders === 'function') { try { Object.assign(h, window.adminAuthHeaders()); } catch (x) { /* cookie auth */ } }
    if (opts.body) h['Content-Type'] = 'application/json';
    return fetch((opts.root || '/api/admin') + path, { method: opts.method || 'GET', credentials: 'same-origin', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || j.ok === false) { var e = new Error(j.error || j.message || ('Error ' + r.status)); e.status = r.status; throw e; } return j.data !== undefined ? j.data : j; });
    });
  }

  // Phone eye on the desk lists (Sharon, 15 Dec 2026): Ronald and Zam could only
  // see the last 3 digits of the people they want to call back to chase payment.
  // The number stays hidden; tap the eye to see it for 10 seconds, then it hides
  // again. Every look is logged on the server.
  var EYE_MS = 10 * 1000;
  var EYE_I18N = {
    en: { show: 'Show number', hide: 'Hide number', none: 'No number on file.' },
    lg: { show: 'Laga ennamba', hide: 'Kweka ennamba', none: 'Tewali nnamba eriwo.' },
    sw: { show: 'Onyesha namba', hide: 'Ficha namba', none: 'Hakuna namba iliyohifadhiwa.' },
    ac: { show: 'Nyut namba', hide: 'Kan namba', none: 'Namba pe tye.' },
    ny: { show: 'Oreeka enamba', hide: 'Shereka enamba', none: 'Tihariho namba.' },
    rn: { show: 'Erekana inomero', hide: 'Hisha inomero', none: 'Nta nomero ihari.' },
    sm: { show: 'Lagisa enamba', hide: 'Kisa enamba', none: 'Namba nkaiwo.' },
    am: { show: 'ቁጥሩን አሳይ', hide: 'ቁጥሩን ደብቅ', none: 'የተመዘገበ ቁጥር የለም።' },
    ar: { show: 'إظهار الرقم', hide: 'إخفاء الرقم', none: 'لا يوجد رقم مسجّل.' }
  };
  function eyeLang() { var lang = 'en'; try { lang = String(window.currentLang || localStorage.getItem('makaug_lang') || 'en'); } catch (x) { lang = 'en'; } return EYE_I18N[lang] ? lang : 'en'; }
  function eyeT(key) { return (EYE_I18N[eyeLang()] || EYE_I18N.en)[key] || EYE_I18N.en[key] || key; }
  function phoneEye(kind, id) {
    if (!id) return '';
    var label = eyeT('show');
    return '<button type="button" class="sd-phone-eye" data-sd-phone-eye="' + esc(kind) + '" data-sd-phone-id="' + esc(id) + '" title="' + esc(label) + '" aria-label="' + esc(label) + '" style="display:inline-flex;align-items:center;justify-content:center;margin-left:4px;border:1px solid #cbd5e1;background:#fff;border-radius:999px;width:26px;height:26px;font-size:13px;cursor:pointer;vertical-align:middle;padding:0">👁</button>';
  }
  function bindPhoneEyes(host) {
    qa('[data-sd-phone-eye]', host).forEach(function (b) {
      if (b.getAttribute('data-sd-phone-bound')) return;
      b.setAttribute('data-sd-phone-bound', '1');
      b.onclick = function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        var span = b.previousElementSibling;
        if (!span || !span.hasAttribute('data-sd-phone-text')) return;
        if (b.getAttribute('data-sd-phone-open')) { hideEye(b, span); return; }
        b.disabled = true;
        api('/desk/reveal-phone', { method: 'POST', body: { kind: b.getAttribute('data-sd-phone-eye'), id: b.getAttribute('data-sd-phone-id') } }).then(function (d) {
          b.disabled = false;
          var phone = String((d && d.phone) || '');
          if (!phone) { window.alert(eyeT('none')); return; }
          if (!span.hasAttribute('data-sd-phone-masked')) span.setAttribute('data-sd-phone-masked', span.textContent);
          var tel = phone.replace(/[^\d+]/g, '');
          span.innerHTML = '<a href="tel:' + esc(tel) + '" style="font-weight:800;color:#166534;text-decoration:underline" data-sd-phone-revealed>' + esc(phone) + '</a>';
          b.setAttribute('data-sd-phone-open', '1'); b.title = eyeT('hide'); b.setAttribute('aria-label', eyeT('hide'));
          clearTimeout(Number(b.getAttribute('data-sd-phone-timer')) || 0);
          b.setAttribute('data-sd-phone-timer', String(setTimeout(function () { hideEye(b, span); }, EYE_MS)));
        }, function (e) { b.disabled = false; window.alert(e.message || eyeT('none')); });
      };
    });
  }
  function hideEye(b, span) {
    clearTimeout(Number(b.getAttribute('data-sd-phone-timer')) || 0);
    span.textContent = span.getAttribute('data-sd-phone-masked') || span.textContent;
    b.removeAttribute('data-sd-phone-open'); b.title = eyeT('show'); b.setAttribute('aria-label', eyeT('show'));
  }

  // ------------------------------------------------------------ pages ----
  // [id, icon, label, sections of the old page it shows, staff (not caller) only]
  var NAV = [
    ['Today', [['home', '🏠', 'Dashboard'], ['blackboard', '📋', 'Notification Blackboard'], ['calls', '📞', 'Calls', ['staff-calling-card']], ['perf', '📈', 'My performance']]],
    ['Pipeline', [['pipeline', '🧭', 'My pipeline'], ['approve', '✅', 'Agents to approve'], ['owes', '💸', 'Owes us money'], ['agents', '👩‍💼', 'Agents & owners', ['staff-agents-owners']], ['missed', '📵', 'Missed calls']]],
    ['Payments', [['payments', '🧾', 'Record payments']]],
    ['Work', [['review', '🏡', 'Agent properties to review', ['staff-booking-escalations', 'staff-review-grid']], ['found', '🌐', 'Found online to review', ['staff-source-panel'], 1], ['stays', '🛏️', 'Short stays', ['staff-short-term-control', 'staff-video-caption-conflicts'], 1],
      ['leads', '💬', 'Leads & WhatsApp', [], 1], ['harvest', '🔎', 'Harvest', ['staff-source-panel'], 1], ['tools', '🧰', 'Desk tools', ['staff-king-tools'], 1], ['howto', '🎓', 'How to', ['staff-training-panel'], 1]]],
    ['Team', [['msgs', '📣', 'Messages from King'], ['rules', '📘', 'Rules, T&Cs & hours'], ['videos', '🎬', 'How-to videos'], ['lessons', '💡', 'Rejections & lessons']]],
    ['Me', [['pay', '💰', 'My pay'], ['payslips', '📄', 'Payslips'], ['connect', '📱', 'Connect your phone'], ['profile', '🪪', 'Profile'], ['settings', '⚙️', 'Settings', ['staff-settings-panel']]]]
  ];
  var KNOWN = ['staff-calling-card', 'staff-booking-escalations', 'staff-header-card', 'staff-short-term-control', 'staff-video-caption-conflicts', 'staff-settings-panel', 'staff-kpi-grid', 'staff-review-grid', 'staff-source-panel', 'staff-leads-grid', 'staff-home-seekers', 'staff-king-tools', 'staff-training-panel', 'staff-agents-owners'];
  var NEW_PAGES = ['home', 'blackboard', 'perf', 'pay', 'payslips', 'profile', 'settings', 'pipeline', 'approve', 'owes', 'missed', 'payments', 'leads', 'msgs', 'rules', 'videos', 'lessons'];
  // Agents & owners (Arthur, 15 Dec 2026): the King agents view for every staff
  // login, callers included. Its label is translated like the rest of the site.
  var AGENTS_LABEL = { en: 'Agents & owners', lg: "Ba-agenti n'bannannyini", sw: 'Mawakala na wamiliki', ac: 'Agent ki wego gang', ny: 'Ba-agenti na banyeine', rn: 'Ba-agenti na banyineeyo', sm: "Ba-agenti n'abeene", am: 'ወኪሎች እና ባለቤቶች', ar: 'الوكلاء والملاك' };
  var BB_I18N = {
    en: { nav: 'Notification Blackboard', title: 'Notification Blackboard', sub: 'Agents missing National IDs, clean real names, or social media links — priority call list for Monday.', missing_id: 'Missing ID', missing_name: 'Handle / messy name', missing_socials: 'Missing socials', all: 'All needing attention', open_btn: 'Open Notification Blackboard', copy_script: 'Copy Monday Calling Script', copied: 'Copied!', edit: 'Edit details', save: 'Save details', cancel: 'Cancel', copy_link: 'Copy profile link', how_to: 'How to update & share an agent profile', script_title: 'Monday Calling Script', show_script: 'Show full script', hide_script: 'Hide script', listings: 'live listings', none: 'All active agents are up to date!' },
    lg: { nav: "Ekipande ky'Obubaka", title: "Ekipande ky'Obubaka", sub: "Ba-agenti abatalina ndagamuntu (ID), amannya amatufu, oba emikutu gya social media — ab'okukubira ku Mmande.", missing_id: 'Teri ID', missing_name: 'Erinnya teritereevu', missing_socials: 'Teri social links', all: 'Bonna abetaaga okukwatibwako', open_btn: "Ggulawo Ekipande ky'Obubaka", copy_script: "Koppa ebigambo by'essimu bya Mmande", copied: 'Kikoppeddwa!', edit: 'Kyuusa ebikwata ku agent', save: 'Tereka', cancel: 'Sazaamu', copy_link: 'Koppa link ya profile', how_to: "Engeri y'okukyusa n'okugabana profile ya agent", script_title: "Ebigambo by'okukuba essimu ku Mmande", show_script: 'Laga ebigambo byonna', hide_script: 'Kweka ebigambo', listings: 'ebirango ebikola', none: 'Ba-agenti bonna batereddwamu bulungi!' },
    sw: { nav: 'Ubao wa Arifa', title: 'Ubao wa Arifa', sub: 'Mawakala wanaokosa vitambulisho (ID), majina kamili halisi, au viungo vya mitandao ya kijamii — orodha ya simu za Jumatatu.', missing_id: 'Anakosa ID', missing_name: 'Jina la utani / halijakamilika', missing_socials: 'Anakosa mitandao', all: 'Wote wanaohitaji hatua', open_btn: 'Fungua Ubao wa Arifa', copy_script: 'Nakili Mwongozo wa Jumatatu', copied: 'Imenakiliwa!', edit: 'Hariri maelezo', save: 'Hifadhi', cancel: 'Ghairi', copy_link: 'Nakili kiungo cha wasifu', how_to: 'Jinsi ya kusasisha na kushiriki wasifu wa wakala', script_title: 'Mwongozo wa Simu za Jumatatu', show_script: 'Onyesha mwongozo wote', hide_script: 'Ficha mwongozo', listings: 'matangazo hai', none: 'Mawakala wote wamesasishwa!' },
    ac: { nav: 'Bao me Ngec', title: 'Bao me Ngec', sub: 'Agent ma peke ki ID, nying kikome, onyo link me social media — nying me goyo cim i Ceng Baraja.', missing_id: 'ID peke', missing_name: 'Nying pe tye atir', missing_socials: 'Social links peke', all: 'Ducu ma mito kony', open_btn: 'Yab Bao me Ngec', copy_script: 'Kop lok me goyo cim', copied: 'Kikopo!', edit: 'Yub ngec', save: 'Gwok', cancel: 'Juk', copy_link: 'Kop link me profile', how_to: 'Kit me yubo ki poko profile pa agent', script_title: 'Lok me Goyo Cim i Ceng Baraja', show_script: 'Nyut lok ducu', hide_script: 'Kan lok', listings: 'jami ma tye ka tic', none: 'Agent ducu giyubo maber!' },
    ny: { nav: "Ekipande ky'Amakuru", title: "Ekipande ky'Amakuru", sub: 'Ba-agenti abataine ndagamuntu (ID), amaziina gabo gonyini, nari emikutu ya social media.', missing_id: 'Tihariho ID', missing_name: 'Eiziina tirihikire', missing_socials: 'Tihariho social links', all: 'Boona abarikwenda obuyambi', open_btn: "Igura Ekipande ky'Amakuru", copy_script: "Kopa ebigambo by'esimu", copied: 'Kikopirwe!', edit: 'Hindura amakuru', save: 'Biika', cancel: 'Sazamu', copy_link: 'Kopa link ya profile', how_to: "Oku orikuhindura n'okugabana profile ya agent", script_title: "Ebigambo by'okuteera esimu", show_script: 'Yoreka byona', hide_script: 'Shereka', listings: 'ebirango ebiriho', none: 'Ba-agenti boona bahikire!' },
    rn: { nav: "Ekipande ky'Amakuru", title: "Ekipande ky'Amakuru", sub: 'Ba-agenti abataine ndagamuntu (ID), amaziina gabo gonyini, nari emikutu ya social media.', missing_id: 'Tihariho ID', missing_name: 'Eiziina tirihikire', missing_socials: 'Tihariho social links', all: 'Boona abarikwenda obuyambi', open_btn: "Igura Ekipande ky'Amakuru", copy_script: "Kopa ebigambo by'esimu", copied: 'Kikopirwe!', edit: 'Hindura amakuru', save: 'Biika', cancel: 'Sazamu', copy_link: 'Kopa link ya profile', how_to: "Oku orikuhindura n'okugabana profile ya agent", script_title: "Ebigambo by'okuteera esimu", show_script: 'Yoreka byona', hide_script: 'Shereka', listings: 'ebirango ebiriho', none: 'Ba-agenti boona bahikire!' },
    sm: { nav: "Ekipande ky'Amakuru", title: "Ekipande ky'Amakuru", sub: 'Ba-agenti abazira ndagamuntu (ID), amaina amatufu, oba emikutu gya social media.', missing_id: 'Ezira ID', missing_name: 'Eliina tiliteleire', missing_socials: 'Ezira social links', all: 'Boona abeetaaga okuyambibwa', open_btn: "Igulawo Ekipande ky'Amakuru", copy_script: "Koppa ebigambo by'esimu", copied: 'Kikoppeddwa!', edit: 'Kyuusa amakuru', save: 'Tereka', cancel: 'Sazaamu', copy_link: 'Koppa link ya profile', how_to: "Engeri y'okukyusa n'okugabana profile ya agent", script_title: "Ebigambo by'okukuba esimu ku Mmande", show_script: 'Laga byona', hide_script: 'Kweka', listings: 'ebirango ebikola', none: 'Ba-agenti boona batereire!' },
    am: { nav: 'የማስታወቂያ ሰሌዳ', title: 'የማስታወቂያ ሰሌዳ', sub: 'መታወቂያ (ID)፣ ሙሉ እውነተኛ ስም ወይም የማህበራዊ ሚዲያ ሊንክ የሌላቸው ወኪሎች — የሰኞ የጥሪ ዝርዝር።', missing_id: 'መታወቂያ የለም', missing_name: 'ሙሉ ስም ያስፈልጋል', missing_socials: 'ማህበራዊ ሚዲያ የለም', all: 'ትኩረት የሚፈልጉ ሁሉ', open_btn: 'የማስታወቂያ ሰሌዳ ክፈት', copy_script: 'የሰኞ የጥሪ መመሪያ ቅዳ', copied: 'ተቀድቷል!', edit: 'ዝርዝር አርትዕ', save: 'አስቀምጥ', cancel: 'ሰርዝ', copy_link: 'የፕሮፋይል ሊንክ ቅዳ', how_to: 'የወኪል ፕሮፋይል እንዴት እንደሚዘመንና እንደሚጋራ', script_title: 'የሰኞ የስልክ ጥሪ መመሪያ', show_script: 'ሙሉ መመሪያ አሳይ', hide_script: 'መመሪያ ደብቅ', listings: 'ንቁ ማስታወቂያዎች', none: 'ሁሉም ወኪሎች ተዘምነዋል!' },
    ar: { nav: 'لوحة الإشعارات', title: 'لوحة الإشعارات', sub: 'الوكلاء الذين تنقصهم الهوية الوطنية أو الاسم الحقيقي الكامل أو روابط التواصل الاجتماعي — قائمة مكالمات الإثنين.', missing_id: 'الهوية ناقصة', missing_name: 'اسم مستعار / غير مكتمل', missing_socials: 'روابط التواصل ناقصة', all: 'الكل يحتاج متابعة', open_btn: 'فتح لوحة الإشعارات', copy_script: 'نسخ نص مكالمات الإثنين', copied: 'تم النسخ!', edit: 'تعديل البيانات', save: 'حفظ', cancel: 'إلغاء', copy_link: 'نسخ رابط الملف', how_to: 'كيفية تحديث ومشاركة ملف الوكيل', script_title: 'نص مكالمات يوم الإثنين', show_script: 'عرض النص الكامل', hide_script: 'إخفاء النص', listings: 'إعلانات نشطة', none: 'جميع الوكلاء محدثون!' }
  };
  function bbT(k) { var l = String((document.documentElement && document.documentElement.lang) || 'en').slice(0, 2).toLowerCase(); return (BB_I18N[l] && BB_I18N[l][k]) || BB_I18N.en[k] || k; }
  var BB_STATE = { data: null, filter: 'all', editingId: '', scriptOpen: true, saving: false, err: '' };
  // Payslips (Arthur, 15 Dec 2026): private, own payslips only, translated like the rest of the site.
  var PS_I18N = {
    en: { nav: 'Payslips', intro: 'Your own payslips, month by month. Only you and Arthur can see them.', none: 'No payslips yet. Each one appears here on the day it is paid.', view: 'View', download: 'Download', view_slip: 'View payslip', err: 'Could not open the payslip. Please try again.', loading: 'Loading…', king_title: 'Upload a payslip', who: 'Staff member', month: 'Month', release: 'Show it from (Kampala time)', file: 'PDF file', notice: 'Message (optional)', upload: 'Upload', uploaded: 'Uploaded. It shows on their desk at the time you chose.', all: 'All payslips', scheduled: 'Scheduled', released: 'Released', viewed: 'Viewed' },
    lg: { nav: "Empapula z'omusaala", intro: "Empapula zo ez'omusaala, buli mwezi. Ggwe ne Arthur mwekka be muziraba.", none: "Tewannaba kubaawo mpapula za musaala. Buli emu ejja wano ku lunaku lw'osasulwa.", view: 'Laba', download: 'Wanula', view_slip: "Laba olupapula lw'omusaala", err: 'Olupapula terugguse. Gezaako nate.', loading: 'Kikyajja…', king_title: "Teekako olupapula lw'omusaala", who: 'Omukozi', month: 'Omwezi', release: 'Lulabike okuva (essaawa za Kampala)', file: 'Fayiro ya PDF', notice: 'Obubaka (si bwa tteeka)', upload: 'Teekako', uploaded: "Kiteekeddwako. Kijja kulabika ku desk ye mu kiseera ky'olonze.", all: "Empapula zonna ez'omusaala", scheduled: 'Kitegekeddwa', released: 'Kifulumiziddwa', viewed: 'Kirabiddwa' },
    sw: { nav: 'Hati za mshahara', intro: 'Hati zako za mshahara, mwezi kwa mwezi. Ni wewe na Arthur pekee mnaoweza kuziona.', none: 'Bado hakuna hati za mshahara. Kila moja itaonekana hapa siku utakapolipwa.', view: 'Tazama', download: 'Pakua', view_slip: 'Tazama hati ya mshahara', err: 'Imeshindikana kufungua hati ya mshahara. Tafadhali jaribu tena.', loading: 'Inapakia…', king_title: 'Pakia hati ya mshahara', who: 'Mfanyakazi', month: 'Mwezi', release: 'Ionekane kuanzia (saa za Kampala)', file: 'Faili ya PDF', notice: 'Ujumbe (si lazima)', upload: 'Pakia', uploaded: 'Imepakiwa. Itaonekana kwenye dawati lake wakati uliochagua.', all: 'Hati zote za mshahara', scheduled: 'Imepangwa', released: 'Imetolewa', viewed: 'Imetazamwa' },
    ac: { nav: 'Karatac me mucara', intro: 'Karatac me mucarani, dwe ki dwe. In ki Arthur keken aye wunyeno.', none: 'Pud pe tye karatac me mucara. Acel acel bi nen kany i nino ma giculi iye.', view: 'Nen', download: 'Gam', view_slip: 'Nen karatac me mucara', err: 'Pe otwere yabo karatac me mucara. Tim ber i tem doki.', loading: 'Tye ka keto…', king_title: 'Ket karatac me mucara', who: 'Latic', month: 'Dwe', release: 'Nyute cakke (cawa me Kampala)', file: 'Fail me PDF', notice: 'Kwena (pe mitte)', upload: 'Ket', uploaded: 'Kiketo. Bi nen i desk ne i cawa ma iyero.', all: 'Karatac me mucara ducu', scheduled: 'Kiyubo', released: 'Kiyabo', viewed: 'Kineno' },
    ny: { nav: "Empapura z'omushahara", intro: "Empapura zawe z'omushahara, buri kwezi. Iwe na Arthur mwenka nimwe murikuzireeba.", none: "Tihaine mpapura z'omushahara. Buri emwe neija kureebeka aha kiro eki orikushashurwa.", view: 'Reeba', download: 'Tunga', view_slip: "Reeba orupapura rw'omushahara", err: 'Tiribaasize kwigura orupapura. Gyezaho kandi.', loading: 'Nikiiza…', king_title: "Teekaho orupapura rw'omushahara", who: 'Omukozi', month: 'Okwezi', release: 'Rureebeke kurugira (saaha za Kampala)', file: 'Faire ya PDF', notice: 'Obutumwa (tibuli bwa buhame)', upload: 'Teekaho', uploaded: 'Kyateirweho. Nikiija kureebeka aha desk ye aha saaha ei watoranize.', all: "Empapura zoona z'omushahara", scheduled: 'Kitegekirwe', released: 'Kyarekurwe', viewed: 'Kyareebirwe' },
    rn: { nav: "Empapura z'omusaara", intro: "Empapura zaawe z'omusaara, buli kwezi. Iwe na Arthur mwonka nimwo murukuzirora.", none: "Tihanabaho mpapura z'omusaara. Buli emu eraija kurorwa hanu ha kiro ky'orukusasurwa.", view: 'Rora', download: 'Toola', view_slip: "Rora orupapura rw'omusaara", err: 'Tikisoboire kwigura orupapura. Geragara nubundi.', loading: 'Nikiija…', king_title: "Teekaho orupapura rw'omusaara", who: 'Omukozi', month: 'Okwezi', release: 'Rurorwe kuruga (saaha za Kampala)', file: 'Fayiro ya PDF', notice: 'Obutumwa (tibuli bwa maani)', upload: 'Teekaho', uploaded: 'Kyateirweho. Kiraboneka ha desk ye ha saaha eyi watoroine.', all: "Empapura zoona z'omusaara", scheduled: 'Kitegekerwe', released: 'Kirekeirwe', viewed: 'Kirorwe' },
    sm: { nav: "Empapula z'omusaala", intro: "Empapula zo ez'omusaala, buli mwezi. Iwe na Arthur mwenka niimwe muziraba.", none: "Tewannabaawo mpapula za musaala. Buli emu eijja wano ku lunaku lw'osasulwa.", view: 'Laba', download: 'Wanula', view_slip: "Laba olupapula lw'omusaala", err: 'Olupapula terugguse. Gezaaku nate.', loading: 'Kiizza…', king_title: "Teekaku olupapula lw'omusaala", who: 'Omukozi', month: 'Omwezi', release: 'Lulabike okuva (saawa za Kampala)', file: 'Fayiro ya PDF', notice: 'Obubaka (si bwa tteeka)', upload: 'Teekaku', uploaded: "Kiteekeibwaku. Kiija kulabika ku desk ye mu kiseera ky'olondere.", all: "Empapula zonna ez'omusaala", scheduled: 'Kitegekeibwa', released: 'Kifulumiziibwa', viewed: 'Kirabiibwa' },
    am: { nav: 'የደመወዝ ወረቀቶች', intro: 'የእርስዎ የደመወዝ ወረቀቶች፣ በየወሩ። እርስዎ እና አርተር ብቻ ማየት ትችላላችሁ።', none: 'እስካሁን የደመወዝ ወረቀት የለም። እያንዳንዱ በሚከፈልበት ቀን እዚህ ይታያል።', view: 'ይመልከቱ', download: 'ያውርዱ', view_slip: 'የደመወዝ ወረቀቱን ይመልከቱ', err: 'የደመወዝ ወረቀቱን መክፈት አልተቻለም። እባክዎ እንደገና ይሞክሩ።', loading: 'በመጫን ላይ…', king_title: 'የደመወዝ ወረቀት ይስቀሉ', who: 'ሠራተኛ', month: 'ወር', release: 'ከዚህ ጊዜ ጀምሮ ይታይ (የካምፓላ ሰዓት)', file: 'PDF ፋይል', notice: 'መልዕክት (አማራጭ)', upload: 'ይስቀሉ', uploaded: 'ተሰቅሏል። በመረጡት ሰዓት በዴስካቸው ላይ ይታያል።', all: 'ሁሉም የደመወዝ ወረቀቶች', scheduled: 'ቀጠሮ ተይዞለታል', released: 'ተለቋል', viewed: 'ታይቷል' },
    ar: { nav: 'قسائم الراتب', intro: 'قسائم راتبك، شهرًا بشهر. لا يراها إلا أنت وآرثر.', none: 'لا توجد قسائم راتب بعد. تظهر كل قسيمة هنا في يوم الدفع.', view: 'عرض', download: 'تنزيل', view_slip: 'عرض قسيمة الراتب', err: 'تعذّر فتح قسيمة الراتب. حاول مرة أخرى.', loading: 'جارٍ التحميل…', king_title: 'رفع قسيمة راتب', who: 'الموظف', month: 'الشهر', release: 'تظهر من (بتوقيت كمبالا)', file: 'ملف PDF', notice: 'رسالة (اختياري)', upload: 'رفع', uploaded: 'تم الرفع. ستظهر في لوحة الموظف في الوقت الذي اخترته.', all: 'كل قسائم الراتب', scheduled: 'مجدولة', released: 'منشورة', viewed: 'تمت المشاهدة' }
  };
  function psLang() { var lang = 'en'; try { lang = String(window.currentLang || localStorage.getItem('makaug_lang') || 'en'); } catch (x) { lang = 'en'; } return PS_I18N[lang] ? lang : 'en'; }
  function psT(key) { var t = PS_I18N[psLang()] || PS_I18N.en; return t[key] || PS_I18N.en[key] || key; }
  function navLabel(i) {
    if (i && i[0] === 'payslips') return psT('nav');
    if (!i || i[0] !== 'agents') return i ? i[2] : '';
    var lang = 'en';
    try { lang = String(window.currentLang || localStorage.getItem('makaug_lang') || 'en'); } catch (x) { lang = 'en'; }
    return AGENTS_LABEL[lang] || AGENTS_LABEL.en;
  }
  function loadAgentsOwners() {
    var root = q('#staff-agents-owners-root'); if (!root) return;
    if (typeof window.adminAgentManagerLoad !== 'function') { root.innerHTML = '<p class="sd-muted">Loading agents…</p>'; setTimeout(function () { if (S.page === 'agents') loadAgentsOwners(); }, 1500); return; }
    try { window.adminAgentManagerLoad({ force: !root.dataset.agentManagerReady }); } catch (x) { root.innerHTML = '<p class="sd-msg err">' + esc(x.message || 'Could not load agents') + '</p>'; }
  }
  function items() { var out = []; NAV.forEach(function (g) { g[1].forEach(function (i) { out.push(i); }); }); return out; }
  function item(id) { return items().filter(function (i) { return i[0] === id; })[0]; }
  function allowed(i) { return !(i[4] && S.scope === 'caller'); }
  function css() {
    var out = [
      'body.sd-on #staff-hero{display:none!important}',
      // Staff desk is its own app: no public site header, language strip, footer or WhatsApp bubble.
      'body.sd-on > .mk-top-strip,body.sd-on > nav,body.sd-on > #language-spotlight,body.sd-on > footer,body.sd-on > #floating-whatsapp-link{display:none!important}',
      // One source per number: the old KPI tiles disagreed with the pages they summarise.
      'body.sd-on #staff-kpi-grid{display:none!important}',
      // Ops-only monitor detail (schedule, raw health codes, CLI commands) belongs to the King, not the desk.
      'body.sd-on #staff-source-monitor-status,body.sd-on #staff-source-monitor-health,body.sd-on #staff-source-monitor-window,body.sd-on #staff-source-monitor-cadence,body.sd-on #staff-source-monitor-rules,body.sd-on #staff-source-monitor-card > details{display:none!important}',
      'body.sd-on #page-staff-dashboard > .max-w-6xl{max-width:none;margin:0 0 0 256px;padding:20px 24px 48px}',
      // Every old section is hidden unless the open page lists it.
      'body.sd-on #staff-body > :not(#' + KNOWN.join('):not(#') + '){display:none!important}',
      'body.sd-on #staff-body > #staff-header-card{display:none!important}',
      'body.sd-on #staff-body{margin-top:0}',
      'body.sd-on:not([data-sd-page="' + NEW_PAGES.join('"]):not([data-sd-page="') + '"]) #sd-pages{display:none!important}',
      '#sd-side{position:fixed;left:0;top:var(--sd-top,64px);bottom:var(--sd-bot,0px);width:244px;background:#10291f;color:#e2f0e8;overflow:auto;z-index:40;padding:12px 10px 20px;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:none}',
      'body.sd-on #sd-side{display:block}',
      '#sd-side .sd-me{display:flex;gap:10px;align-items:center;background:rgba(255,255,255,.07);border-radius:14px;padding:10px;margin-bottom:8px;cursor:pointer}',
      '.sd-av{width:36px;height:36px;border-radius:50%;background:#15603f;display:grid;place-items:center;font-weight:900;color:#fff;overflow:hidden;flex:0 0 auto}.sd-av img{width:100%;height:100%;object-fit:cover}',
      '#sd-side .sd-g{font-size:11px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#86b39a;margin:14px 8px 6px}',
      '#sd-side button.sd-i{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:none;border:0;color:#e2f0e8;padding:9px 10px;border-radius:10px;font-size:14px;font-weight:600;cursor:pointer}',
      '#sd-side button.sd-i:hover{background:rgba(255,255,255,.08)}#sd-side button.sd-i.on{background:#15603f;color:#fff}',
      '#sd-side .sd-b{margin-left:auto;background:#f59e0b;color:#111;border-radius:999px;font-size:11px;font-weight:900;padding:1px 8px}',
      '#sd-side .sd-foot{margin-top:16px;border-top:1px solid rgba(255,255,255,.1);padding-top:10px}',
      '#sd-top{display:none}',
      '@media(max-width:1023px){body.sd-on #page-staff-dashboard > .max-w-6xl{margin-left:0;padding:12px 12px 40px}#sd-side{width:82vw;max-width:300px;transform:translateX(-105%);transition:transform .2s;box-shadow:0 0 40px rgba(0,0,0,.4)}body.sd-on.sd-drawer #sd-side{transform:none}',
      'body.sd-on #sd-top{display:flex;position:sticky;top:var(--sd-top,64px);z-index:39;align-items:center;gap:10px;background:#10291f;color:#fff;padding:10px 12px;margin:-12px -12px 12px;font-weight:800}#sd-top button{background:#15603f;border:0;color:#fff;border-radius:10px;padding:8px 12px;font-weight:900;font-size:16px}',
      '#sd-scrim{display:none}body.sd-on.sd-drawer #sd-scrim{display:block;position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:38}}',
      '.sd-page{font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a}',
      '.sd-h1{font-size:26px;font-weight:900;margin:0;line-height:1.2}.sd-sub{color:#64748b;font-size:13px;margin:4px 0 0}',
      '.sd-stages{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-top:6px}@media(max-width:1100px){.sd-stages{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:640px){.sd-stages{grid-template-columns:1fr}}.sd-pitem{border-top:1px solid #f1f5f9;padding:8px 0}.sd-count{background:#ecfdf5;color:#15603f;border-radius:999px;padding:1px 8px;font-size:12px;margin-left:4px}.sd-btn.sm{padding:5px 10px;font-size:12px;margin-top:4px}.sd-listings{margin-top:8px}.sd-listing{display:flex;gap:8px;align-items:center;margin-top:6px;font-size:12px}.sd-listing img{width:48px;height:48px;object-fit:cover;border-radius:8px;background:#e2e8f0;flex:0 0 48px}.sd-listing a{font-weight:700;color:#15603f;text-decoration:none}.sd-chip{display:inline-block;background:#f1f5f9;color:#334155;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;margin-left:4px}.sd-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.sd-actions .sd-btn.sm{margin-top:0}.sd-link{font-size:12px;word-break:break-all}',
      '.sd-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:14px}.sd-card h3{font-size:16px;font-weight:900;margin:0 0 10px}',
      '.sd-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:14px 0}@media(max-width:900px){.sd-kpis{grid-template-columns:repeat(2,1fr)}}',
      '.sd-kpi{display:flex;gap:12px;align-items:center}.sd-kpi .l{font-size:12px;color:#64748b;font-weight:700}.sd-kpi .v{font-size:24px;font-weight:900}.sd-kpi .t{font-size:12px;color:#64748b}',
      '.sd-table th,.sd-table td{padding:6px 8px;border-top:1px solid #f1f5f9;font-variant-numeric:tabular-nums}.sd-table th{color:#64748b;font-size:12px;font-weight:700;border-top:0}',
      '.sd-grid2{display:grid;grid-template-columns:1.3fr 1fr;gap:12px;margin-bottom:12px}@media(max-width:900px){.sd-grid2{grid-template-columns:1fr}}',
      '.sd-banner{border-radius:14px;padding:12px 14px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:12px;font-weight:700;font-size:14px}',
      '.sd-chip{display:inline-block;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:800}.sd-chip.warn{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca}',
      '.sd-banner.behind{background:#fff7ed;border:1px solid #fdba74;color:#9a3412}.sd-banner.ok{background:#f0fdf4;border:1px solid #bbf7d0;color:#166534}.sd-banner.info{background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a}',
      '#sd-arthur-notice{display:none}',
      'body.sd-on #sd-arthur-notice{display:block;margin:0 0 14px}',
      '.sd-arthur-notice-card{background:#fff7ed;border:2px solid #ea580c;border-radius:16px;padding:16px 18px;box-shadow:0 8px 24px rgba(154,52,18,.14);color:#7c2d12}',
      '.sd-arthur-notice-title{font-size:13px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;margin:0 0 8px;color:#9a3412;text-align:start}',
      '.sd-arthur-notice-link{color:inherit;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px;cursor:pointer}',
      '.sd-arthur-notice-body{font-size:16px;font-weight:600;line-height:1.45;margin:0 0 14px;color:#1c1917;text-align:start;white-space:pre-wrap}',
      '.sd-arthur-notice-card .sd-btn{min-height:44px;min-width:120px;padding:10px 18px;font-weight:900}',
      '@media(max-width:640px){.sd-arthur-notice-body{font-size:15px}.sd-arthur-notice-card .sd-btn{width:100%}}',
      '.sd-ps-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px 0;border-top:1px solid #e2e8f0}.sd-ps-row:first-child{border-top:0}.sd-ps-row b{font-size:16px}.sd-ps-acts{display:flex;gap:8px;flex-wrap:wrap}.sd-ps-acts .sd-btn,.sd-ps-form .sd-btn{min-height:44px;min-width:110px;font-weight:900}.sd-ps-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.sd-ps-form label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:800}.sd-ps-form input,.sd-ps-form select,.sd-ps-form textarea{min-height:40px;border:1px solid #cbd5e1;border-radius:10px;padding:8px;font:inherit}.sd-ps-form .sd-ps-wide{grid-column:1/-1}@media(max-width:640px){.sd-ps-form{grid-template-columns:1fr}.sd-ps-acts{width:100%}.sd-ps-acts .sd-btn{flex:1}}',
      '#sd-side .sd-b.red{background:#e11d48;color:#fff;box-shadow:0 0 0 2px rgba(225,29,72,.25)}',
      '.sd-king{background:#fef3c7;border:1px solid #fcd34d;color:#78350f;border-radius:12px;padding:10px 14px;font-weight:700;margin-bottom:12px}',
      '#sd-side .sd-b.red{background:#e11d48;color:#fff}.sl-red{display:inline-block;background:#dc2626;color:#fff;border-radius:999px;font-size:12px;font-weight:900;padding:1px 8px;vertical-align:middle;margin-left:6px}',
      '.sl-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0}@media(max-width:900px){.sl-kpis{grid-template-columns:repeat(2,1fr)}}.sl-kpi .v{font-size:24px;font-weight:900}.sl-kpi .v.red{color:#dc2626}.sl-kpi .l{font-size:12px;color:#64748b;font-weight:700}',
      '.sl-chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}.sl-chip{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:6px 12px;font-weight:800;font-size:13px;cursor:pointer;color:#0f172a}.sl-chip.on{background:#14532d;border-color:#14532d;color:#fff}',
      '.sl-cols{display:grid;grid-template-columns:1.35fr 1fr;gap:12px;align-items:start}@media(max-width:1023px){.sl-cols{grid-template-columns:1fr}}',
      '.sl-head{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:baseline}.sl-head h3{margin:0}.sl-head span{font-size:12px;color:#64748b}',
      '.sl-lead{display:grid;grid-template-columns:40px 1fr 150px;gap:10px;padding:12px 0;border-top:1px solid #eef2f7}@media(max-width:640px){.sl-lead{grid-template-columns:36px 1fr}.sl-lead .sl-act{grid-column:1/-1}}',
      '.sl-av{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:900;font-size:14px;background:#0ea5e9}',
      '.sl-who{font-weight:900}.sl-ph{color:#64748b;font-weight:700}.sl-st{display:inline-block;font-size:11px;font-weight:800;background:#e2e8f0;border-radius:6px;padding:1px 6px;margin-left:4px}.sl-want{margin-top:2px}.sl-src{font-size:12px;color:#64748b}',
      '.sl-bar{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:6px 0 4px}.sl-bar i{height:4px;border-radius:4px;background:#e2e8f0}.sl-bar i.on{background:#16a34a}.sl-next{font-size:13px}',
      '.sl-act{display:flex;flex-direction:column;gap:6px}.sl-act .sd-btn,.sl-act select{width:100%;text-align:center;text-decoration:none;box-sizing:border-box}.sl-act select{border:1px solid #cbd5e1;border-radius:10px;padding:8px;font-weight:800;background:#fff}',
      '.sl-when{display:flex;gap:6px;flex-wrap:wrap}.sl-when input{border:1px solid #cbd5e1;border-radius:8px;padding:6px;flex:1}',
      '.sl-chat{padding:10px 0;border-top:1px solid #eef2f7}.sl-msg{background:#ecfdf5;border:1px solid #bbf7d0;border-radius:10px;padding:8px 10px;margin:6px 0;white-space:pre-wrap;word-break:break-word}.sl-sug{font-size:13px}.sl-sug b{color:#15803d}',
      '.sl-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.sl-btns .sd-btn{text-decoration:none}.sl-note{font-size:12px;color:#64748b;border:1px dashed #cbd5e1;border-radius:10px;padding:8px 10px;margin-top:10px}.sl-ok{color:#15803d;font-weight:800;font-size:13px}',
      '.sd-btn{border:0;border-radius:10px;padding:9px 14px;font-weight:800;font-size:13px;cursor:pointer;background:#15603f;color:#fff}.sd-btn.ghost{background:#f1f5f9;color:#0f172a}.sd-btn:disabled{opacity:.6;cursor:wait}',
      '.sd-check{list-style:none;margin:0;padding:0}.sd-check li{display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:14px}.sd-check li:last-child{border:0}',
      '.sd-dot{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:900;flex:0 0 auto}.sd-dot.done{background:#dcfce7;color:#166534}.sd-dot.now{background:#dbeafe;color:#1d4ed8}.sd-dot.missed{background:#ffe4e6;color:#be123c}.sd-dot.todo{background:#f1f5f9;color:#64748b}',
      '.sd-check .p{margin-left:auto;font-weight:800;color:#334155;font-size:13px;white-space:nowrap}.sd-check .w{font-size:12px;color:#64748b}',
      '.sd-plan{display:grid;gap:6px}.sd-blk{display:grid;grid-template-columns:92px 1fr auto;gap:10px;align-items:center;border-radius:12px;padding:8px 10px;background:#f8fafc;font-size:13px}.sd-blk.now{background:#ecfdf5;outline:2px solid #15603f}.sd-blk.past{opacity:.7}',
      '.sd-bar{height:8px;background:#e2e8f0;border-radius:999px;overflow:hidden}.sd-bar i{display:block;height:100%;background:#15603f}',
      '.sd-table{width:100%;border-collapse:collapse;font-size:13px}.sd-table th{text-align:left;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.05em;padding:6px 4px;border-bottom:1px solid #e2e8f0}.sd-table td{padding:8px 4px;border-bottom:1px solid #f1f5f9}',
      '.sd-scroll{overflow-x:auto}.sd-muted{color:#64748b}.sd-up{color:#15803d;font-weight:800}.sd-down{color:#be123c;font-weight:800}',
      '.sd-form{display:grid;gap:10px;max-width:520px}.sd-form label{display:grid;gap:4px;font-size:13px;font-weight:700;color:#334155}.sd-form input,.sd-form select{border:1px solid #cbd5e1;border-radius:10px;padding:9px 10px;font-size:14px;font-weight:500}',
      '.sd-msg{font-size:13px;font-weight:700;min-height:18px}.sd-msg.err{color:#be123c}.sd-msg.ok{color:#166534}',
      '.sd-photo{width:96px;height:96px;border-radius:50%;background:#e2e8f0;overflow:hidden;display:grid;place-items:center;font-size:36px;font-weight:900;color:#475569}.sd-photo img{width:100%;height:100%;object-fit:cover}',
      '.sd-big{font-size:28px;font-weight:900}.sd-row{display:flex;gap:12px;align-items:center;flex-wrap:wrap;justify-content:space-between}'
    ];
    // Show an old section only on the pages that list it.
    var map = {};
    items().forEach(function (i) { (i[3] || []).forEach(function (sec) { (map[sec] = map[sec] || []).push(i[0]); }); });
    KNOWN.forEach(function (sec) {
      var pages = map[sec] || [];
      out.push('body.sd-on' + pages.map(function (p) { return ':not([data-sd-page="' + p + '"])'; }).join('') + ' #staff-body > #' + sec + '{display:none!important}');
    });
    // Callers only ever see their own pages; the payout form needs a full staff login.
    out.push('body.sd-on.sd-caller #staff-body > #staff-settings-panel{display:none!important}');
    // Reports and activity sit in the review grid but 403 on a caller login,
    // and used to stay on "Reports loading..." forever.
    out.push('body.sd-on.sd-caller #staff-review-side{display:none!important}');
    out.push('body.sd-on.sd-caller #staff-review-grid{display:block}');
    return out.join('\n');
  }
  function injectCss() { if (q('#sd-css')) return; var st = document.createElement('style'); st.id = 'sd-css'; st.textContent = css(); document.head.appendChild(st); }

  function headerHeight() {
    var pinned = 0;
    qa('header, nav, body > div, body > header, [class*="sticky"], [class*="fixed"]').forEach(function (el) {
      if (el.id === 'sd-side' || el.id === 'sd-top' || el.id === 'sd-scrim' || el.closest('#sd-side') || el.closest('#mkc-overlay')) return;
      var cs = getComputedStyle(el); if (cs.position !== 'sticky' && cs.position !== 'fixed') return;
      var r = el.getBoundingClientRect(); if (r.top <= 1 && r.bottom > 0 && r.bottom < 220 && r.width > window.innerWidth * 0.6) pinned = Math.max(pinned, r.bottom);
    });
    // The public header is hidden on the desk, so normally nothing is pinned and the sidebar starts at the very top.
    return Math.round(Math.max(pinned, 0));
  }
  // The sidebar stops where the dashboard ends, so it never covers anything below it.
  function bottomGap() { var pg = q('#page-staff-dashboard'); if (!pg) return 0; var r = pg.getBoundingClientRect(); if (!r.height) return 0; return Math.max(0, Math.round(window.innerHeight - r.bottom)); }
  function placeSide() { var st = document.documentElement.style; st.setProperty('--sd-top', headerHeight() + 'px'); st.setProperty('--sd-bot', bottomGap() + 'px'); }
  function staffVisible() { var b = q('#staff-body'); var pg = q('#page-staff-dashboard'); return !!(b && !b.classList.contains('hidden') && pg && pg.offsetParent !== null); }

  function me() { return (S.home && S.home.me) || {}; }
  function avatar(photo, name) { return photo ? '<img alt="" src="' + esc(photo) + '">' : esc((String(name || '?').trim()[0] || '?').toUpperCase()); }
  // Red count badges (Arthur, 22 Nov 2026): every action queue, each count from the same source as its page.
  var BADGE_OF = { calls: ['to_call', 'numbers to call today'], pipeline: ['follow_ups_due', 'follow-ups due now'], approve: ['approve', 'agents waiting for approval'], owes: ['owes', 'agents who owe us money'],
    missed: ['missed', 'missed calls to ring back'], blackboard: ['jobs', 'jobs from Phillip to close'], review: ['review_agent', 'agent properties waiting for review'], found: ['review_found', 'found-online properties waiting for review'] };
  function sideCount(id) {
    var b = S.badges || {}; var def = BADGE_OF[id]; if (!def) return null;
    var v = b[def[0]]; if (!(Number(v) > 0)) return null;
    return { n: Number(v), title: Number(v) + ' ' + def[1] };
  }
  function loadBadges() {
    if (S.badgesBusy) return; S.badgesBusy = true;
    var jobs = [api('/desk/badges').then(function (d) { var b = S.badges || {}; ['to_call', 'follow_ups_due', 'approve', 'owes', 'missed', 'missed_whatsapp', 'outcome_owed', 'jobs'].forEach(function (k) { b[k] = d[k]; }); S.badges = b; }, function () { /* badges only */ })];
    jobs.push(api('/properties/review-counts', { root: '/api/staff' }).then(function (d) { var b = S.badges || {}; b.review_agent = d.agent; if (S.scope !== 'caller') b.review_found = d.found_online; S.badges = b; }, function () { /* badges only */ }));
    return Promise.all(jobs).then(function () { S.badgesBusy = false; S.badgesAt = Date.now(); drawSide(); if (S.page === 'home' && S.home && S.home.king_view) drawHome(); if (S.page === 'pipeline') duePipelineNote(); }, function () { S.badgesBusy = false; });
  }
  function drawSide() {
    var side = q('#sd-side'); if (!side) return;
    var m = me(); var behind = S.home && S.home.pace && S.home.pace.behind;
    side.innerHTML = '<div class="sd-me" data-sd-go="profile"><div class="sd-av">' + avatar(m.photo, m.first_name) + '</div><div><b>' + esc(m.first_name || 'Staff') + '</b><div style="font-size:12px;color:#86b39a">' + (S.home && S.home.king_view ? (S.home.no_calling_name ? 'Review desk' : 'Viewing as King') : (S.scope === 'caller' ? 'Calling team' : 'Staff')) + '</div></div></div>'
      + NAV.map(function (g) {
        var list = g[1].filter(allowed);
        if (!list.length) return '';
        return '<div class="sd-g">' + esc(g[0]) + '</div>' + list.map(function (i) {
          var count = sideCount(i[0]);
          var badge = count ? '<span class="sd-b red" data-sd-badge="' + esc(i[0]) + '" title="' + esc(count.title) + '">' + esc(count.n > 99 ? '99+' : count.n) + '</span>' : (i[0] === 'home' && behind ? '<span class="sd-b" data-sd-badge="behind">behind</span>' : (i[0] === 'profile' && S.home && (S.home.profile_missing || []).length ? '<span class="sd-b" data-sd-badge="profile">' + S.home.profile_missing.length + '</span>' : (i[0] === 'leads' && S.leadsAction ? '<span class="sd-b red" data-sd-badge="leads">' + S.leadsAction + '</span>' : (i[0] === 'msgs' && S.hubUnread ? '<span class="sd-b red" data-sd-badge="msgs">' + S.hubUnread + '</span>' : ''))));
          return '<button type="button" class="sd-i' + (i[0] === S.page ? ' on' : '') + '" data-sd-go="' + i[0] + '"><span>' + i[1] + '</span><span>' + esc(navLabel(i)) + '</span>' + badge + '</button>';
        }).join('');
      }).join('')
      + '<div class="sd-foot">' + (S.scope !== 'caller' ? '<button type="button" class="sd-i" data-sd-addlisting><span>➕</span><span>Add a listing</span></button>' : '') + '<button type="button" class="sd-i" data-sd-public><span>🌐</span><span>Public site</span></button><button type="button" class="sd-i" data-sd-signout><span>🚪</span><span>Sign out</span></button></div>';
    qa('[data-sd-go]', side).forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-sd-go')); }; });
    var pub = q('[data-sd-public]', side); if (pub) pub.onclick = function () { closeDrawer(); if (typeof window.showPage === 'function') window.showPage('home'); else location.href = '/'; };
    var so = q('[data-sd-signout]', side); if (so) so.onclick = function () { closeDrawer(); if (typeof window.signOut === 'function') window.signOut(); };
    var al = q('[data-sd-addlisting]', side); if (al) al.onclick = function () { closeDrawer(); if (typeof window.showPage === 'function') window.showPage('list-property'); };
    var t = q('#sd-top-title'); if (t) t.textContent = navLabel(item(S.page) || [0, 0, 'Dashboard']);
  }
  function openDrawer() { document.body.classList.add('sd-drawer'); }
  function closeDrawer() { document.body.classList.remove('sd-drawer'); }
  function go(page) {
    var it = item(page);
    if (!it || !allowed(it)) page = 'home';
    closeDrawer();
    // King on the staff desk has no calling name: one person's own pages say so instead of an error.
    if (S.home && S.home.king_view && ['perf', 'pay', 'pipeline'].indexOf(page) >= 0) {
      S.page = page; document.body.setAttribute('data-sd-page', page); clearInterval(S.timer); S.timer = null; drawSide();
      var kh = q('#sd-pages'); if (kh) kh.innerHTML = pageWrap(it[2], '', kingNote() + '<div class="sd-card sd-muted">This page shows one caller\'s own numbers. Open King → Staff to see a person\'s numbers.</div>');
      return;
    }
    if (page === 'connect') { openConnect(); return; }
    S.page = page; try { sessionStorage.setItem('sd-page', page); } catch (x) { /* private mode */ }
    document.body.setAttribute('data-sd-page', page);
    clearInterval(S.timer); S.timer = null;
    drawSide();
    try { window.scrollTo({ top: 0 }); } catch (x) { window.scrollTo(0, 0); }
    var host = q('#sd-pages');
    if (page === 'home') { drawHome(); loadHome(); S.timer = setInterval(function () { if (!document.hidden && staffVisible() && S.page === 'home') loadHome(); }, 60000); }
    else if (page === 'blackboard') { loadBlackboard(host); loadJobs(); }
    else if (page === 'perf') loadPerf(host);
    else if (page === 'pay') loadPay(host);
    else if (page === 'payslips') loadPayslips(host);
    else if (page === 'profile') loadProfile(host);
    else if (page === 'settings') drawSettings(host);
    else if (page === 'pipeline') loadPipeline(host);
    else if (page === 'approve') loadApprove(host);
    else if (page === 'owes') loadOwes(host);
    else if (page === 'missed') loadMissed(host);
    else if (page === 'agents') loadAgentsOwners();
    else if (page === 'payments') loadRecordPayments(host);
    else if (page === 'stays') staysOffNote();
    else if (page === 'review') { if (typeof window.staffLoadAgentReviewQueue === 'function') window.staffLoadAgentReviewQueue().then(function () { loadBadges(); }); }
    else if (page === 'found') { setTimeout(function () { var el = q('#staff-source-queue-list'); var box = el && el.closest('.rounded-xl'); if (box && box.scrollIntoView) box.scrollIntoView({ block: 'start' }); }, 50); }
    else if (page === 'leads') loadLeads(host);
    else if (page === 'msgs' || page === 'rules' || page === 'videos') loadHub(page, host);
    else if (page === 'lessons') loadLessons(host);
    else if (page === 'calls' && window.makaugCalling && typeof window.makaugCalling.rescan === 'function') { try { window.makaugCalling.rescan(); } catch (x) { /* calling screen redraws itself */ } }
  }
  // Short stays switched off: the box used to say "Loading short stays…" for ever.
  function staysOffNote() {
    var box = q('#staff-short-term-queue'); if (!box) return;
    var off = !(window.__makaugShortTerm && window.__makaugShortTerm.enabled === true);
    if (off && /Loading short stays/.test(box.textContent || '')) box.innerHTML = '<p class="text-sm text-gray-500" data-st-off>Short stays are switched off, so there is nothing to review here.</p>';
  }
  function openConnect() {
    if (window.makaugCalling && typeof window.makaugCalling.openConnect === 'function') { window.makaugCalling.openConnect('bt'); return; }
    // The calling screen has not loaded yet: show the calls page; its own button opens the same guide.
    go('calls');
  }

  // ------------------------------------------------------------- home ----
  function loadOwed() {
    return api('/desk/owed').then(function (list) { S.owed = (list || []).length; if (S.page === 'home') drawHome(); }, function () { /* the calling screen asks again at Start */ });
  }
  function openOwed() {
    if (window.makaugCalling && typeof window.makaugCalling.openOwed === 'function') window.makaugCalling.openOwed(function () { loadOwed(); });
    else go('calls');
  }
  // Jobs from Phillip (Arthur, 2 Jan 2027): assets/staff-jobs.js draws them, here
  // on the dashboard, on the Notification Blackboard, and once a day before they start.
  function loadJobs() {
    var J = window.makaugJobs; if (!J) return Promise.resolve(null);
    var load = S.jobsReady ? J.load() : J.init({ api: api, phoneEye: phoneEye, bindPhoneEyes: bindPhoneEyes, go: go, onChange: jobsChanged });
    S.jobsReady = true;
    return load.then(function (d) { askJobs(); return d; });
  }
  function jobsChanged() {
    var J = window.makaugJobs; var d = J && J.state.data;
    if (d && d.counts && S.badges && S.badges.jobs !== d.counts.mine) { S.badges.jobs = d.counts.mine; drawSide(); }
    if (S.page === 'home') drawHome(true);
    else if (S.page === 'blackboard') renderBlackboard(q('#sd-pages'), true);
  }
  function askJobs() {
    var J = window.makaugJobs; if (!J || !S.mounted || !staffVisible()) return;
    if (S.page !== 'home' && S.page !== 'blackboard') return;
    if (S.home && S.home.king_view) return;
    if (window.makaugCalling && typeof window.makaugCalling.busy === 'function' && window.makaugCalling.busy()) return;
    J.maybeAsk((S.home && S.home.me && S.home.me.first_name) || '');
  }
  function jobsHtml(part) { var J = window.makaugJobs; return J ? J[part]() : ''; }
  // Somebody is typing an answer: the minute's refresh waits.
  function jobsTyping() { return Boolean(window.makaugJobs && window.makaugJobs.typing()); }
  function loadHome() {
    loadOwed();
    loadBlackboardSummary();
    loadJobs();
    return api('/desk/home').then(function (h) { S.home = h; S.homeErr = ''; S.scope = (h.me && h.me.scope) || S.scope; document.body.classList.toggle('sd-caller', S.scope === 'caller'); drawSide(); if (S.scope !== 'caller' && (!S.leadsBadgeAt || Date.now() - S.leadsBadgeAt > 60000)) { S.leadsBadgeAt = Date.now(); leadsBadge(); } if (!S.hubBadgeAt || Date.now() - S.hubBadgeAt > 60000) { S.hubBadgeAt = Date.now(); hubBadge(); } if (!S.badgesAt || Date.now() - S.badgesAt > 30000) loadBadges(); if (S.page === 'home') drawHome(); return h; },
      function (e) { S.homeErr = e.message; if (S.page === 'home') drawHome(); throw e; });
  }
  function greeting(min) { return min < 12 * 60 ? 'Good morning' : (min < 17 * 60 ? 'Good afternoon' : 'Good evening'); }
  function ring(done, target, color) {
    var pct = target ? Math.min(1, done / target) : 0; var r = 22, c = 2 * Math.PI * r;
    return '<svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="' + r + '" fill="none" stroke="#e2e8f0" stroke-width="7"/><circle cx="28" cy="28" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (c * pct).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 28 28)"/><text x="28" y="32" text-anchor="middle" font-size="12" font-weight="900" fill="#0f172a">' + Math.round(pct * 100) + '%</text></svg>';
  }
  function kpi(label, done, target, color, extra) {
    return '<div class="sd-card sd-kpi" data-sd-kpi="' + esc(label) + '">' + (target ? ring(done, target, color) : '') + '<div><div class="l">' + esc(label) + '</div><div class="v">' + esc(done) + (target ? ' <span class="t">/ ' + esc(target) + '</span>' : '') + '</div>' + (extra ? '<div class="t">' + extra + '</div>' : '') + '</div></div>';
  }
  function weekChart(a, b, elapsed) {
    var max = Math.max.apply(null, (a || []).concat(b || []).concat([1])); var days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    var W = 520, H = 160, base = 130, slot = W / 7;
    var bars = days.map(function (d, i) {
      var x = i * slot + slot / 2; var h1 = Math.round(((b || [])[i] || 0) / max * 110); var h2 = Math.round(((a || [])[i] || 0) / max * 110);
      return '<rect x="' + (x - 18) + '" y="' + (base - h1) + '" width="16" height="' + h1 + '" rx="3" fill="#cbd5e1"><title>Last week ' + d + ': ' + ((b || [])[i] || 0) + '</title></rect>'
        + (i < elapsed ? '<rect x="' + (x + 2) + '" y="' + (base - h2) + '" width="16" height="' + h2 + '" rx="3" fill="#15603f"><title>This week ' + d + ': ' + ((a || [])[i] || 0) + '</title></rect><text x="' + (x + 10) + '" y="' + (base - h2 - 4) + '" font-size="10" text-anchor="middle" fill="#0f172a" font-weight="800">' + ((a || [])[i] || '') + '</text>' : '')
        + '<text x="' + x + '" y="' + (base + 16) + '" font-size="11" text-anchor="middle" fill="#64748b">' + d + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto" role="img" aria-label="Calls this week against last week">' + bars + '</svg><div class="sd-muted" style="font-size:12px"><span style="display:inline-block;width:10px;height:10px;background:#15603f;border-radius:2px"></span> this week &nbsp; <span style="display:inline-block;width:10px;height:10px;background:#cbd5e1;border-radius:2px"></span> last week</div>';
  }
  function change(cur, prev, unit) {
    if (!prev && !cur) return '<span class="sd-muted">nothing yet</span>';
    if (!prev) return '<span class="sd-up">new this ' + unit + '</span>';
    var pct = Math.round(100 * (cur - prev) / prev);
    return '<span class="' + (pct >= 0 ? 'sd-up' : 'sd-down') + '">' + (pct >= 0 ? '▲ ' : '▼ ') + Math.abs(pct) + '% vs last ' + unit + '</span>';
  }
  function drawHome(now) {
    var host = q('#sd-pages'); if (!host || S.page !== 'home') return;
    if (now !== true && jobsTyping() && q('[data-sj-form]', host)) return;
    var h = S.home;
    if (!h) { host.innerHTML = '<div class="sd-page"><div class="sd-card" data-sd-home-wait>' + (S.homeErr ? esc(S.homeErr) : 'Loading your day…') + '</div></div>'; return; }
    if (h.king_view) {
      var bd = S.badges || {}; var tile = function (id, label, v) { return '<button type="button" class="sd-card sd-kpi" style="text-align:left;cursor:pointer" data-sd-go-tile="' + id + '"><div><div class="l">' + esc(label) + '</div><div class="v">' + esc(v == null ? '–' : v) + '</div></div></button>'; };
      host.innerHTML = '<div class="sd-page" data-sd-home data-sd-king-view><h1 class="sd-h1">Staff desk</h1>' + kingNote()
        + '<div class="sd-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">'
        + tile('review', 'Agent properties to review', bd.review_agent) + tile('found', 'Found online to review', bd.review_found) + tile('approve', 'Agents to approve', bd.approve)
        + tile('owes', 'Owes us money', bd.owes) + tile('missed', 'Missed calls', bd.missed) + '</div>'
        + teamCallPropsCard(h.call_properties_team) + '</div>';
      qa('[data-sd-go-tile]', host).forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-sd-go-tile')); }; });
      return;
    }
    var m = h.me || {}; var t = h.targets || {}; var d = h.today || {}; var p = h.pace || {};
    var wk = h.week || {}; var mo = h.month || {};
    var sum = function (a, k) { return (a || []).slice(0, k).reduce(function (x, y) { return x + y; }, 0); };
    var thisW = sum(wk.this_week, wk.elapsed_days), lastW = sum(wk.last_week, wk.elapsed_days);
    var banner = p.behind
      ? '<div class="sd-banner behind" data-sd-behind>⚠️ You are behind: ' + p.done + ' calls so far, ' + p.expected + ' expected by now (' + p.short_by + ' short). You can do it: start with the next call. <button type="button" class="sd-btn" data-sd-go-calls>Start calling</button></div>'
      : (p.expected ? '<div class="sd-banner ok" data-sd-ontrack>✅ On track: ' + p.done + ' calls, ' + p.expected + ' expected by now.</div>' : '');
    var missing = (h.profile_missing || []);
    var nudge = missing.length ? '<div class="sd-banner info" data-sd-profile-nudge>🪪 Finish your profile: add your ' + esc(missing.join(', ')) + '. <button type="button" class="sd-btn ghost" data-sd-go-profile>Open profile</button></div>' : '';
    var check = (h.checklist || []).map(function (c) {
      var icon = { done: '✓', now: '▶', missed: '!', todo: '' }[c.state] || '';
      return '<li data-sd-check="' + esc(c.key) + '" data-state="' + esc(c.state) + '"><span class="sd-dot ' + esc(c.state) + '">' + icon + '</span><span>' + esc(c.label) + (c.block ? ' <span class="w">' + esc(c.block) + '</span>' : '') + '</span><span class="p">' + esc(c.progress) + '</span></li>';
    }).join('');
    var plan = ((h.plan && h.plan.blocks) || []).map(function (b) {
      var pct = b.target ? Math.min(100, Math.round(100 * b.done / b.target)) : 0;
      return '<div class="sd-blk' + (b.now ? ' now' : '') + (b.past ? ' past' : '') + '" data-sd-block="' + esc(b.kind) + '"><b>' + esc(b.start) + '–' + esc(b.end) + '</b><div><div style="font-weight:800">' + esc(b.label) + (b.now ? ' · now' : '') + '</div>' + (b.target ? '<div class="sd-bar" style="margin-top:4px"><i style="width:' + pct + '%"></i></div>' : '') + '</div><span class="sd-muted">' + (b.target ? b.done + '/' + b.target : '') + '</span></div>';
    }).join('') || '<p class="sd-muted">No plan for today.</p>';
    var money = h.money ? '<div class="sd-card" data-sd-money><h3>Money</h3><div class="sd-row"><div><div class="sd-muted" style="font-size:12px">Commission earned</div><div class="sd-big">' + ugx(h.money.earned_ugx) + '</div></div><div><div class="sd-muted" style="font-size:12px">Due on payday ' + esc(niceDay(h.money.next_payday)) + '</div><div class="sd-big">' + ugx(h.money.due_next_payday_ugx) + '</div></div></div><button type="button" class="sd-btn ghost" style="margin-top:10px" data-sd-go-pay>Open My pay</button></div>' : '';
    host.innerHTML = '<div class="sd-page" data-sd-home>'
      + '<div class="sd-row"><div style="display:flex;gap:12px;align-items:center"><div class="sd-av" style="width:52px;height:52px;font-size:20px">' + avatar(m.photo, m.first_name) + '</div><div><h1 class="sd-h1" data-sd-greeting>' + greeting(n(h.now_min)) + ', ' + esc(m.first_name || 'there') + '</h1><p class="sd-sub">' + esc(niceDay(h.day)) + ' · targets today: ' + n(t.calls) + ' calls, ' + n(t.interested) + ' interested, ' + n(t.paid) + ' paid</p></div></div><button type="button" class="sd-btn" data-sd-go-calls>📞 Start calling</button></div>'
      + banner + nudge
      + (h.low_list && h.low_list.low ? '<div class="sd-banner behind" data-sd-low-list>📉 Only ' + n(h.low_list.fresh) + ' fresh numbers left in your list (under ' + n(h.low_list.threshold) + '). More are on the way.</div>' : '')
      + (S.hubUnread ? '<div class="sd-banner info" data-sd-hub-nudge>📣 ' + (S.hubUnread === 1 ? 'One new message' : S.hubUnread + ' new messages') + ' from King. <button type="button" class="sd-btn" data-sd-go-msgs>Read</button></div>' : '')
      + (S.owed ? '<div class="sd-card sd-owed" data-sd-owed style="border-color:#fecaca;background:#fef2f2;margin-top:12px"><div class="sd-row"><b>📵 ' + (S.owed === 1 ? 'One call needs' : S.owed + ' calls need') + ' an outcome before you call again.</b><button type="button" class="sd-btn" data-sd-owed-go>Answer now</button></div></div>' : '')
      + jobsHtml('homeCard')
      + blackboardHomeCard()
      + '<div class="sd-kpis">' + kpi('Calls today', n(d.calls), n(t.calls), '#15603f') + kpi('Interested · text sent', n(d.interested), n(t.interested), '#2563eb') + kpi('Paid', n(d.paid), n(t.paid), '#d97706') + kpi('Talk time', dur(d.talk_s), 0, '', 'on calls today') + '</div>'
      + '<div class="sd-grid2"><div class="sd-card" data-sd-week><div class="sd-row"><h3>This week vs last week</h3><span>' + thisW + ' calls · ' + change(thisW, lastW, 'week') + '</span></div>' + weekChart(wk.this_week, wk.last_week, wk.elapsed_days) + '</div>'
      + '<div class="sd-card" data-sd-month><h3>This month (' + esc(monthName(h.day)) + ')</h3><div class="sd-row"><div><div class="sd-muted" style="font-size:12px">Calls</div><div class="sd-big">' + fmt(mo.calls) + '</div><div style="font-size:12px">' + change(n(mo.calls), n(mo.calls_prev), 'month') + '</div></div><div><div class="sd-muted" style="font-size:12px">Paid</div><div class="sd-big">' + fmt(mo.paid) + '</div><div style="font-size:12px">' + change(n(mo.paid), n(mo.paid_prev), 'month') + '</div></div></div><p class="sd-muted" style="font-size:12px;margin-top:8px">Compared with the same days last month.</p></div></div>'
      + '<div class="sd-grid2"><div class="sd-card"><h3>Today’s checklist</h3><ul class="sd-check" data-sd-checklist>' + check + '</ul></div><div class="sd-card"><h3>Day planner</h3><div class="sd-plan" data-sd-plan>' + plan + '</div></div></div>'
      + callPropsCard(h.call_properties)
      + recallCard(h.recall)
      + money + '</div>';
    qa('[data-sd-go-calls]', host).forEach(function (b) { b.onclick = function () { go('calls'); }; });
    qa('[data-sd-go-profile]', host).forEach(function (b) { b.onclick = function () { go('profile'); }; });
    qa('[data-sd-go-msgs]', host).forEach(function (b) { b.onclick = function () { go('msgs'); }; });
    qa('[data-sd-go-pay]', host).forEach(function (b) { b.onclick = function () { go('pay'); }; });
    qa('[data-sd-go-bb]', host).forEach(function (b) { b.onclick = function () { go('blackboard'); }; });
    qa('[data-sd-copy-script]', host).forEach(function (b) { b.onclick = function () { copyTextWithFeedback(b, (BB_STATE.data && BB_STATE.data.monday_script && BB_STATE.data.monday_script.full_text) || ''); }; });
    var og = q('[data-sd-owed-go]', host); if (og) og.onclick = openOwed;
    if (window.makaugJobs) window.makaugJobs.bind(host);
  }


  // Properties from calls (Arthur, 17 Dec 2026): callers ask the agents they ring to send their
  // properties to our WhatsApp, and see here what came in from their calls, where each one is
  // (in review, live) and a link once it is live. Last 3 digits only.
  function propDay(at) { try { return new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }); } catch (x) { return ''; } }
  function propStatusChip(x) {
    var tone = x.status === 'approved' ? 'background:#dcfce7;color:#166534' : (x.status === 'pending' ? 'background:#fef3c7;color:#92400e' : 'background:#f1f5f9;color:#334155');
    return '<span class="sd-chip" style="' + tone + '">' + esc(x.status_label || x.status || '') + '</span>';
  }
  function propItem(x) {
    return '<li data-sd-callprop="' + esc(x.status || '') + '"><b>' + esc(x.title || 'Property') + '</b> ' + propStatusChip(x)
      + '<div class="sd-muted" style="font-size:12px">' + esc([x.place, x.price].filter(Boolean).join(' · ')) + '</div>'
      + '<div class="sd-muted" style="font-size:12px">' + esc(x.agent_name || 'Agent') + ' ' + esc(x.phone_tail || '') + ' · came in ' + esc(propDay(x.created_at)) + (x.ref ? ' · ' + esc(x.ref) : '')
      + (x.url ? ' · <a href="' + esc(x.url) + '" target="_blank" rel="noopener" style="color:#15603f;font-weight:700">Open listing</a>' : '') + '</div></li>';
  }
  function callPropsCard(cp) {
    if (!cp || !cp.counts) return '';
    var c = cp.counts;
    var tiles = '<div class="sd-kpis" data-sd-callprops-counts>' + kpi('Came in today', n(c.today), 0) + kpi('Last 7 days', n(c.week), 0) + kpi('In review', n(c.in_review), 0) + kpi('Live', n(c.live), 0, '', (c.not_approved ? n(c.not_approved) + ' not approved' : '')) + '</div>';
    var list = (cp.items || []).length
      ? '<ul class="sd-list">' + cp.items.slice(0, 20).map(propItem).join('') + '</ul>'
      : '<p class="sd-muted">None yet. When an agent you called sends their properties to our WhatsApp, they show here.</p>';
    return '<div class="sd-card" data-sd-callprops style="margin-top:12px"><h3>🏠 Properties from your calls (' + n(c.total) + ' in the last ' + n(cp.days || 30) + ' days)</h3>'
      + '<p class="sd-muted" style="margin:0 0 6px">From the agents you called and logged as a yes: what they sent to our WhatsApp since your call. Ask everyone who says yes to send their properties on WhatsApp to 0780 863 394.</p>'
      + tiles + list + '</div>';
  }
  function teamCallPropsCard(tp) {
    if (!tp || !tp.counts) return '';
    var c = tp.counts;
    var rows = (tp.by_caller || []).map(function (r) {
      var k = r.counts || {};
      return '<tr data-sd-callprops-caller="' + esc(r.person_key) + '"><td><b>' + esc(r.person_key) + '</b></td><td>' + n(k.today) + '</td><td>' + n(k.week) + '</td><td>' + n(k.in_review) + '</td><td>' + n(k.live) + '</td><td>' + n(k.agents) + '</td></tr>';
    }).join('');
    var table = rows
      ? '<div style="overflow-x:auto"><table class="sd-table" style="width:100%;border-collapse:collapse;font-size:13px;text-align:left"><thead><tr><th>Caller</th><th>Today</th><th>7 days</th><th>In review</th><th>Live</th><th>Agents</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<p class="sd-muted">No properties from calls yet.</p>';
    return '<div class="sd-card" data-sd-callprops-team style="margin-top:12px"><h3>🏠 Properties from calls (' + n(c.total) + ' in the last ' + n(tp.days || 30) + ' days)</h3>'
      + '<p class="sd-muted" style="margin:0 0 6px">Sent to our WhatsApp by agents the team called and logged as a yes. Today ' + n(c.today) + ' · last 7 days ' + n(c.week) + ' · in review ' + n(c.in_review) + ' · live ' + n(c.live) + '.</p>'
      + table + ((tp.items || []).length ? '<h3 style="margin-top:12px">Latest</h3><ul class="sd-list">' + tp.items.slice(0, 10).map(propItem).join('') + '</ul>' : '') + '</div>';
  }

  // Re-call loop (Arthur, 1 Dec 2026; properties since 17 Dec 2026): who said yes and sent their
  // properties (or, for a payment promise, wrote to us), and who has not yet. Not yet: they come
  // back on your calling screen 24 hours after the call. Last 3 digits only.
  function recallCard(r) {
    if (!r || !r.counts || !(n(r.counts.sent) + n(r.counts.waiting))) return '';
    var dayOf = function (at) { try { return new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Kampala' }); } catch (x) { return ''; } };
    var li = function (x, done) {
      var back = x.sent_property
        ? ' <span class="sd-muted">· sent ' + (x.properties === 1 ? 'a property' : n(x.properties) + ' properties') + ' ' + esc(dayOf(x.property_at)) + '</span>'
        : ' <span class="sd-muted">· wrote on WhatsApp ' + esc(dayOf(x.hi_at)) + '</span>';
      return '<li data-sd-recall-item="' + (done ? 'sent' : 'waiting') + '"><b>' + esc(x.full_name || 'No name') + '</b> <span class="sd-muted">' + esc(x.phone_tail || '') + ' · ' + esc(String(x.outcome || '').replace(/_/g, ' ')) + ' ' + esc(dayOf(x.called_at)) + '</span>'
        + (done ? back : (x.due ? ' <span style="color:#b45309;font-weight:700">· in 👋 Ask to send properties now</span>' : ' <span class="sd-muted">· in Ask to send properties from ' + esc(when(x.due_at)) + '</span>')) + '</li>';
    };
    return '<div class="sd-grid2" data-sd-recall>'
      + '<div class="sd-card"><h3>🙌 Said yes and came back to us (' + n(r.counts.sent) + ')</h3>' + ((r.sent || []).length ? '<ul class="sd-list">' + r.sent.map(function (x) { return li(x, true); }).join('') + '</ul>' : '<p class="sd-muted">No one yet. Keep going!</p>') + '</div>'
      + '<div class="sd-card"><h3>⏳ Said yes, no properties yet (' + n(r.counts.waiting) + ')</h3><p class="sd-muted" style="margin:0 0 6px">They come back 24 hours after your call in the 👋 Ask to send properties tab of your calling screen, oldest yes first. Kindly ask them to send their properties on WhatsApp to 0780 863 394.' + (r.counts.due || r.counts.done_today ? ' Today: ' + n(r.counts.due) + ' to ask' + (r.counts.done_today ? ', ' + n(r.counts.done_today) + ' done' : '') + ' (aim ' + n(r.counts.cap) + ' a day).' : '') + '</p>' + ((r.waiting || []).length ? '<ul class="sd-list">' + r.waiting.map(function (x) { return li(x, false); }).join('') + '</ul>' : '<p class="sd-muted">Everyone who said yes has sent their properties. Lovely!</p>') + '</div>'
      + '</div>';
  }

  // ---------------------------------------------------- pipeline (3b) ----
  function when(at) { if (!at) return ''; try { return new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }); } catch (x) { return String(at).slice(0, 16); } }
  // Payments › Record payments lives in its own file, loaded the first time it opens.
  function loadRecordPayments(host) {
    var run = function () { if (S.page === 'payments') window.makaugRecordPayments.mount(host, { person: (me() || {}).person_key || '' }); };
    if (window.makaugRecordPayments) return run();
    host.innerHTML = pageWrap('🧾 Record payments', '', '<div class="sd-card sd-muted">Loading…</div>');
    var sc = document.createElement('script'); sc.src = '/assets/record-payments.js?v=20261206-rp3'; sc.async = true;
    sc.onload = run; sc.onerror = function () { failed(host, '🧾 Record payments', new Error('Could not load this page. Check your internet and try again.')); };
    document.head.appendChild(sc);
  }
  function kingNote() {
    if (S.home && S.home.no_calling_name) return '<div class="sd-king" data-sd-king-note data-sd-no-calling-name>You have no calling name, so the personal pages (your calls, pay and pipeline) are empty. The counts here are for the whole team. If you take calls, ask King to add you on Staff, pay &amp; targets.</div>';
    return '<div class="sd-king" data-sd-king-note>👑 Viewing as King. This is the staff desk as your team sees it; counts here are for the whole team.</div>';
  }
  function pageWrap(title, sub, body) { return '<div class="sd-page"><h1 class="sd-h1">' + esc(title) + '</h1>' + (sub ? '<p class="sd-muted" style="margin:4px 0 12px">' + sub + '</p>' : '') + body + '</div>'; }
  function failed(host, title, e) { host.innerHTML = pageWrap(title, '', '<div class="sd-card">' + esc(e.message) + '</div>'); }
  function duePipelineNote() {
    var host = q('#sd-pages'); if (!host) return; var box = q('[data-sd-due]', host); var due = n((S.badges || {}).follow_ups_due);
    var html = due ? '<div class="sd-banner info" data-sd-due>⏰ ' + due + ' follow-up' + (due === 1 ? '' : 's') + ' due now. They come first in your calls. <button type="button" class="sd-btn" data-sd-due-go>Start calling</button></div>' : '';
    if (box) { if (!due) box.remove(); else box.outerHTML = html; } else if (due) { var pg = q('.sd-page', host); if (pg) { var h1 = q('.sd-h1', pg); if (h1) h1.insertAdjacentHTML('afterend', html); } }
    var b = q('[data-sd-due-go]', host); if (b) b.onclick = function () { go('calls'); };
  }
  function loadPipeline(host) {
    host.innerHTML = pageWrap('My pipeline', '', '<div class="sd-card">Loading…</div>');
    api('/desk/pipeline').then(function (p) {
      if (S.page !== 'pipeline') return;
      var cols = (p.stages || []).map(function (st) {
        var items = st.items.map(function (x) {
          return '<div class="sd-pitem" data-sd-pitem><b>' + esc(x.name || 'No name') + '</b> <span class="sd-muted" data-sd-phone-text>' + esc(x.phone) + '</span>' + phoneEye('attempt', x.attempt_id)
            + '<div class="sd-muted" style="font-size:12px">' + esc(OUTCOME[x.last_outcome] || String(x.last_outcome || '').replace(/_/g, ' ')) + ' · ' + esc(when(x.last_at)) + '</div>'
            + (x.next_step ? '<div style="font-size:12px"><b>Next:</b> ' + esc(x.next_step) + (x.callback_at ? ' · ' + esc(when(x.callback_at)) : '') + '</div>' : '')
            + '<button type="button" class="sd-btn ghost sm" data-sd-hist="' + esc(x.attempt_id) + '">History</button>'
            + (['contacted', 'interested', 'said_hi'].indexOf(st.key) >= 0 && !x.signed_up ? ' <button type="button" class="sd-btn ghost sm" data-sd-callagain="' + esc(x.attempt_id) + '" title="Puts this number at the top of your calls">📞 Call again</button>' : '') + '</div>';
        }).join('') || '<p class="sd-muted" style="font-size:13px">Nobody here yet.</p>';
        return '<div class="sd-card sd-stage" data-sd-stage="' + esc(st.key) + '"><h3>' + esc(st.label) + ' <span class="sd-count">' + st.items.length + '</span></h3>' + items + '</div>';
      }).join('');
      host.innerHTML = pageWrap('My pipeline', 'Every number you called stays here until they pay or say a clear no. Interested only counts once you sent the follow-up text (Texts tab); until then they wait in Contacted.', '<div class="sd-stages">' + cols + '</div>');
      bindPhoneEyes(host);
      qa('[data-sd-hist]', host).forEach(function (b) { b.onclick = function () { if (window.makaugCalling && window.makaugCalling.openHistory) window.makaugCalling.openHistory(b.getAttribute('data-sd-hist')); }; });
      qa('[data-sd-callagain]', host).forEach(function (b) {
        b.onclick = function () {
          b.disabled = true; var was = b.textContent; b.textContent = 'Adding…';
          api('/desk/pipeline/call-again', { method: 'POST', body: { attempt_id: b.getAttribute('data-sd-callagain') } }).then(function (r) {
            b.textContent = r && r.queued === false ? '✓ Already on your calls' : '✓ On your calls';
          }, function (e) { b.disabled = false; b.textContent = was; b.title = (e && e.message) || ''; var n = document.createElement('div'); n.className = 'sd-muted'; n.style.fontSize = '12px'; n.textContent = (e && e.message) || 'Could not add this number.'; b.parentNode.appendChild(n); });
        };
      });
      duePipelineNote();
    }, function (e) { failed(host, 'My pipeline', e); });
  }
  function loadApprove(host) {
    host.innerHTML = pageWrap('Agents to approve', '', '<div class="sd-card">Loading…</div>');
    // Also the profiles opened on a call that wait for their Hi (Arthur, 25 Nov 2026: King
    // listed them as Pending while this page said nobody was waiting).
    // A failed Hi list must say so: an empty answer here read as "Nobody is waiting" for a caller whose
    // login was refused (Ronald, 28 Nov 2026: 109 were waiting).
    var hiFailed = '';
    Promise.all([api('/desk/approve'), api('/desk/approve/awaiting-hi').catch(function (e) { hiFailed = (e && e.message) || 'Could not load this list.'; return []; })]).then(function (both) {
      if (S.page !== 'approve') return;
      var list = both[0], hi = both[1] || [];
      var caller = S.scope === 'caller';
      var listingBlock = function (a) {
        var list = a.listings || [];
        if (!list.length) return '<div class="sd-muted sd-listings">No listings yet</div>';
        return '<div class="sd-listings">' + list.map(function (l) {
          var thumb = l.thumbnail ? '<img alt="" src="' + esc(l.thumbnail) + '">' : '<span class="sd-listing-ph" style="width:48px;height:48px;border-radius:8px;background:#e2e8f0;display:inline-block;flex:0 0 48px"></span>';
          var href = l.url || '#';
          return '<div class="sd-listing">' + thumb + '<div><a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(l.title || 'Listing') + '</a>'
            + (l.area ? '<div class="sd-muted">' + esc(l.area) + '</div>' : '')
            + '<span class="sd-chip">' + esc(String(l.status || '').replace(/_/g, ' ') || 'unknown') + '</span></div></div>';
        }).join('') + '</div>';
      };
      var row = function (a) {
        return '<tr data-sd-approve-row><td><b>' + esc(a.name || 'No name') + '</b>' + (a.agency && a.agency !== a.name ? '<div class="sd-muted" style="font-size:12px">' + esc(a.agency) + '</div>' : '') + listingBlock(a) + '</td><td><span data-sd-phone-text>' + esc(a.phone) + '</span>' + phoneEye('agent', a.id) + '</td><td>' + esc(niceDay(String(a.signed_up_at || '').slice(0, 10))) + '<div class="sd-muted" style="font-size:12px">' + n(a.waiting_days) + ' day' + (n(a.waiting_days) === 1 ? '' : 's') + ' waiting</div></td><td>' + (a.mine ? 'You' : esc(a.called_by || '–')) + '</td></tr>';
      };
      var rows = (list || []).map(row).join('');
      var hiRows = hi.map(row).join('');
      host.innerHTML = pageWrap('Agents to approve', caller ? 'Agents you called who signed up and are waiting for approval. King or a moderator approves them.' : 'Everyone who signed up and is waiting. Approve them in Desk tools → Agents.',
        '<div class="sd-card"><div class="sd-scroll"><table class="sd-table" data-sd-approve><tr><th>Agent</th><th>Phone</th><th>Signed up</th><th>Called by</th></tr>' + (rows || '<tr><td colspan="4" class="sd-muted">Nobody is waiting.</td></tr>') + '</table></div>'
        + (caller ? '' : '<button type="button" class="sd-btn" style="margin-top:10px" data-sd-go-tools>Open Desk tools</button>') + '</div>'
        + '<div class="sd-card" style="margin-top:12px" data-sd-awaiting-hi><h3 style="margin:0 0 4px">👋 Waiting for their Hi (' + hi.length + ')</h3>'
        + '<div class="sd-muted" style="font-size:13px;margin-bottom:8px">Opened when ' + (caller ? 'you' : 'the team') + ' logged Interested or Signed up on a call. They are approved by themselves the moment they send Hi from this number on WhatsApp or by text, so nobody needs to approve them. If they have not said Hi, call them back and ask them to.</div>'
        + '<div class="sd-scroll"><table class="sd-table"><tr><th>Agent</th><th>Phone</th><th>Opened</th><th>Called by</th></tr>' + (hiRows || '<tr><td colspan="4" class="sd-muted" data-sd-hi-empty>' + (hiFailed ? 'Could not load this list (' + esc(hiFailed) + '). Open this page again in a minute.' : 'Nobody is waiting for their Hi.') + '</td></tr>') + '</table></div></div>');
      bindPhoneEyes(host);
      var t = q('[data-sd-go-tools]', host); if (t) t.onclick = function () { go('tools'); };
    }, function (e) { failed(host, 'Agents to approve', e); });
  }
  function loadOwes(host) {
    host.innerHTML = pageWrap('Owes us money', '', '<div class="sd-card">Loading…</div>');
    api('/desk/owes').then(function (o) {
      if (S.page !== 'owes') return;
      var items = o.items || [];
      var langs = o.languages || [];
      var total = o.total_ugx != null ? o.total_ugx : items.reduce(function (a, x) { return a + n(x.owed_ugx); }, 0);
      var lang = 'en';
      try { lang = window.currentLang || localStorage.getItem('makaug_lang') || 'en'; } catch (x) { lang = 'en'; }
      if (langs.every(function (l) { return l.code !== lang; })) lang = 'en';
      function bindRow(root) {
        qa('[data-sd-owes-lang]', root).forEach(function (sel) {
          sel.onchange = function () {
            var row = sel.closest('[data-sd-owes-row]');
            var ta = row && q('[data-sd-owes-text]', row);
            var map = {};
            try { map = JSON.parse(row.getAttribute('data-sd-texts') || '{}'); } catch (e) { map = {}; }
            if (ta) ta.value = map[sel.value] || map.en || '';
          };
        });
        qa('[data-sd-copy-text]', root).forEach(function (b) {
          b.onclick = function () {
            var row = b.closest('[data-sd-owes-row]');
            var ta = row && q('[data-sd-owes-text]', row);
            var text = ta ? ta.value : '';
            var done = function () { var was = b.textContent; b.textContent = 'Copied'; setTimeout(function () { b.textContent = was; }, 1500); };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { window.prompt('Copy text', text); });
            else window.prompt('Copy text', text);
          };
        });
        qa('[data-sd-chase]', root).forEach(function (b) { b.onclick = function () {
          b.disabled = true; b.textContent = 'Chasing…';
          api('/desk/owes/' + encodeURIComponent(b.getAttribute('data-sd-chase')) + '/chase', { method: 'POST', body: {} }).then(function (r) {
            b.textContent = r.queued ? 'In your calls ✓' : 'Already in your calls ✓';
          }, function (e) { b.disabled = false; b.textContent = 'Chase'; window.alert(e.message); });
        }; });
        qa('[data-sd-copy]', root).forEach(function (b) { b.onclick = function () {
          var url = b.getAttribute('data-sd-copy') || '';
          var done = function () { var was = b.textContent; b.textContent = 'Copied'; setTimeout(function () { b.textContent = was; }, 1500); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { window.prompt('Copy pay link', url); });
          else window.prompt('Copy pay link', url);
        }; });
      }
      var morning = ((o.morning && o.morning.groups) || []).map(function (g) {
        return '<div class="sd-card" style="margin-bottom:10px" data-sd-morning="' + esc(g.state) + '"><h3 style="margin:0 0 8px">' + esc(g.label) + ' (' + g.items.length + ')</h3>'
          + g.items.map(function (it) {
            return '<div class="sd-pitem"><b>' + esc(it.name || it.title || '') + '</b> ' + (it.owed_ugx ? ugx(it.owed_ugx) : '') + '<div class="sd-muted" style="font-size:12px">' + esc((it.origin && it.origin.label) || it.state_label || '') + (it.call_first ? ' · Call first, ask them to message Hi' : '') + '</div></div>';
          }).join('') + '</div>';
      }).join('');
      var rows = items.map(function (x) {
        var sent = x.never_sent ? 'Never sent' : (x.sent_at ? ('Sent ' + when(x.sent_at) + (n(x.days_waiting) ? ' · ' + n(x.days_waiting) + ' day' + (n(x.days_waiting) === 1 ? '' : 's') : '') + (x.opened ? ' · opened' : '')) : (x.never_paid ? 'Never paid' : 'Paid until ' + niceDay(x.paid_until)));
        var last = x.last_chase ? 'Chased ' + when(x.last_chase.at) + ' by ' + (x.last_chase.mine ? 'you' : esc(x.last_chase.by)) : 'Not chased yet';
        var status = x.agent_status && x.agent_status !== 'approved' ? ' <span class="sd-chip">' + esc(String(x.agent_status).replace(/_/g, ' ')) + '</span>' : '';
        var origin = (x.origin && x.origin.label) ? '<div class="sd-muted" style="font-size:12px">' + esc(x.origin.label) + (x.origin.created_by_name ? ' · ' + x.origin.created_by_name : '') + '</div>' : '';
        var link = x.pay_url ? '<div class="sd-link"><span class="sd-muted">Pay link</span> ' + esc(x.pay_url) + '</div>' : '';
        var callBtn = x.dial ? '<a class="sd-btn sm" href="tel:' + esc(x.dial) + '">Call</a>' : '';
        var copyBtn = x.pay_url ? '<button type="button" class="sd-btn ghost sm" data-sd-copy="' + esc(x.pay_url) + '">Copy link</button>' : '';
        var chaseId = x.chase_id || x.id || '';
        var chaseBtn = chaseId ? '<button type="button" class="sd-btn sm" data-sd-chase="' + esc(chaseId) + '">Chase</button>' : '';
        var chatBtn = (!x.call_first && x.chat_url) ? '<a class="sd-btn sm" data-sd-owes-chat href="' + esc(x.chat_url) + '" target="_blank" rel="noopener">Click to chat</a>' : '';
        var flag = x.call_first ? '<div class="sd-banner info" data-sd-call-first style="margin-top:8px">Call first, ask them to message Hi</div>' : '';
        var texts = x.copy_texts || {};
        var text = texts[lang] || texts.en || '';
        var langOpts = langs.map(function (l) { return '<option value="' + esc(l.code) + '"' + (l.code === lang ? ' selected' : '') + '>' + esc(l.name) + '</option>'; }).join('');
        var copyBlock = '<div class="sd-card" style="margin-top:8px;padding:10px" data-no-translate><div class="sd-muted" style="font-size:12px;margin-bottom:4px">Copy text in <select data-sd-owes-lang>' + langOpts + '</select> — send it from your own phone. Nothing is sent on WhatsApp.</div>'
          + '<textarea readonly data-sd-owes-text style="width:100%;min-height:70px;border:1px solid #e2e8f0;border-radius:8px;padding:8px;font:13px/1.4 Inter,system-ui,sans-serif">' + esc(text) + '</textarea>'
          + '<div class="sd-actions" style="margin-top:6px"><button type="button" class="sd-btn sm" data-sd-copy-text>Copy text</button>' + chatBtn + '</div>' + flag + '</div>';
        return '<tr data-sd-owes-row="' + esc(chaseId) + '" data-sd-texts="' + esc(JSON.stringify(texts)) + '"><td><b>' + esc(x.name || 'No name') + '</b> <span class="sd-muted" data-sd-phone-text>' + esc(x.phone) + '</span>' + phoneEye('owe', x.chase_id || x.id) + (x.title && x.title !== x.name ? '<div style="font-size:13px">' + esc(x.title) + '</div>' : '') + status + (x.remove_flag ? ' <span class="sd-chip warn" data-sd-remove-flag title="Unpaid 30+ days. King decides.">Remove? · ' + n(x.unpaid_days) + ' days unpaid</span>' : '') + '<div class="sd-muted" style="font-size:12px">' + esc(sent) + (x.payments_ugx ? ' · received ' + ugx(x.payments_ugx) : '') + '</div>' + origin + link + copyBlock + '</td><td><b>' + ugx(x.owed_ugx) + '</b></td><td style="font-size:12px">' + last + '</td>'
          + '<td><div class="sd-actions">' + callBtn + copyBtn + chaseBtn + '</div></td></tr>';
      }).join('');
      host.innerHTML = pageWrap('Owes us money', items.length + ' ' + (items.length === 1 ? 'person' : 'people') + ' · ' + ugx(total) + ' outstanding. <b>Copy text</b> is ready to send from your own phone. <b>Click to chat</b> opens WhatsApp on your phone — the system never sends. If they have not messaged us in 7 days, <b>Call first, ask them to message Hi</b>. <b>Copy link</b> copies the pay URL. <b>Call</b> opens the number on the company phone. <b>Chase</b> also puts them at the top of your “Get payments in” calls.',
        morning + '<div class="sd-card"><div class="sd-scroll"><table class="sd-table" data-sd-owes><tr><th>Who</th><th>Owes</th><th>Last chase</th><th></th></tr>' + (rows || '<tr><td colspan="4" class="sd-muted">Nobody owes money right now.</td></tr>') + '</table></div></div>');
      bindRow(host);
      bindPhoneEyes(host);
    }, function (e) { failed(host, 'Owes us money', e); });
  }

  function loadMissed(host) {
    host.innerHTML = pageWrap('Missed calls', '', '<div class="sd-card">Loading…</div>');
    api('/desk/missed').then(function (list) {
      if (S.page !== 'missed') return;
      var rows = (list || []).map(function (m) {
        return '<tr data-sd-missed-row' + (m.source === 'whatsapp' ? ' data-sd-missed-wa' : '') + '><td>' + (m.source === 'whatsapp' || m.via === 'whatsapp' ? '<span class="sl-red" style="background:#16a34a">WhatsApp</span> ' : '') + '<b>' + esc(m.name || 'Unknown') + '</b> <span class="sd-muted" data-sd-phone-text>' + esc(m.phone) + '</span>' + phoneEye(m.source === 'whatsapp' ? 'wa_missed' : 'missed', m.source === 'whatsapp' ? m.wa_event_id : m.id) + (m.note ? '<div class="sd-muted" style="font-size:12px">' + esc(m.note) + '</div>' : '') + '</td><td>' + esc(when(m.at)) + '</td><td>'
          + (m.called_back_at ? '<span style="color:#15803d;font-weight:800">Called back ' + esc(when(m.called_back_at)) + '</span>' : '<span style="color:#b91c1c;font-weight:800">Ring back</span> <span class="sd-muted" style="font-size:12px">(in your calls)</span>') + '</td>'
          + '<td>' + (m.source === 'whatsapp' ? (m.called_back_at ? '' : '<button type="button" class="sd-btn sm" data-sd-wa-callback="' + esc(m.wa_event_id) + '">📞 Call back</button>') : '<button type="button" class="sd-btn ghost sm" data-sd-dismiss="' + esc(m.id) + '">Done</button>') + '</td></tr>';
      }).join('');
      host.innerHTML = pageWrap('Missed calls', 'Calls you missed on the company phone, plus missed WhatsApp calls to our line (green tag) when they reach us. Log one, or tap Call back, and the number goes to the top of your calls.',
        '<div class="sd-card" style="margin-bottom:12px"><h3>Log a missed call</h3><form class="sd-form" data-sd-missed-form><label>Number<input name="phone" placeholder="0772 123 456" required></label><label>Name (if known)<input name="name"></label><label>When<input name="at" type="datetime-local"></label><label>Note<input name="note"></label><div data-sd-missed-err></div><button class="sd-btn" type="submit">Save</button></form></div>'
        + '<div class="sd-card"><div class="sd-scroll"><table class="sd-table" data-sd-missed><tr><th>Who</th><th>When</th><th>Status</th><th></th></tr>' + (rows || '<tr><td colspan="4" class="sd-muted">No missed calls in the last 14 days.</td></tr>') + '</table></div></div>');
      bindPhoneEyes(host);
      var f = q('[data-sd-missed-form]', host);
      f.onsubmit = function (ev) {
        ev.preventDefault();
        var v = function (k) { var el = q('[name="' + k + '"]', f); return el ? el.value : ''; };
        var at = v('at') ? new Date(v('at')).toISOString() : null;
        api('/desk/missed', { method: 'POST', body: { phone: v('phone'), name: v('name'), at: at, note: v('note') } }).then(function () { loadMissed(host); },
          function (e) { q('[data-sd-missed-err]', host).innerHTML = '<p style="color:#b91c1c;font-weight:700">' + esc(e.message) + '</p>'; });
      };
      qa('[data-sd-dismiss]', host).forEach(function (b) { b.onclick = function () { api('/desk/missed/' + b.getAttribute('data-sd-dismiss') + '/dismiss', { method: 'POST', body: {} }).then(function () { loadMissed(host); loadBadges(); }, function (e) { window.alert(e.message); }); }; });
      qa('[data-sd-wa-callback]', host).forEach(function (b) { b.onclick = function () { b.disabled = true; api('/desk/missed/wa/' + b.getAttribute('data-sd-wa-callback') + '/call-back', { method: 'POST', body: {} }).then(function () { loadMissed(host); loadBadges(); }, function (e) { b.disabled = false; window.alert(e.message); }); }; });
    }, function (e) { failed(host, 'Missed calls', e); });
  }

  // ------------------------------------------- leads & WhatsApp (ops 3) ----
  // One lead queue worked from the top, and WhatsApp read only. Staff never
  // send WhatsApp: the buttons open a text (sms:) or a call (tel:) on the
  // company phone. Phones show as •••last 3. Consent is King-only.
  var SL_FILTERS = [['action', 'Needs action'], ['list', 'Want to list'], ['looking', 'Looking'], ['asked', 'Asked about a listing'], ['mine', 'Mine'], ['done', 'Done']];
  var SL_STAGES = ['new', 'contacted', 'matched', 'viewing'];
  var SL_COLORS = ['#0ea5e9', '#f97316', '#8b5cf6', '#16a34a', '#64748b', '#db2777'];
  function ago(at) {
    var ms = Date.now() - new Date(at).getTime(); if (!(ms >= 0)) return '';
    var h = Math.floor(ms / 3600000); if (h < 1) return Math.max(1, Math.floor(ms / 60000)) + ' min ago';
    if (h < 24) return h + ' h ago'; var d = Math.floor(h / 24); return d === 1 ? 'yesterday' : d + ' days ago';
  }
  function hhmm(at) { try { return new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }); } catch (x) { return ''; } }
  function smsHref(dial, body) { return 'sms:' + dial + (body ? '?body=' + encodeURIComponent(body) : ''); }
  function slLink(dial, label, body, cls) {
    if (!dial) return '<button type="button" class="sd-btn ' + (cls || '') + '" disabled title="No phone number">' + esc(label) + '</button>';
    return '<a class="sd-btn ' + (cls || '') + '" data-sl-link href="' + esc(body === null ? 'tel:' + dial : smsHref(dial, body)) + '">' + esc(label) + '</a>';
  }
  function slLead(it, outcomes) {
    var nx = it.next || {};
    var stageIdx = SL_STAGES.indexOf(it.stage);
    var bar = SL_STAGES.map(function (st, i) { return '<i class="' + (it.stage === 'done' || i <= stageIdx ? 'on' : '') + '"></i>'; }).join('');
    var color = SL_COLORS[(it.who || '?').charCodeAt(0) % SL_COLORS.length];
    var main = it.taken ? '<div class="sd-muted" style="font-size:12px">' + esc(it.taken_by || 'Someone else') + ' is on this one</div>'
      : (nx.action === 'text' ? slLink(nx.dial, nx.button, nx.sms || '') : slLink(nx.dial, nx.button, null));
    var opts = '<option value="">Outcome…</option>' + Object.keys(outcomes || {}).map(function (k) { return '<option value="' + esc(k) + '">' + esc(outcomes[k]) + '</option>'; }).join('');
    return '<div class="sl-lead" data-sl-lead="' + esc(it.key) + '" data-sl-type="' + esc(it.type) + '">'
      + '<div class="sl-av" style="background:' + color + '">' + esc(it.initials || '?') + '</div>'
      + '<div><div><span class="sl-who">' + esc(it.who) + '</span> <span class="sl-ph" data-sl-phone>' + esc(it.phone) + '</span><span class="sl-st">' + esc(it.stage === 'done' ? 'Done' : it.stage.charAt(0).toUpperCase() + it.stage.slice(1)) + '</span></div>'
      + '<div class="sl-want">' + esc(it.want) + '</div><div class="sl-src">' + esc(it.source) + ' · ' + esc(ago(it.at)) + '</div>'
      + '<div class="sl-bar">' + bar + '</div><div class="sl-next"><b>Next:</b> ' + esc(nx.label || '') + '</div></div>'
      + '<div class="sl-act">' + main + (it.stage === 'done' || it.taken ? '' : '<select data-sl-outcome="' + esc(it.key) + '" aria-label="Outcome">' + opts + '</select><div data-sl-when></div>') + '</div></div>';
  }
  function slChat(c) {
    var sug = c.suggest || {};
    return '<div class="sl-chat" data-sl-chat="' + esc(c.id) + '"><div class="sl-head"><span class="sl-who" style="font-size:15px;color:#0f172a">' + esc(c.who) + ' <span class="sl-ph" data-sl-phone>' + esc(c.phone) + '</span></span><span>' + esc(hhmm(c.at)) + (c.needs_reply ? ' · <b style="color:#dc2626">needs a reply</b>' : '') + '</span></div>'
      + '<div class="sl-msg">' + esc(c.text) + '</div><div class="sl-sug"><b>Suggested:</b> ' + esc(sug.tip || '') + '</div>'
      + '<div class="sl-btns">' + slLink(c.dial, '✉️ Text them', sug.sms || '', 'ghost sm') + slLink(c.dial, '📞 Call', null, 'ghost sm')
      + (c.lead_id ? '<span class="sl-ok" data-sl-is-lead>Lead ✓</span>' : '<button type="button" class="sd-btn ghost sm" data-sl-add="' + esc(c.id) + '">Add as lead</button>') + '</div></div>';
  }
  function loadLeads(host, filter) {
    S.leadsFilter = filter || S.leadsFilter || 'action';
    if (!q('[data-sl-root]', host)) host.innerHTML = pageWrap('Leads & WhatsApp', '', '<div class="sd-card">Loading…</div>');
    return api('/desk/leads?filter=' + encodeURIComponent(S.leadsFilter)).then(function (d) {
      if (S.page !== 'leads') return;
      var c = d.counts || {}; var by = c.by_filter || {};
      S.leadsAction = n(c.need_action); drawSide();
      var chips = SL_FILTERS.map(function (f) {
        var cnt = n(by[f[0]]);
        return '<button type="button" class="sl-chip' + (f[0] === d.filter ? ' on' : '') + '" data-sl-filter="' + f[0] + '">' + esc(f[1]) + (f[0] === 'action' && cnt ? '<span class="sl-red">' + cnt + '</span>' : (cnt && f[0] !== 'mine' && f[0] !== 'done' ? ' ' + cnt : '')) + '</button>';
      }).join('');
      var kp = function (v, l, red, key) { return '<div class="sd-card sl-kpi" data-sl-kpi="' + key + '"><div class="v' + (red && v ? ' red' : '') + '">' + fmt(v) + '</div><div class="l">' + esc(l) + '</div></div>'; };
      var items = d.items || []; var chats = d.chats || [];
      var empty = { action: 'Nothing needs action right now. 🎉', list: 'Nobody new wants to list.', looking: 'Nobody is looking right now.', asked: 'No listing questions waiting.', mine: 'You have not worked a lead yet. Pick one from Needs action.', done: 'Nothing done in the last 30 days.' }[d.filter];
      host.innerHTML = '<div class="sd-page" data-sl-root><h1 class="sd-h1">Leads & WhatsApp' + (S.leadsAction ? '<span class="sl-red" data-sl-badge>' + S.leadsAction + '</span>' : '') + '</h1>'
        + '<p class="sd-muted" style="margin:4px 0 0">People who want to list, rent or buy. Work the top one first. We read WhatsApp here but never send on it: call or text.</p>'
        + '<div class="sl-kpis">' + kp(c.need_action, 'need action today', 1, 'action') + kp(c.want_to_list_30d, 'want to list (30 days)', 0, 'list') + kp(c.looking, 'looking for a place', 0, 'looking') + kp(c.chats_week, 'WhatsApp chats this week', 0, 'chats') + '</div>'
        + '<div class="sl-chips">' + chips + '</div><div data-sl-flash></div>'
        + '<div class="sl-cols"><div class="sd-card" data-sl-queue><div class="sl-head"><h3>Lead queue</h3><span>New → Contacted → Matched → Viewing</span></div>'
        + (items.length ? items.map(function (it) { return slLead(it, d.outcomes); }).join('') : '<p class="sd-muted" data-sl-empty>' + esc(empty) + '</p>') + '</div>'
        + '<div class="sd-card" data-sl-feed><div class="sl-head"><h3>WhatsApp (read only)</h3><span>last 24 h · ' + n(c.chats_need_reply) + ' need a reply</span></div>'
        + (chats.length ? chats.map(slChat).join('') : '<p class="sd-muted">No WhatsApp messages in the last 24 hours.</p>')
        + '<div class="sl-note">Staff never send WhatsApp messages. Use ✉️ Text (SMS from the company phone) or 📞 Call. Consent and marketing settings are King-only.</div></div></div></div>';
      if (S.leadsFlash) { q('[data-sl-flash]', host).innerHTML = '<div class="sd-banner info" style="margin-bottom:10px">' + esc(S.leadsFlash) + '</div>'; S.leadsFlash = ''; }
      qa('[data-sl-filter]', host).forEach(function (b) { b.onclick = function () { loadLeads(host, b.getAttribute('data-sl-filter')); }; });
      qa('[data-sl-add]', host).forEach(function (b) { b.onclick = function () {
        b.disabled = true; b.textContent = 'Adding…';
        api('/desk/leads/from-chat', { method: 'POST', body: { message_id: b.getAttribute('data-sl-add') } }).then(function (r) {
          S.leadsFlash = r.existing ? 'They are already a lead. It is in Mine or Needs action.' : 'Added as a lead and given to you. Call or text them next.';
          loadLeads(host);
        }, function (e) { b.disabled = false; b.textContent = 'Add as lead'; window.alert(e.message); });
      }; });
      qa('[data-sl-outcome]', host).forEach(function (sel) { sel.onchange = function () {
        var key = sel.getAttribute('data-sl-outcome'); var v = sel.value; if (!v) return;
        var save = function (at) {
          sel.disabled = true;
          api('/desk/leads/' + encodeURIComponent(key).replace('%3A', ':') + '/outcome', { method: 'POST', body: { outcome: v, at: at || null } }).then(function () {
            S.leadsFlash = 'Saved: ' + (d.outcomes[v] || v) + '.'; loadLeads(host);
          }, function (e) { sel.disabled = false; sel.value = ''; window.alert(e.message); });
        };
        if (v !== 'viewing' && v !== 'call_back') { save(); return; }
        var box = sel.parentNode.querySelector('[data-sl-when]');
        box.innerHTML = '<div class="sl-when"><input type="datetime-local" data-sl-at aria-label="When"><button type="button" class="sd-btn sm" data-sl-save>Save</button></div>';
        q('[data-sl-save]', box).onclick = function () { var val = q('[data-sl-at]', box).value; if (!val) { window.alert('Pick the day and time.'); return; } save(new Date(val).toISOString()); };
      }; });
    }, function (e) { failed(host, 'Leads & WhatsApp', e); });
  }
  // Team hub (ops 3c): assets/team-hub.js draws the pages; the desk keeps the unread badge and the home nudge.
  function hubUnread(nu) { var was = S.hubUnread; S.hubUnread = n(nu); if (was !== S.hubUnread) { drawSide(); if (S.page === 'home') drawHome(); } }
  function hubBadge() { if (!window.teamHub) return; window.teamHub.unread().then(hubUnread, function () { /* badge only */ }); }
  function loadHub(page, host) {
    if (!window.teamHub) { host.innerHTML = '<div class="sd-page"><p class="sd-sub">Loading…</p></div>'; setTimeout(function () { if (S.page === page) loadHub(page, host); }, 400); return; }
    window.teamHub.staff(page, host, hubUnread);
  }
  function loadLessons(host) {
    if (!window.teamLessons) { host.innerHTML = '<div class="sd-page"><p class="sd-sub">Loading…</p></div>'; setTimeout(function () { if (S.page === 'lessons') loadLessons(host); }, 400); return; }
    window.teamLessons.staff(host);
  }
  function leadsBadge() { if (S.scope === 'caller') return; api('/desk/leads?filter=action').then(function (d) { S.leadsAction = n(d.counts && d.counts.need_action); drawSide(); }, function () { /* badge only */ }); }

  // ------------------------------------------------------ performance ----
  var OUTCOME = { no_answer: 'No answer', replied: 'Replied / chatting', interested: 'Interested', signed_up: 'Signed up', paid: 'Paid', renewed: 'Renewed', not_interested: 'Not interested', wrong_number: 'Wrong number', call_back: 'Call back', none: 'Needs an outcome' };
  function loadPerf(host) {
    host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">My performance</h1><p class="sd-sub">Loading…</p></div>';
    api('/desk/performance').then(function (p) {
      if (S.page !== 'perf') return;
      var days = p.days || []; var max = Math.max.apply(null, days.map(function (d) { return d.calls; }).concat([p.target_calls || 1, 1]));
      var hit = days.filter(function (d) { return d.hit; }).length;
      var tot = days.reduce(function (a, d) { a.calls += d.calls; a.paid += d.paid; a.interested += d.interested; a.talk += d.talk_s; return a; }, { calls: 0, paid: 0, interested: 0, talk: 0 });
      var rows = days.map(function (d) {
        return '<tr data-sd-day="' + esc(d.day) + '"><td>' + esc(niceDay(d.day)) + '</td><td><div style="display:flex;gap:8px;align-items:center"><b style="min-width:24px">' + d.calls + '</b><div class="sd-bar" style="flex:1;min-width:60px"><i style="width:' + Math.round(100 * d.calls / max) + '%;background:' + (d.hit ? '#15603f' : '#94a3b8') + '"></i></div></div></td><td>' + d.interested + '</td><td>' + d.paid + '</td><td>' + dur(d.talk_s) + '</td><td>' + (d.hit ? '✅' : '—') + '</td></tr>';
      }).join('') || '<tr><td colspan="6" class="sd-muted">No calls in the last 30 days yet.</td></tr>';
      var outs = (p.outcomes_month || []).map(function (o) { return '<tr><td>' + esc(OUTCOME[o.outcome] || o.outcome) + '</td><td><b>' + o.n + '</b></td></tr>'; }).join('') || '<tr><td colspan="2" class="sd-muted">No calls this month yet.</td></tr>';
      host.innerHTML = '<div class="sd-page" data-sd-perf><h1 class="sd-h1">My performance</h1><p class="sd-sub">Your own calls only. Target: ' + n(p.target_calls) + ' calls and ' + n(p.target_paid) + ' paid a day.</p>'
        + '<div class="sd-kpis">' + kpi('Calls (30 days)', fmt(tot.calls), 0) + kpi('Interested', fmt(tot.interested), 0) + kpi('Paid', fmt(tot.paid), 0) + kpi('Days on target', hit + ' of ' + days.length, 0) + '</div>'
        + '<div class="sd-grid2"><div class="sd-card"><h3>Day by day</h3><div class="sd-scroll"><table class="sd-table" data-sd-days><tr><th>Day</th><th>Calls</th><th>Interested</th><th>Paid</th><th>Talk</th><th>Target</th></tr>' + rows + '</table></div></div>'
        + '<div class="sd-card"><h3>Outcomes this month</h3><table class="sd-table" data-sd-outcomes>' + outs + '</table></div></div></div>';
    }, function (e) { host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">My performance</h1><div class="sd-card" style="margin-top:12px">' + esc(e.message) + '</div></div>'; });
  }

  // -------------------------------------------------------------- pay ----
  function loadPay(host) {
    host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">My pay</h1><p class="sd-sub">Loading…</p></div>';
    api('/desk/pay').then(function (p) {
      if (S.page !== 'pay') return;
      var s = p.salary || {}; var c = p.commission || {}; var k = c.counts || {};
      var hist = (s.history || []).map(function (x) { return '<tr><td>' + esc(monthName(x.month)) + '</td><td>' + ugx(x.salary_ugx) + '</td><td class="sd-muted">' + esc(x.note || '') + '</td></tr>'; }).join('') || '<tr><td colspan="3" class="sd-muted">King has not set a salary yet.</td></tr>';
      host.innerHTML = '<div class="sd-page" data-sd-pay><h1 class="sd-h1">My pay</h1><p class="sd-sub">' + esc(monthName(p.month)) + '. Payday is ' + esc(niceDay(c.next_payday)) + (c.cutoff ? ' (counts close ' + esc(niceDay(c.cutoff)) + ')' : '') + '.</p>'
        + '<div class="sd-kpis">'
        + kpi('Salary this month', s.salary_ugx == null ? 'Not set' : ugx(s.salary_ugx), 0, '', s.carried ? 'same as last set' : '')
        + kpi('Commission earned', ugx(c.earned_ugx), 0, '', c.rate_pct ? c.rate_pct + '% of first payments' : '')
        + kpi('Due next payday', ugx(c.due_next_payday_ugx), 0, '', c.on_hold_ugx ? ugx(c.on_hold_ugx) + ' on hold' : '')
        + kpi('Paid to you so far', ugx(c.paid_to_date_ugx), 0) + '</div>'
        + '<div class="sd-grid2"><div class="sd-card"><h3>Your agents this month</h3><table class="sd-table" data-sd-paycounts><tr><td>Contacted</td><td><b>' + n(k.contacted) + '</b></td></tr><tr><td>Signed up</td><td><b>' + n(k.signed_up) + '</b></td></tr><tr><td>Paid</td><td><b>' + n(k.paid) + '</b></td></tr><tr><td>On hold (' + n(c.hold_days) + ' days)</td><td><b>' + n(k.on_hold) + '</b></td></tr></table></div>'
        + '<div class="sd-card"><h3>Salary history</h3><table class="sd-table" data-sd-salary>' + hist + '</table></div></div></div>';
    }, function (e) { host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">My pay</h1><div class="sd-card" style="margin-top:12px">' + esc(e.message) + '</div></div>'; });
  }

  // ---------------------------------------------------------- profile ----
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type)) { reject(new Error('Pick a photo (JPEG, PNG or WebP).')); return; }
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('Could not read that photo.')); };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('Could not open that photo.')); };
        img.onload = function () {
          var size = 320; var side = Math.min(img.width, img.height); var cv = document.createElement('canvas'); cv.width = size; cv.height = size;
          cv.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
          var qual = 0.85; var out = cv.toDataURL('image/jpeg', qual);
          while (out.length > 110000 && qual > 0.3) { qual -= 0.1; out = cv.toDataURL('image/jpeg', qual); }
          resolve(out);
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  function loadProfile(host) {
    host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">Profile</h1><p class="sd-sub">Loading…</p></div>';
    api('/desk/profile').then(function (p) { if (S.page === 'profile') drawProfile(host, p); }, function (e) { host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">Profile</h1><div class="sd-card" style="margin-top:12px">' + esc(e.message) + '</div></div>'; });
  }
  function drawProfile(host, p) {
    var m = me(); var pending = { photo: null };
    var types = [['', 'Pick one'], ['national_id', 'National ID'], ['passport', 'Passport'], ['driving_permit', 'Driving permit'], ['refugee_id', 'Refugee ID']];
    host.innerHTML = '<div class="sd-page" data-sd-profile><h1 class="sd-h1">Profile</h1><p class="sd-sub">Your photo shows on your desk and to King. Your ID stays private: you only ever see the last 3 characters, and only King can open it.</p>'
      + (p.missing && p.missing.length ? '<div class="sd-banner info">Still missing: ' + esc(p.missing.join(', ')) + '.</div>' : '<div class="sd-banner ok">Profile complete. Thank you!</div>')
      + '<div class="sd-grid2" style="margin-top:12px"><div class="sd-card"><h3>Photo</h3><div style="display:flex;gap:14px;align-items:center"><div class="sd-photo" data-sd-photo>' + avatar(p.photo, m.first_name) + '</div><div style="display:grid;gap:6px"><label class="sd-btn ghost" style="display:inline-block;text-align:center">Choose a photo<input type="file" accept="image/jpeg,image/png,image/webp" data-sd-photo-input style="display:none"></label><span class="sd-muted" style="font-size:12px">A clear photo of your face. We shrink it for you.</span></div></div></div>'
      + '<div class="sd-card"><h3>' + esc(m.first_name || '') + '</h3><p class="sd-muted" style="font-size:13px;margin:0">Calling name: ' + esc(m.person_key || '—') + '. Ask King to change your name or phone.</p></div></div>'
      + '<div class="sd-card"><h3>Private details</h3><form class="sd-form" data-sd-profile-form autocomplete="off">'
      + '<label>Kind of ID<select name="id_type">' + types.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === p.id_type ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select></label>'
      + '<label>ID number<input name="id_number" type="password" autocomplete="off" spellcheck="false" placeholder="' + esc(p.id_saved ? 'Saved: ' + p.id_number_masked + ' (type a new one to replace it)' : 'Type your ID number') + '"></label>'
      + '<label>ID expiry date<input name="id_expiry" type="date" value="' + esc(p.id_expiry || '') + '"></label>'
      + '<label>Home area<input name="home_area" maxlength="80" value="' + esc(p.home_area || '') + '" placeholder="e.g. Ntinda"></label>'
      + '<label>Emergency contact name<input name="emergency_name" maxlength="80" value="' + esc(p.emergency_name || '') + '"></label>'
      + '<label>Emergency contact phone<input name="emergency_phone" type="tel" autocomplete="off" placeholder="' + esc(p.emergency_phone_masked ? 'Saved: ' + p.emergency_phone_masked + ' (type a new one to replace it)' : 'e.g. 07…') + '"></label>'
      + '<div class="sd-msg" data-sd-profile-msg></div><div><button type="submit" class="sd-btn" data-sd-profile-save>Save profile</button></div></form></div></div>';
    var msg = q('[data-sd-profile-msg]', host);
    var inp = q('[data-sd-photo-input]', host);
    inp.onchange = function () {
      msg.className = 'sd-msg'; msg.textContent = 'Getting the photo ready…';
      shrinkPhoto(inp.files && inp.files[0]).then(function (data) { pending.photo = data; q('[data-sd-photo]', host).innerHTML = '<img alt="" src="' + data + '">'; msg.textContent = 'Photo ready. Press Save profile.'; }, function (e) { msg.className = 'sd-msg err'; msg.textContent = e.message; });
    };
    var form = q('[data-sd-profile-form]', host);
    form.onsubmit = function (ev) {
      ev.preventDefault();
      var f = form.elements; var body = { id_type: f.id_type.value, id_expiry: f.id_expiry.value, home_area: f.home_area.value, emergency_name: f.emergency_name.value };
      if (f.id_number.value.trim()) body.id_number = f.id_number.value.trim();
      if (f.emergency_phone.value.trim()) body.emergency_phone = f.emergency_phone.value.trim();
      if (pending.photo) body.photo = pending.photo;
      var btn = q('[data-sd-profile-save]', host); btn.disabled = true; msg.className = 'sd-msg'; msg.textContent = 'Saving…';
      api('/desk/profile', { method: 'PUT', body: body }).then(function (np) {
        if (S.home && S.home.me) { S.home.me.photo = np.photo; S.home.profile_missing = np.missing; }
        drawSide(); drawProfile(host, np);
        var m2 = q('[data-sd-profile-msg]', host); m2.className = 'sd-msg ok'; m2.textContent = 'Saved.';
      }, function (e) { btn.disabled = false; msg.className = 'sd-msg err'; msg.textContent = e.message; });
    };
  }

  // --------------------------------------------------------- settings ----
  function drawSettings(host) {
    host.innerHTML = '<div class="sd-page" data-sd-settings><h1 class="sd-h1">Settings</h1><p class="sd-sub">Change your password or sign out.</p>'
      + '<div class="sd-card" style="margin-top:12px"><h3>Change password</h3><form class="sd-form" data-sd-pw-form autocomplete="off">'
      + '<label>Current password<input name="old" type="password" autocomplete="current-password" required></label>'
      + '<label>New password (8 or more characters)<input name="new1" type="password" autocomplete="new-password" minlength="8" required></label>'
      + '<label>New password again<input name="new2" type="password" autocomplete="new-password" minlength="8" required></label>'
      + '<div class="sd-msg" data-sd-pw-msg></div><div><button type="submit" class="sd-btn" data-sd-pw-save>Change password</button></div></form></div>'
      + '<div class="sd-card" style="margin-top:12px"><h3>Sign out</h3><p class="sd-muted" style="font-size:13px">Sign out when you finish, especially on a shared computer.</p><button type="button" class="sd-btn ghost" data-sd-signout2>Sign out</button></div>'
      + (S.scope !== 'caller' ? '<p class="sd-muted" style="font-size:12px;margin-top:12px">Your payout details are below.</p>' : '') + '</div>';
    var form = q('[data-sd-pw-form]', host); var msg = q('[data-sd-pw-msg]', host);
    form.onsubmit = function (ev) {
      ev.preventDefault();
      var f = form.elements; msg.className = 'sd-msg err';
      if (f.new1.value.length < 8) { msg.textContent = 'The new password needs 8 or more characters.'; return; }
      if (f.new1.value !== f.new2.value) { msg.textContent = 'The two new passwords are not the same.'; return; }
      var btn = q('[data-sd-pw-save]', host); btn.disabled = true; msg.className = 'sd-msg'; msg.textContent = 'Changing…';
      api('/change-password', { root: '/api/auth', method: 'POST', body: { old_password: f.old.value, new_password: f.new1.value } }).then(function () {
        form.reset(); btn.disabled = false; msg.className = 'sd-msg ok'; msg.textContent = 'Password changed. Use the new one next time you sign in.';
      }, function (e) { btn.disabled = false; msg.className = 'sd-msg err'; msg.textContent = e.message; });
    };
    q('[data-sd-signout2]', host).onclick = function () { if (typeof window.signOut === 'function') window.signOut(); };
  }


  // Message from the notice's from_label (e.g. Message from Philip): a prominent
  // banner at the top of the desk until Got it. Loaded on mount, then re-read every 5 minutes.
  // The sender's wording is never translated. The title is "Message from {name}".
  function noticeTitle(label) {
    var name = String(label || '').trim() || 'Philip';
    return 'Message from ' + name;
  }
  // Clickable lines in a notice (15 Dec 2026): a numbered line that names one of
  // the caller's own lists opens that list on the Calls page. Only these fixed,
  // internal targets are ever linked; the text itself is shown exactly as written.
  var NOTICE_LINKS = [
    [/^1\.\s*Call backs\b/, 'callbacks'],
    [/^2\.\s*(?:\uD83D\uDC4B\uFE0F?\s*)?Ask to (?:say Hi|send properties)\b/, 'say_hi'],
    [/^4\.\s*Weekly agent check-in\b/, 'agent_checkin'],
    [/^5\.\s*Agents who haven't paid\b/, 'payments'],
    // 16 Dec 2026 morning notice layout: the call-backs and say-Hi lines are not
    // numbered, and the check-in and payments items are 2. and 3.
    [/^Call backs due today\b/, 'callbacks'],
    [/^(?:\uD83D\uDC4B\uFE0F?|\uD83C\uDFE0)?\s*Ask to (?:say Hi|send properties)\b/, 'say_hi'],
    [/^2\.\s*Do the Weekly agent check-in\b/, 'agent_checkin'],
    [/^3\.\s*Call agents who haven't paid\b/, 'payments']
  ];
  function noticeLineTarget(line) {
    for (var i = 0; i < NOTICE_LINKS.length; i++) if (NOTICE_LINKS[i][0].test(line)) return NOTICE_LINKS[i][1];
    return '';
  }
  function noticeBodyHtml(body) {
    return String(body == null ? '' : body).split('\n').map(function (line) {
      var t = noticeLineTarget(line);
      if (!t) return esc(line);
      return '<a href="#sd=calls" class="sd-arthur-notice-link" data-sd-notice-go="' + t + '">' + esc(line) + '</a>';
    }).join('\n');
  }
  function openNoticeTarget(t) {
    go('calls');
    var tries = 0;
    (function attempt() {
      var c = window.makaugCalling;
      if (c && typeof c.openNoticeTarget === 'function') { try { c.openNoticeTarget(t); } catch (x) { /* the Calls page is still open */ } return; }
      if (++tries < 20) setTimeout(attempt, 250);
    })();
    try { var card = q('#staff-calling-card'); if (card && card.scrollIntoView) setTimeout(function () { card.scrollIntoView({ block: 'start' }); }, 60); } catch (x) { /* optional */ }
  }
  function paintArthurNotices(items) {
    var host = q('#sd-arthur-notice');
    if (!host) return;
    items = (items || []).filter(function (n) { return n && n.body && (!n.acknowledged_at || n.pinned); });
    if (!items.length) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    host.setAttribute('aria-label', noticeTitle(items[0].from_label));
    host.innerHTML = items.map(function (n) {
      return '<div class="sd-arthur-notice-card" data-sd-notice-id="' + esc(n.id) + '">'
        + '<p class="sd-arthur-notice-title">' + esc(noticeTitle(n.from_label)) + '</p>'
        + '<p class="sd-arthur-notice-body" data-no-translate>' + (n.payslip_id ? '<a href="#sd=payslips" class="sd-arthur-notice-link" data-sd-notice-payslip="' + esc(n.payslip_id) + '">' + esc(n.body) + '</a>' : noticeBodyHtml(n.body)) + '</p>'
        + (n.payslip_id ? '<button type="button" class="sd-btn" style="margin-inline-end:8px" data-sd-notice-payslip="' + esc(n.payslip_id) + '">📄 ' + esc(psT('view_slip')) + '</button>' : '')
        + (n.pinned ? '<span class="sd-arthur-notice-pin" aria-hidden="true">📌</span>' : '<button type="button" class="sd-btn" data-sd-notice-ack="' + esc(n.id) + '">Got it</button>')
        + '</div>';
    }).join('');
    qa('[data-sd-notice-go]', host).forEach(function (a) {
      a.onclick = function (e) { if (e && e.preventDefault) e.preventDefault(); openNoticeTarget(a.getAttribute('data-sd-notice-go')); };
    });
    qa('[data-sd-notice-payslip]', host).forEach(function (a) {
      a.onclick = function (e) { if (e && e.preventDefault) e.preventDefault(); var id = a.getAttribute('data-sd-notice-payslip'); go('payslips'); viewPayslip(id); };
    });
    qa('[data-sd-notice-ack]', host).forEach(function (btn) {
      btn.onclick = function () {
        if (btn.disabled) return;
        btn.disabled = true;
        api('/desk/notices/' + encodeURIComponent(btn.getAttribute('data-sd-notice-ack')) + '/ack', { method: 'POST', body: {} })
          .then(function () { return loadArthurNotices(); })
          .catch(function () { btn.disabled = false; });
      };
    });
  }
  // ----------------------------------------- Notification Blackboard ----
  function copyTextWithFeedback(btn, text) {
    if (!text) return;
    var done = function () {
      var prev = btn.textContent;
      btn.textContent = '✓ ' + bbT('copied');
      setTimeout(function () { btn.textContent = prev; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, done);
    } else {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (_) {}
      document.body.removeChild(ta); done();
    }
  }
  function loadBlackboardSummary() {
    return api('/desk/blackboard').then(function (data) {
      BB_STATE.data = data; BB_STATE.err = '';
      if (S.page === 'home') drawHome();
      return data;
    }, function () { /* non-blocking on home */ });
  }
  function bbMissingBadges(a) {
    var out = [];
    if (a.missing_id) out.push('<span class="sd-chip" style="background:#fee2e2;color:#991b1b">🪪 ' + esc(bbT('missing_id')) + (!a.has_nin && !a.has_id_doc ? ' (NIN + photo)' : (!a.has_id_doc ? ' (ID photo)' : ' (NIN)')) + '</span>');
    if (a.missing_real_name) out.push('<span class="sd-chip" style="background:#fef3c7;color:#92400e">✏️ ' + esc(bbT('missing_name')) + '</span>');
    if (a.missing_socials) out.push('<span class="sd-chip" style="background:#e0f2fe;color:#075985">🔗 ' + esc(bbT('missing_socials')) + '</span>');
    return out.join(' ');
  }
  function blackboardHomeCard() {
    var d = BB_STATE.data;
    if (!d || !d.summary || !d.summary.needs_attention_count) return '';
    var s = d.summary;
    var top = (d.agents || []).slice(0, 6);
    return '<div class="sd-card" data-sd-blackboard-home style="margin-top:12px;border:2px solid #14532d;background:#f0fdf4">'
      + '<div class="sd-row" style="align-items:flex-start;gap:12px;flex-wrap:wrap">'
      + '<div><h3 style="margin:0;color:#14532d">📋 ' + esc(bbT('title')) + '</h3><p class="sd-muted" style="margin:4px 0 0;font-size:13px">' + esc(bbT('sub')) + '</p></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="sd-btn" data-sd-go-bb>' + esc(bbT('open_btn')) + ' (' + n(s.needs_attention_count) + ')</button><button type="button" class="sd-btn ghost" data-sd-copy-script>📞 ' + esc(bbT('copy_script')) + '</button></div>'
      + '</div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">'
      + '<span class="sd-chip" style="background:#fee2e2;color:#991b1b;font-weight:800">🪪 ' + n(s.missing_id_count) + ' ' + esc(bbT('missing_id')) + '</span>'
      + '<span class="sd-chip" style="background:#fef3c7;color:#92400e;font-weight:800">✏️ ' + n(s.missing_real_name_count) + ' ' + esc(bbT('missing_name')) + '</span>'
      + '<span class="sd-chip" style="background:#e0f2fe;color:#075985;font-weight:800">🔗 ' + n(s.missing_socials_count) + ' ' + esc(bbT('missing_socials')) + '</span>'
      + '</div>'
      + '<ul class="sd-list" style="margin-top:10px">' + top.map(function (a) {
          return '<li style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">'
            + '<div><b>' + esc(a.display_name) + '</b> ' + (a.makaug_agent_number ? '<span class="sd-muted" style="font-size:12px">' + esc(a.makaug_agent_number) + '</span> ' : '') + '<span class="sd-muted" style="font-size:12px">· ' + n(a.live_listings) + ' ' + esc(bbT('listings')) + '</span></div>'
            + '<div style="display:flex;gap:4px;flex-wrap:wrap">' + bbMissingBadges(a) + '</div></li>';
        }).join('') + '</ul>'
      + '</div>';
  }
  function loadBlackboard(host) {
    if (!host) return;
    host.innerHTML = '<div class="sd-page"><div class="sd-card">Loading ' + esc(bbT('title')) + '…</div></div>';
    api('/desk/blackboard?filter=' + encodeURIComponent(BB_STATE.filter || 'all')).then(function (data) {
      BB_STATE.data = data; BB_STATE.err = '';
      renderBlackboard(host);
    }, function (err) {
      BB_STATE.err = err.message || 'Could not load Notification Blackboard.';
      host.innerHTML = '<div class="sd-page"><div class="sd-card" style="color:#991b1b">' + esc(BB_STATE.err) + '</div></div>';
    });
  }
  function renderBlackboard(host, now) {
    var d = BB_STATE.data;
    if (!host || !d) return;
    if (now !== true && jobsTyping() && q('[data-sj-form]', host)) return;
    var s = d.summary || {};
    var filters = [
      ['all', bbT('all') + ' (' + n(s.needs_attention_count) + ')'],
      ['missing_id', '🪪 ' + bbT('missing_id') + ' (' + n(s.missing_id_count) + ')'],
      ['missing_real_name', '✏️ ' + bbT('missing_name') + ' (' + n(s.missing_real_name_count) + ')'],
      ['missing_socials', '🔗 ' + bbT('missing_socials') + ' (' + n(s.missing_socials_count) + ')']
    ];
    var rows = (d.agents || []).map(function (a) {
      var isEditing = BB_STATE.editingId === a.id;
      var sl = a.social_links || {};
      var editForm = isEditing ? (
        '<form data-sd-bb-form="' + esc(a.id) + '" style="margin-top:10px;padding:12px;border-radius:12px;background:#f8fafc;border:1px solid #cbd5e1;display:grid;gap:8px">'
        + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px">'
        + '<label style="font-size:12px;font-weight:700">Full real name<input name="full_name" value="' + esc(a.display_name || a.full_name || '') + '" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">Company / agency<input name="company_name" value="' + esc(a.company_name || '') + '" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">National ID (NIN)<input name="nin" placeholder="e.g. CM900123456789" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">Facebook URL<input name="facebook" value="' + esc(sl.facebook || '') + '" placeholder="https://facebook.com/..." style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">Instagram URL / @handle<input name="instagram" value="' + esc(sl.instagram || '') + '" placeholder="@handle or URL" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">TikTok URL / @handle<input name="tiktok" value="' + esc(sl.tiktok || '') + '" placeholder="@handle or URL" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">X (Twitter) URL / @handle<input name="x" value="' + esc(sl.x || '') + '" placeholder="@handle or URL" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">YouTube URL<input name="youtube" value="' + esc(sl.youtube || '') + '" placeholder="https://youtube.com/@..." style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">LinkedIn URL<input name="linkedin" value="' + esc(sl.linkedin || '') + '" placeholder="https://linkedin.com/in/..." style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '<label style="font-size:12px;font-weight:700">Website URL<input name="website" value="' + esc(sl.website || '') + '" placeholder="https://..." style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px"></label>'
        + '</div>'
        + '<div style="display:flex;gap:8px;align-items:center"><button type="submit" class="sd-btn">' + esc(bbT('save')) + '</button><button type="button" class="sd-btn ghost" data-sd-bb-cancel>' + esc(bbT('cancel')) + '</button><span data-sd-bb-msg style="font-size:12px;color:#991b1b"></span></div>'
        + '</form>'
      ) : '';
      return '<li data-sd-bb-agent="' + esc(a.id) + '" style="padding:10px 0;border-bottom:1px solid #e2e8f0">'
        + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">'
        + '<div><b>' + esc(a.display_name) + '</b>' + (a.full_name && a.full_name !== a.display_name ? ' <span class="sd-muted" style="font-size:12px">(stored: ' + esc(a.full_name) + ')</span>' : '')
        + ' <span class="sd-muted" style="font-size:12px">· ' + esc(a.makaug_agent_number || 'No agent ID') + ' · ' + n(a.live_listings) + ' ' + esc(bbT('listings')) + '</span>'
        + '<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">' + bbMissingBadges(a) + '</div></div>'
        + '<div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="sd-btn" data-sd-bb-edit="' + esc(a.id) + '">✏️ ' + esc(bbT('edit')) + '</button><button type="button" class="sd-btn ghost" data-sd-bb-copy-link="' + esc(a.profile_url) + '">🔗 ' + esc(bbT('copy_link')) + '</button></div>'
        + '</div>' + editForm + '</li>';
    }).join('') || '<li class="sd-muted">' + esc(bbT('none')) + '</li>';
    var howToHtml = (d.how_to || []).map(function (st) {
      return '<li style="margin-bottom:8px"><b>' + esc(st.title) + '</b><div class="sd-muted" style="font-size:13px">' + esc(st.detail) + '</div></li>';
    }).join('');
    var sc = d.monday_script || {};
    var scriptSections = (sc.sections || []).map(function (sec) {
      return '<div style="margin-bottom:10px;padding:10px 12px;border-radius:10px;background:#f8fafc;border-left:4px solid #15803d"><div style="font-weight:800;font-size:13px;color:#14532d">' + esc(sec.heading) + '</div><p style="margin:4px 0 0;font-size:14px;line-height:1.5">“' + esc(sec.text) + '”</p></div>';
    }).join('');
    host.innerHTML = '<div class="sd-page" data-sd-blackboard-page>'
      + '<div class="sd-row" style="flex-wrap:wrap;gap:10px"><div><h1 class="sd-h1">📋 ' + esc(bbT('title')) + '</h1><p class="sd-sub">' + esc(bbT('sub')) + '</p></div>'
      + '<button type="button" class="sd-btn" data-sd-bb-copy-script>📞 ' + esc(bbT('copy_script')) + '</button></div>'
      + jobsHtml('boardSection')
      + '<div class="sd-kpis">' + kpi(bbT('missing_id'), n(s.missing_id_count), 0) + kpi(bbT('missing_name'), n(s.missing_real_name_count), 0) + kpi(bbT('missing_socials'), n(s.missing_socials_count), 0) + kpi('Active agents', n(s.total_agents), 0) + '</div>'
      + '<div class="sd-card" style="margin-top:12px"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">'
      + filters.map(function (f) { return '<button type="button" class="sd-btn' + (BB_STATE.filter === f[0] ? '' : ' ghost') + '" data-sd-bb-filter="' + esc(f[0]) + '">' + esc(f[1]) + '</button>'; }).join('')
      + '</div><ul class="sd-list" style="list-style:none;padding:0;margin:0">' + rows + '</ul></div>'
      + '<div class="sd-grid2" style="margin-top:12px">'
      + '<div class="sd-card"><h3>🧭 ' + esc(bbT('how_to')) + '</h3><ol style="padding-left:18px;margin:8px 0 0">' + howToHtml + '</ol></div>'
      + '<div class="sd-card" data-sd-monday-script><div class="sd-row"><h3>📞 ' + esc(bbT('script_title')) + '</h3><button type="button" class="sd-btn ghost" data-sd-bb-toggle-script>' + esc(BB_STATE.scriptOpen ? bbT('hide_script') : bbT('show_script')) + '</button></div>'
      + '<p class="sd-muted" style="font-size:12px;margin:4px 0 10px">' + esc(sc.audience || '') + '</p>'
      + (BB_STATE.scriptOpen ? scriptSections : '')
      + '<button type="button" class="sd-btn" style="margin-top:8px" data-sd-bb-copy-script>📋 ' + esc(bbT('copy_script')) + '</button></div>'
      + '</div></div>';
    if (window.makaugJobs) window.makaugJobs.bind(host);
    qa('[data-sd-bb-filter]', host).forEach(function (b) { b.onclick = function () { BB_STATE.filter = b.getAttribute('data-sd-bb-filter') || 'all'; BB_STATE.editingId = ''; loadBlackboard(host); }; });
    qa('[data-sd-bb-copy-script]', host).forEach(function (b) { b.onclick = function () { copyTextWithFeedback(b, sc.full_text || ''); }; });
    qa('[data-sd-bb-copy-link]', host).forEach(function (b) { b.onclick = function () { copyTextWithFeedback(b, b.getAttribute('data-sd-bb-copy-link') || ''); }; });
    qa('[data-sd-bb-toggle-script]', host).forEach(function (b) { b.onclick = function () { BB_STATE.scriptOpen = !BB_STATE.scriptOpen; renderBlackboard(host); }; });
    qa('[data-sd-bb-edit]', host).forEach(function (b) { b.onclick = function () { var id = b.getAttribute('data-sd-bb-edit') || ''; BB_STATE.editingId = BB_STATE.editingId === id ? '' : id; renderBlackboard(host); }; });
    qa('[data-sd-bb-cancel]', host).forEach(function (b) { b.onclick = function () { BB_STATE.editingId = ''; renderBlackboard(host); }; });
    qa('[data-sd-bb-form]', host).forEach(function (form) {
      form.onsubmit = function (e) {
        e.preventDefault();
        var id = form.getAttribute('data-sd-bb-form');
        var msg = q('[data-sd-bb-msg]', form);
        var val = function (name) { var el = form.elements[name]; return el ? String(el.value || '').trim() : ''; };
        var body = {
          full_name: val('full_name'),
          company_name: val('company_name'),
          nin: val('nin'),
          social_links: { facebook: val('facebook'), instagram: val('instagram'), tiktok: val('tiktok'), x: val('x'), youtube: val('youtube'), linkedin: val('linkedin'), website: val('website') }
        };
        api('/desk/blackboard/agents/' + encodeURIComponent(id), { method: 'PATCH', body: body }).then(function () {
          BB_STATE.editingId = '';
          loadBlackboard(host);
        }, function (err) { if (msg) msg.textContent = err.message || 'Could not save.'; });
      };
    });
  }

  function loadArthurNotices() {
    return api('/desk/notices').then(function (rows) {
      paintArthurNotices(Array.isArray(rows) ? rows : []);
    }).catch(function () { paintArthurNotices([]); });
  }

  // --------------------------------------------------------- payslips ----
  // Private salary documents (Arthur, 15 Dec 2026). The file is fetched with the
  // signed-in session and opened from memory: no public link, nothing cached.
  function psMonth(period) {
    var p = String(period || '').split('-'); if (p.length < 2) return String(period || '');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, 1)); var lang = psLang();
    var tag = { sw: 'sw', am: 'am', ar: 'ar' }[lang] || 'en-GB';
    try { return d.toLocaleDateString(tag, { month: 'long', year: 'numeric', timeZone: 'UTC' }); } catch (x) { return monthName(period + '-01'); }
  }
  function psFetch(id, download) {
    var h = {};
    if (typeof window.adminAuthHeaders === 'function') { try { Object.assign(h, window.adminAuthHeaders()); } catch (x) { /* cookie auth */ } }
    return fetch('/api/admin/desk/payslips/' + encodeURIComponent(id) + '/file' + (download ? '?download=1' : ''), { credentials: 'same-origin', headers: h, cache: 'no-store' }).then(function (r) {
      if (!r.ok) { var e = new Error(psT('err')); e.status = r.status; throw e; }
      return r.blob();
    });
  }
  function psBlobUrl(blob) { return URL.createObjectURL(blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' })); }
  function viewPayslip(id) {
    // Open the tab now, inside the tap, so a phone does not block it; fill it when the file arrives.
    var w = null; try { w = window.open('', '_blank'); } catch (x) { w = null; }
    return psFetch(id, false).then(function (blob) {
      var url = psBlobUrl(blob);
      if (w && !w.closed) w.location.href = url;
      else { var a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (x) { /* gone */ } }, 120000);
    }).catch(function (e) { try { if (w) w.close(); } catch (x) { /* closed */ } window.alert((e && e.message) || psT('err')); });
  }
  function downloadPayslip(id, name) {
    return psFetch(id, true).then(function (blob) {
      var url = psBlobUrl(blob); var a = document.createElement('a'); a.href = url; a.download = name || 'payslip.pdf'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (x) { /* gone */ } }, 60000);
    }).catch(function (e) { window.alert((e && e.message) || psT('err')); });
  }
  function psRows(items) {
    return items.map(function (s) {
      return '<div class="sd-ps-row" data-sd-payslip="' + esc(s.id) + '"><div><b>' + esc(psMonth(s.period)) + '</b></div><div class="sd-ps-acts">'
        + '<button type="button" class="sd-btn" data-sd-ps-view="' + esc(s.id) + '">👁 ' + esc(psT('view')) + '</button>'
        + '<button type="button" class="sd-btn" data-sd-ps-dl="' + esc(s.id) + '" data-sd-ps-name="' + esc(s.file_name) + '">⬇ ' + esc(psT('download')) + '</button></div></div>';
    }).join('');
  }
  function psWire(root) {
    qa('[data-sd-ps-view]', root).forEach(function (b) { b.onclick = function () { viewPayslip(b.getAttribute('data-sd-ps-view')); }; });
    qa('[data-sd-ps-dl]', root).forEach(function (b) { b.onclick = function () { downloadPayslip(b.getAttribute('data-sd-ps-dl'), b.getAttribute('data-sd-ps-name')); }; });
  }
  function loadPayslips(host) {
    host.innerHTML = '<div class="sd-page" data-sd-payslips><h1 class="sd-h1">' + esc(psT('nav')) + '</h1><p class="sd-sub">' + esc(psT('loading')) + '</p></div>';
    api('/desk/payslips').then(function (d) {
      if (S.page !== 'payslips') return;
      var items = (d && d.items) || [];
      host.innerHTML = '<div class="sd-page" data-sd-payslips><h1 class="sd-h1">' + esc(psT('nav')) + '</h1><p class="sd-sub">' + esc(psT('intro')) + '</p>'
        + '<div class="sd-card">' + (items.length ? psRows(items) : '<p class="sd-muted" data-sd-ps-none style="margin:0">' + esc(psT('none')) + '</p>') + '</div>'
        + (d && d.king ? '<div id="sd-ps-king"></div>' : '') + '</div>';
      psWire(host);
      if (d && d.king) loadPayslipsKing(q('#sd-ps-king', host));
    }, function (e) { host.innerHTML = '<div class="sd-page"><h1 class="sd-h1">' + esc(psT('nav')) + '</h1><div class="sd-card" style="margin-top:12px">' + esc(e.message) + '</div></div>'; });
  }
  function psDefaultRelease() {
    var k = new Date(Date.now() + KMS + 86400000); return k.toISOString().slice(0, 10) + 'T09:00';
  }
  function loadPayslipsKing(box) {
    if (!box) return;
    api('/king/payslips').then(function (d) {
      var staff = (d && d.staff) || []; var slips = (d && d.slips) || [];
      var now = new Date(Date.now() + KMS); var month = now.toISOString().slice(0, 7);
      var list = slips.map(function (s) {
        var when = new Date(new Date(s.release_at).getTime() + KMS).toISOString().slice(0, 16).replace('T', ' ');
        var state = s.viewed_at ? psT('viewed') : (s.released ? psT('released') : psT('scheduled'));
        return '<div class="sd-ps-row" data-sd-ps-king-row="' + esc(s.id) + '"><div><b>' + esc(s.staff_name) + '</b> · ' + esc(psMonth(s.period)) + '<div class="sd-muted" style="font-size:12px">' + esc(state) + ' · ' + esc(when) + ' Kampala</div></div><div class="sd-ps-acts"><button type="button" class="sd-btn" data-sd-ps-view="' + esc(s.id) + '">👁 ' + esc(psT('view')) + '</button></div></div>';
      }).join('') || '<p class="sd-muted" style="margin:0">—</p>';
      box.innerHTML = '<div class="sd-king" style="margin-top:14px">👑 ' + esc(psT('king_title')) + '</div><div class="sd-card"><form class="sd-ps-form" data-sd-ps-form>'
        + '<label>' + esc(psT('who')) + '<select name="staff_user_id" required><option value=""></option>' + staff.map(function (u) { return '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>'; }).join('') + '</select></label>'
        + '<label>' + esc(psT('month')) + '<input type="month" name="period" required value="' + esc(month) + '"></label>'
        + '<label>' + esc(psT('release')) + '<input type="datetime-local" name="release_at" required value="' + esc(psDefaultRelease()) + '"></label>'
        + '<label>' + esc(psT('file')) + '<input type="file" name="pdf" accept="application/pdf,.pdf" required></label>'
        + '<label class="sd-ps-wide">' + esc(psT('notice')) + '<textarea name="notice_text" rows="3" maxlength="1000"></textarea></label>'
        + '<div class="sd-ps-wide"><button type="submit" class="sd-btn">⬆ ' + esc(psT('upload')) + '</button> <span class="sd-muted" data-sd-ps-msg></span></div></form></div>'
        + '<div class="sd-card" style="margin-top:12px"><h3>' + esc(psT('all')) + '</h3>' + list + '</div>';
      psWire(box);
      var form = q('[data-sd-ps-form]', box); var msg = q('[data-sd-ps-msg]', box);
      form.onsubmit = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        var file = form.pdf.files && form.pdf.files[0]; if (!file) return;
        var btn = q('button[type=submit]', form); btn.disabled = true; msg.textContent = psT('loading');
        var fr = new FileReader();
        fr.onerror = function () { btn.disabled = false; msg.textContent = psT('err'); };
        fr.onload = function () {
          api('/king/payslips', { method: 'POST', body: { staff_user_id: form.staff_user_id.value, period: form.period.value, release_at: form.release_at.value + ':00+03:00', file_name: file.name, notice_text: form.notice_text.value, pdf_base64: String(fr.result || '').replace(/^data:[^,]*,/, '') } })
            .then(function () { msg.textContent = psT('uploaded'); loadPayslipsKing(box); }, function (x) { btn.disabled = false; msg.textContent = x.message; });
        };
        fr.readAsDataURL(file);
      };
    }, function (e) { box.innerHTML = '<div class="sd-card sd-muted" style="margin-top:12px">' + esc(e.message) + '</div>'; });
  }

  // ------------------------------------------------------------ mount ----
  function mount(scope) {
    if (S.mounted) return; S.mounted = true; S.scope = scope || ''; injectCss();
    document.body.classList.toggle('sd-caller', S.scope === 'caller');
    var side = document.createElement('aside'); side.id = 'sd-side'; side.setAttribute('aria-label', 'Staff menu'); document.body.appendChild(side);
    var scrim = document.createElement('div'); scrim.id = 'sd-scrim'; scrim.onclick = closeDrawer; document.body.appendChild(scrim);
    var body = q('#staff-body');
    var top = document.createElement('div'); top.id = 'sd-top'; top.innerHTML = '<button type="button" data-sd-menu aria-label="Open menu">☰</button><span id="sd-top-title">Dashboard</span>';
    var pages = document.createElement('div'); pages.id = 'sd-pages';
    var notice = document.createElement('aside'); notice.id = 'sd-arthur-notice'; notice.setAttribute('aria-label', 'Message from Philip'); notice.hidden = true;
    body.parentNode.insertBefore(top, body); body.parentNode.insertBefore(notice, body); body.parentNode.insertBefore(pages, body);
    q('[data-sd-menu]', top).onclick = openDrawer;
    var placing = false; var onMove = function () { if (placing) return; placing = true; requestAnimationFrame(function () { placing = false; if (document.body.classList.contains('sd-on')) placeSide(); }); };
    window.addEventListener('resize', onMove); window.addEventListener('scroll', onMove, { passive: true });
    document.body.classList.add('sd-on'); placeSide();
    var start = ''; try { start = sessionStorage.getItem('sd-page') || ''; } catch (x) { /* private mode */ }
    var asked = (location.hash.match(/sd=([a-z]+)/) || [])[1];
    go(asked || start || 'home');
    loadArthurNotices();
    setTimeout(loadJobs, 600); // staff-jobs.js may land after this file
    loadBadges();
    S.badgeTimer = setInterval(function () { if (!document.hidden && staffVisible()) loadBadges(); }, 60000);
    // Pace notices (11:00, 13:00, 15:45, 17:30 Kampala) appear without a reload: one light read every 5 minutes.
    S.noticeTimer = setInterval(function () { if (!document.hidden && staffVisible()) loadArthurNotices(); }, 300000);
  }
  function tick() {
    var vis = staffVisible();
    if (!vis) { S.blocked = false; if (document.body.classList.contains('sd-on')) { document.body.classList.remove('sd-on', 'sd-drawer'); clearInterval(S.timer); } return; }
    if (S.blocked) return;
    if (S.mounted) { if (!document.body.classList.contains('sd-on')) { document.body.classList.add('sd-on'); go(S.page || 'home'); } placeSide(); return; }
    if (S.busy) return; S.busy = true;
    loadHome().then(function (h) { S.busy = false; mount((h.me && h.me.scope) || ''); }, function (e) {
      S.busy = false;
      // A staff login without a calling name still gets the desk (Profile, Settings, Work pages).
      if (e.status === 400) mount('');
      else if (e.status === 401 || e.status === 403) S.blocked = true;
    });
  }
  setInterval(tick, 1200);
  tick();
  window.staffDesk = { go: go, reload: loadHome, state: S };
})();
