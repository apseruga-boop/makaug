/* Jobs from Phillip (Arthur, 2 Jan 2027).
 * What the team is asked to do on WhatsApp, on their own desk: "Phillip from
 * makaug asked you this on WhatsApp. Was this done?" Yes, done / Not yet / Share
 * with a colleague. On the dashboard, on the Notification Blackboard, and once a
 * day in front of them before they start. The staff desk (staff-desk.js) draws
 * it and lends its own helpers; the server is /api/admin/desk/jobs. */
(function () {
  'use strict';
  if (window.makaugJobs) return;
  var D = { api: null, phoneEye: null, bindPhoneEyes: null, onChange: null, go: null };
  var S = { data: null, form: null, text: {}, open: {}, err: {}, busy: '', asking: false, askedDay: '', list: [], at: 0 };
  function qa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var W = {
    en: { title: 'Jobs from Phillip', sub: 'Phillip from makaug asked you to do these on WhatsApp. Tick each one when it is done.', asked_wa: '{from} from makaug asked you this on WhatsApp, {when}.', asked_king: '{from} from makaug asked you this, {when}.', was_done: 'Was this done?', yes: 'Yes, done', not_yet: 'Not yet', share: 'Share with {name}', shared: 'Shared with {name}: whoever does it ticks it', take: 'I will do it', theirs: "{name}'s open jobs", done_week: 'Done this week', what_said: 'What did they say?', what_happened: 'What happened? (you can leave this empty)', holding: 'What is holding it up? (you can leave this empty)', must: 'Type what they said first.', save: 'Save', cancel: 'Cancel', read: 'Read the message', hide: 'Hide the message', none: 'Nothing to close. Well done!', before: 'Before you start, {name}', of: '{a} of {b}', to_close: '{n} to close', see_all: 'See all', undo: 'Undo', said_not_yet: 'Not yet, {when}', done_by: 'Done by {name}, {when}', days: '{n} days', day: '1 day', failed: 'That did not save. Please try again.', later: 'Close for now', hi: 'Our WhatsApp messages reach you only if you wrote to makaug in the last 7 days. Please send us a Hi.', send_hi: 'Send Hi', no_answer: "They didn't pick up", do_today: "I will do it today", need_help: "I need help" },
    lg: { title: 'Emirimu okuva ewa Phillip', sub: 'Phillip owa makaug yakusaba okukola bino ku WhatsApp. Buli ekiwedde kiteekeko akabonero.', asked_wa: '{from} owa makaug yakusaba kino ku WhatsApp, {when}.', asked_king: '{from} owa makaug yakusaba kino, {when}.', was_done: 'Kyakoleddwa?', yes: 'Yee, kiwedde', not_yet: 'Tekinnaba', share: 'Gabana ne {name}', shared: "Mukigabanye ne {name}: akikola y'akiteekako akabonero", take: 'Nze nja kukikola', theirs: 'Emirimu gya {name} egitannaggwa', done_week: 'Ebiwedde wiiki eno', what_said: 'Bagambye ki?', what_happened: 'Kiki ekyabaddewo? (osobola okukireka)', holding: 'Kiki ekikirwisa? (osobola okukireka)', must: 'Sooka owandiike kye bagambye.', save: 'Tereka', cancel: 'Sazaamu', read: 'Soma obubaka', hide: 'Kweka obubaka', none: 'Tewali kisigadde. Weebale nnyo!', before: 'Nga tonnatandika, {name}', of: '{a} ku {b}', to_close: '{n} ebisigadde', see_all: 'Laba byonna', undo: 'Kizzeeyo', said_not_yet: 'Tekinnaba, {when}', done_by: 'Kyakoleddwa {name}, {when}', days: 'Ennaku {n}', day: 'Olunaku 1', failed: 'Tekiterekeddwa. Gezaako nate.', later: 'Ggalawo kati', hi: 'Obubaka bwaffe bukutuukako ku WhatsApp singa wawandiikira makaug mu nnaku 7 eziyise. Tukusaba otuwandiikire Hi.', send_hi: 'Wandiika Hi', no_answer: "Tebaakutte ssimu", do_today: "Nja kukikola leero", need_help: "Neetaaga obuyambi" },
    sw: { title: 'Kazi kutoka kwa Phillip', sub: 'Phillip wa makaug alikuomba ufanye haya kwenye WhatsApp. Weka alama kila moja inapokamilika.', asked_wa: '{from} wa makaug alikuomba hili kwenye WhatsApp, {when}.', asked_king: '{from} wa makaug alikuomba hili, {when}.', was_done: 'Je, limefanyika?', yes: 'Ndiyo, limekamilika', not_yet: 'Bado', share: 'Shirikiana na {name}', shared: 'Mnashirikiana na {name}: atakayelifanya ndiye aweke alama', take: 'Nitalifanya mimi', theirs: 'Kazi za {name} ambazo hazijakamilika', done_week: 'Zilizokamilika wiki hii', what_said: 'Walisema nini?', what_happened: 'Nini kilitokea? (unaweza kuacha wazi)', holding: 'Nini kinachelewesha? (unaweza kuacha wazi)', must: 'Andika kwanza walichosema.', save: 'Hifadhi', cancel: 'Ghairi', read: 'Soma ujumbe', hide: 'Ficha ujumbe', none: 'Hakuna kilichobaki. Hongera!', before: 'Kabla ya kuanza, {name}', of: '{a} kati ya {b}', to_close: '{n} za kukamilisha', see_all: 'Ona zote', undo: 'Tengua', said_not_yet: 'Bado, {when}', done_by: 'Imefanywa na {name}, {when}', days: 'Siku {n}', day: 'Siku 1', failed: 'Haikuhifadhiwa. Tafadhali jaribu tena.', later: 'Funga kwa sasa', hi: 'Ujumbe wetu hukufikia kwenye WhatsApp ikiwa tu umeandikia makaug ndani ya siku 7 zilizopita. Tafadhali tutumie Hi.', send_hi: 'Tuma Hi', no_answer: "Hawakupokea simu", do_today: "Nitalifanya leo", need_help: "Nahitaji msaada" },
    ac: { title: 'Tic ma oa bot Phillip', sub: 'Phillip pa makaug openyi ni itim magi i WhatsApp. Ket alama ka acel acel otum.', asked_wa: '{from} pa makaug openyi man i WhatsApp, {when}.', asked_king: '{from} pa makaug openyi man, {when}.', was_done: 'Man otum?', yes: 'Eyo, otum', not_yet: 'Pud', share: 'Nywak ki {name}', shared: 'Wunywako ki {name}: ngat ma otimo aye keto alama', take: 'An abitimo', theirs: 'Tic pa {name} ma pud', done_week: 'Ma otum i cabit man', what_said: 'Gin owaco ngo?', what_happened: 'Ngo ma otime? (itwero weko nono)', holding: 'Ngo ma tye ka deko? (itwero weko nono)', must: 'Kong icoo gin ma gin owaco.', save: 'Gwok', cancel: 'Juk', read: 'Kwan kwena', hide: 'Kan kwena', none: 'Pe tye mo ma odong. Apwoyo tutwal!', before: 'Ma pud pe icako, {name}', of: '{a} i kin {b}', to_close: '{n} ma odong', see_all: 'Nen weng', undo: 'Dwok cen', said_not_yet: 'Pud, {when}', done_by: '{name} otimo, {when}', days: 'Nino {n}', day: 'Nino 1', failed: 'Pe ogwoke. Tim ber i tem doki.', later: 'Ceg pi kombedi', hi: 'Kwenawa o boti i WhatsApp ka icoyo bot makaug i nino 7 ma okato. Tim ber icwal Hi botwa.', send_hi: 'Cwal Hi', no_answer: "Pe gugamo cim", do_today: "Abitimo tin", need_help: "Amito kony" },
    ny: { title: 'Emirimo erikuruga owa Phillip', sub: 'Phillip owa makaug akakushaba kukora ebi aha WhatsApp. Buri kimwe ku kyahwa, kiteeho akamanyiso.', asked_wa: '{from} owa makaug akakushaba eki aha WhatsApp, {when}.', asked_king: '{from} owa makaug akakushaba eki, {when}.', was_done: 'Kikakorwa?', yes: 'Eego, kyahwa', not_yet: 'Tikikahwire', share: 'Gabana na {name}', shared: 'Mukigabaine na {name}: ou arikukikora niwe arakiteeho akamanyiso', take: 'Ninyija kukikora', theirs: 'Emirimo ya {name} etakahwire', done_week: 'Ebyahwire wiiki egi', what_said: 'Bagizire ki?', what_happened: 'Hakabaho ki? (nobaasa kukireka)', holding: 'Niki ekirikukikyereza? (nobaasa kukireka)', must: 'Banza ohandiike eki bagizire.', save: 'Biika', cancel: 'Sazamu', read: 'Shoma obutumwa', hide: 'Shereka obutumwa', none: 'Tihariho kyasigaraho. Waakora munonga!', before: 'Otakatandikire, {name}', of: '{a} aha {b}', to_close: '{n} ebisigaire', see_all: 'Reeba byona', undo: 'Kigarureyo', said_not_yet: 'Tikikahwire, {when}', done_by: 'Kikozirwe {name}, {when}', days: 'Ebiro {n}', day: 'Eizooba 1', failed: 'Tikyabiikwa. Gyezaho kandi.', later: 'Kingaho hati', hi: 'Obutumwa bwaitu nibukuhikaho aha WhatsApp ku oraabe ohandiikire makaug omu biro 7 ebihwaire. Nitukushaba otwoherereze Hi.', send_hi: 'Yohereza Hi', no_answer: "Tibaakwatsire esimu", do_today: "Ninyija kukikora erizooba", need_help: "Ninyenda obuyambi" },
    rn: { title: 'Emirimo kuruga hali Phillip', sub: 'Phillip owa makaug akakusaba kukora binu ha WhatsApp. Buli kimu obu kirahwa, kiteeho akamanyiso.', asked_wa: '{from} owa makaug akakusaba kinu ha WhatsApp, {when}.', asked_king: '{from} owa makaug akakusaba kinu, {when}.', was_done: 'Kikakorwa?', yes: 'Ego, kyahoire', not_yet: 'Tikikahoire', share: 'Gabana na {name}', shared: 'Mukigabaine na {name}: arakikora nuwe arakiteeho akamanyiso', take: 'Nyowe ndakikora', theirs: 'Emirimo ya {name} etakahoire', done_week: 'Ebihoire wiiki enu', what_said: 'Bagambire ki?', what_happened: 'Kiki ekibaireho? (nosobora kukireka)', holding: 'Kiki ekirukukikyerereza? (nosobora kukireka)', must: 'Banza ohandiike eki bagambire.', save: 'Biika', cancel: 'Sazamu', read: 'Soma obukwenda', hide: 'Sereka obukwenda', none: 'Busaho ekisigaireho. Webale muno!', before: 'Otakatandikire, {name}', of: '{a} ha {b}', to_close: '{n} ebisigaireho', see_all: 'Rora byona', undo: 'Kigarreyo', said_not_yet: 'Tikikahoire, {when}', done_by: 'Kikozerwe {name}, {when}', days: 'Ebiro {n}', day: 'Ekiro 1', failed: 'Tikyabiikwa. Lengaho kandi.', later: 'Kingaho hati', hi: 'Obutumwa bwaitu nibukuhikaho ha WhatsApp obu oraabe ohandiikire makaug omu biro 7 ebihingwireho. Nitukusaba otutumire Hi.', send_hi: 'Tuma Hi', no_answer: "Tibakwasire esimu", do_today: "Ndakikora kiro kinu", need_help: "Nyetaaga obukoonyezi" },
    sm: { title: 'Emirimu okuva eri Phillip', sub: 'Phillip owa makaug yakusaba okukola bino ku WhatsApp. Buli ekiwoire kiteekeku akabonero.', asked_wa: '{from} owa makaug yakusaba kino ku WhatsApp, {when}.', asked_king: '{from} owa makaug yakusaba kino, {when}.', was_done: 'Kikoleibwa?', yes: 'Iye, kiwoire', not_yet: 'Kikaali', share: 'Gabana ni {name}', shared: 'Mukigabanire ni {name}: akikola niiye akiteekaku akabonero', take: 'Nze nja kukikola', theirs: 'Emirimu gya {name} egikaali', done_week: 'Ebiwoire wiiki eno', what_said: 'Bakobye ki?', what_happened: 'Kiki ekyabairewo? (osobola okukireka)', holding: 'Kiki ekikilwisa? (osobola okukireka)', must: 'Sooka owandiike kye bakobye.', save: 'Tereka', cancel: 'Sazaamu', read: 'Soma obubaka', hide: 'Kweka obubaka', none: 'Wazira kisigaire. Weebale inho!', before: 'Nga okaali kutandika, {name}', of: '{a} ku {b}', to_close: '{n} ebisigaire', see_all: 'Laba byonabyona', undo: 'Kiirye', said_not_yet: 'Kikaali, {when}', done_by: 'Kikoleibwa {name}, {when}', days: 'Ennaku {n}', day: 'Olunaku 1', failed: 'Tekiterekeibwa. Gezaaku nate.', later: 'Igalawo buti', hi: 'Obubaka bwaife bukutuukaku ku WhatsApp singa wawandiikira makaug mu naku 7 egibitire. Tukusaba otuwandiikire Hi.', send_hi: 'Wandiika Hi', no_answer: "Tibaakwaite esimu", do_today: "Nja kukikola leero", need_help: "Neetaaga obuyambi" },
    am: { title: 'ከፊሊፕ የተሰጡ ሥራዎች', sub: 'የmakaug ፊሊፕ እነዚህን እንዲሠሩ በWhatsApp ጠይቆዎታል። እያንዳንዱ ሲያልቅ ምልክት ያድርጉ።', asked_wa: 'የmakaug {from} ይህን በWhatsApp ጠይቆዎታል፣ {when}።', asked_king: 'የmakaug {from} ይህን ጠይቆዎታል፣ {when}።', was_done: 'ይህ ተሠርቷል?', yes: 'አዎ፣ ተጠናቋል', not_yet: 'ገና ነው', share: 'ከ{name} ጋር ያጋሩ', shared: 'ከ{name} ጋር ተጋርቷል፦ የሠራው ሰው ምልክት ያደርጋል', take: 'እኔ እሠራዋለሁ', theirs: 'የ{name} ያልተጠናቀቁ ሥራዎች', done_week: 'በዚህ ሳምንት የተጠናቀቁ', what_said: 'ምን አሉ?', what_happened: 'ምን ሆነ? (ባዶ መተው ይችላሉ)', holding: 'ምን አዘገየው? (ባዶ መተው ይችላሉ)', must: 'መጀመሪያ ያሉትን ይጻፉ።', save: 'አስቀምጥ', cancel: 'ሰርዝ', read: 'መልዕክቱን ያንብቡ', hide: 'መልዕክቱን ደብቅ', none: 'የቀረ ሥራ የለም። በጣም ጥሩ!', before: 'ከመጀመርዎ በፊት፣ {name}', of: '{a} ከ{b}', to_close: '{n} የቀሩ', see_all: 'ሁሉንም ይመልከቱ', undo: 'መልስ', said_not_yet: 'ገና ነው፣ {when}', done_by: 'በ{name} ተሠርቷል፣ {when}', days: '{n} ቀናት', day: '1 ቀን', failed: 'አልተቀመጠም። እባክዎ እንደገና ይሞክሩ።', later: 'ለአሁን ዝጋ', hi: 'መልዕክቶቻችን በWhatsApp የሚደርሱዎት ባለፉት 7 ቀናት ውስጥ ለmakaug ከጻፉ ብቻ ነው። እባክዎ Hi ብለው ይላኩልን።', send_hi: 'Hi ላክ', no_answer: "ስልክ አላነሱም", do_today: "ዛሬ እሠራዋለሁ", need_help: "እርዳታ እፈልጋለሁ" },
    ar: { title: 'مهام من فيليب', sub: 'طلب منك فيليب من makaug القيام بهذه على واتساب. ضع علامة على كل مهمة عند إنجازها.', asked_wa: 'طلب منك {from} من makaug هذا على واتساب، {when}.', asked_king: 'طلب منك {from} من makaug هذا، {when}.', was_done: 'هل تم ذلك؟', yes: 'نعم، تم', not_yet: 'ليس بعد', share: 'شاركها مع {name}', shared: 'مشتركة مع {name}: من ينجزها يضع العلامة', take: 'سأقوم بها', theirs: 'مهام {name} المفتوحة', done_week: 'أُنجزت هذا الأسبوع', what_said: 'ماذا قالوا؟', what_happened: 'ماذا حدث؟ (يمكن تركه فارغًا)', holding: 'ما الذي يؤخرها؟ (يمكن تركه فارغًا)', must: 'اكتب أولًا ما قالوه.', save: 'حفظ', cancel: 'إلغاء', read: 'اقرأ الرسالة', hide: 'إخفاء الرسالة', none: 'لا شيء متبقٍ. أحسنت!', before: 'قبل أن تبدأ، {name}', of: '{a} من {b}', to_close: '{n} متبقية', see_all: 'عرض الكل', undo: 'تراجع', said_not_yet: 'ليس بعد، {when}', done_by: 'أنجزها {name}، {when}', days: '{n} أيام', day: 'يوم واحد', failed: 'لم يتم الحفظ. حاول مرة أخرى.', later: 'أغلق مؤقتًا', hi: 'تصلك رسائلنا على واتساب فقط إذا كتبت إلى makaug خلال آخر 7 أيام. من فضلك أرسل لنا Hi.', send_hi: 'أرسل Hi', no_answer: "لم يردوا على الهاتف", do_today: "سأقوم بها اليوم", need_help: "أحتاج إلى مساعدة" }
  };
  function lang() { var l = 'en'; try { l = String(window.currentLang || localStorage.getItem('makaug_lang') || 'en'); } catch (x) { l = 'en'; } return W[l] ? l : 'en'; }
  function t(key, more) {
    var text = (W[lang()] || W.en)[key] || W.en[key] || key;
    return text.replace(/\{(\w+)\}/g, function (whole, name) { return more && more[name] != null ? String(more[name]) : whole; });
  }
  function when(at) {
    var tag = { sw: 'sw', am: 'am', ar: 'ar' }[lang()] || 'en-GB';
    try { return new Date(at).toLocaleString(tag, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }); } catch (x) { return ''; }
  }
  function linked(text) {
    return esc(text).replace(/(https?:\/\/[^\s<]+|makaug\.com\/[^\s<]+)/g, function (url) {
      var clean = url.replace(/[.,;:!?)]+$/, '');
      return '<a href="' + (/^https?:/.test(clean) ? clean : 'https://' + clean) + '" target="_blank" rel="noopener" style="color:#15603f;font-weight:700">' + clean + '</a>' + url.slice(clean.length);
    });
  }
  function named(list) { return (list || []).map(function (p) { return p.name; }).join(', '); }
  function data() { return S.data || { team: [], mine: [], others: [], done: [], counts: { mine: 0, ask_now: 0 } }; }
  function find(id) { var d = data(); return d.mine.concat(d.others, d.done).filter(function (j) { return j.id === id; })[0] || null; }

  // ------------------------------------------------------------- one job ----
  function phoneLine(job) {
    if (!job.has_phone || !D.phoneEye) return '';
    var tail = (String(job.title).match(/…(\d{3})/) || [])[1] || '';
    return '<div style="font-size:13px;margin-top:4px">📞 <span data-sd-phone-text>•••' + esc(tail) + '</span>' + D.phoneEye('job', job.id) + '</div>';
  }
  function formFor(job) {
    if (!S.form || S.form.id !== job.id) return '';
    var done = S.form.done;
    var label = done ? t(job.needs_answer ? 'what_said' : 'what_happened') : t('holding');
    return '<div data-sj-form style="margin-top:8px;padding:10px;border-radius:12px;background:#fff;border:1px solid #cbd5e1">'
      // One tap is enough for "not yet". King reads the English, whatever language the desk is in.
      + (done ? '' : '<div data-sj-quick-row style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">' + ['no_answer', 'do_today', 'need_help'].map(function (k) { return '<button type="button" class="sd-btn ghost" data-sj-quick="' + k + '">' + esc(t(k)) + '</button>'; }).join('') + '</div>')
      + '<label style="font-size:13px;font-weight:800;display:block">' + esc(label)
      + '<textarea data-sj-text rows="2" maxlength="1500" style="width:100%;margin-top:4px;padding:8px;border:1px solid #cbd5e1;border-radius:10px;font:inherit;font-size:14px">' + esc(S.text[job.id] || '') + '</textarea></label>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" class="sd-btn" data-sj-save>' + esc(done ? '✓ ' + t('yes') : t('save')) + '</button><button type="button" class="sd-btn ghost" data-sj-cancel>' + esc(t('cancel')) + '</button></div>'
      + (S.err[job.id] ? '<p data-sj-err role="alert" style="color:#991b1b;font-size:13px;font-weight:700;margin:6px 0 0">' + esc(S.err[job.id]) + '</p>' : '') + '</div>';
  }
  function jobHtml(job, mode) {
    var others = (job.people || []).filter(function (p) { return p.key !== data().me; });
    var shareWith = (data().team || []).filter(function (p) { return !(job.people || []).some(function (x) { return x.key === p.key; }); });
    var chips = (job.status === 'open' && job.days_open > 0 ? '<span class="sd-chip" style="background:' + (job.days_open > 1 ? '#fee2e2;color:#991b1b' : '#fef3c7;color:#92400e') + '">' + esc(job.days_open === 1 ? t('day') : t('days', { n: job.days_open })) + '</span>' : '');
    var body = '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:15px">' + esc(job.title) + '</b>' + chips + '</div>'
      + (job.detail ? '<div style="white-space:pre-line;margin-top:4px;font-size:14px;line-height:1.45">' + linked(job.detail) + '</div>' : '')
      + (job.ask && job.status === 'open' ? '<div style="margin-top:4px;font-size:13px;color:#334155;font-style:italic">' + linked(job.ask) + '</div>' : '');
    if (mode === 'done') {
      return '<li data-sj-job="' + esc(job.id) + '" data-sj-done style="padding:10px 0;border-bottom:1px solid #e2e8f0"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span aria-hidden="true">✅</span><b>' + esc(job.title) + '</b></div>'
        + '<div class="sd-muted" style="font-size:12px">' + esc(t('done_by', { name: job.done.by, when: when(job.done.at) })) + (job.done.by_me && Date.now() - new Date(job.done.at).getTime() < 864e5 ? ' · <button type="button" data-sj-undo style="background:none;border:0;padding:0;color:#15603f;font-weight:800;text-decoration:underline;cursor:pointer;font-size:12px">' + esc(t('undo')) + '</button>' : '') + '</div>'
        + (job.done.answer ? '<div style="white-space:pre-line;font-size:13px;margin-top:2px">“' + linked(job.done.answer) + '”</div>' : '') + '</li>';
    }
    body += phoneLine(job)
      + '<div class="sd-muted" style="font-size:12px;margin-top:6px">' + esc(t(job.via === 'king' ? 'asked_king' : 'asked_wa', { from: job.from, when: when(job.briefed_at) })) + '</div>'
      + (job.not_yet ? '<div class="sd-muted" style="font-size:12px">⏳ ' + esc(t('said_not_yet', { when: when(job.not_yet.at) })) + (job.not_yet.note ? ': “' + esc(job.not_yet.note) + '”' : '') + '</div>' : '');
    if (mode === 'theirs') {
      return '<li data-sj-job="' + esc(job.id) + '" style="padding:10px 0;border-bottom:1px solid #e2e8f0">' + body + '<div style="margin-top:8px"><button type="button" class="sd-btn ghost" data-sj-take>🙋 ' + esc(t('take')) + '</button></div></li>';
    }
    var open = S.open[job.id];
    return '<li data-sj-job="' + esc(job.id) + '" style="padding:12px 0' + (mode === 'ask' ? '' : ';border-bottom:1px solid #e2e8f0') + '">' + body
      + (others.length ? '<div style="font-size:12px;font-weight:700;color:#075985;margin-top:4px">👥 ' + esc(t('shared', { name: named(others) })) + '</div>' : '')
      + (S.form && S.form.id === job.id ? '' : '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px"><b style="font-size:14px">' + esc(t('was_done')) + '</b>'
        + '<button type="button" class="sd-btn" data-sj-yes>✓ ' + esc(t('yes')) + '</button><button type="button" class="sd-btn ghost" data-sj-no>' + esc(t('not_yet')) + '</button>'
        + shareWith.map(function (p) { return '<button type="button" class="sd-btn ghost" data-sj-share="' + esc(p.key) + '">👥 ' + esc(t('share', { name: p.name })) + '</button>'; }).join('')
        + (job.message ? '<button type="button" data-sj-read style="background:none;border:0;padding:4px;color:#15603f;font-weight:800;text-decoration:underline;cursor:pointer;font-size:13px">' + esc(t(open ? 'hide' : 'read')) + '</button>' : '') + '</div>')
      + formFor(job)
      + (S.err[job.id] && !(S.form && S.form.id === job.id) ? '<p data-sj-err role="alert" style="color:#991b1b;font-size:13px;font-weight:700;margin:6px 0 0">' + esc(S.err[job.id]) + '</p>' : '')
      + (open && job.message ? '<div data-sj-message style="white-space:pre-line;margin-top:8px;padding:10px;border-radius:12px;background:#f0fdf4;border:1px solid #bbf7d0;font-size:13px">' + linked(job.message) + '</div>' : '') + '</li>';
  }

  // ------------------------------------------------- dashboard and board ----
  var LIST = 'list-style:none;padding:0;margin:6px 0 0';
  /** A few days before our WhatsApp messages stop reaching them: one tap writes "Hi makaug" and opens seven more days. */
  function hiLine() {
    var hi = data().say_hi; if (!hi || !/^https:\/\/wa\.me\//.test(String(hi.link || ''))) return '';
    return '<div data-sj-hi style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px;padding:10px;border-radius:12px;background:#f0fdf4;border:1px solid #86efac;font-size:13px"><span style="flex:1 1 220px">📱 ' + esc(t('hi')) + '</span><a class="sd-btn" style="text-decoration:none" href="' + esc(hi.link) + '" target="_blank" rel="noopener">👋 ' + esc(t('send_hi')) + '</a></div>';
  }
  function homeCard() {
    var d = S.data; if (!d || !d.mine) return '';
    if (!d.mine.length) { var hi = hiLine(); return hi ? '<div class="sd-card" style="margin-top:12px">' + hi + '</div>' : ''; }
    var shown = d.mine.slice(0, 4);
    return '<div class="sd-card" data-sj-home style="margin-top:12px;border:2px solid #b45309;background:#fffbeb">'
      + '<div class="sd-row" style="gap:10px;flex-wrap:wrap"><h3 style="margin:0;color:#92400e">📌 ' + esc(t('title')) + '</h3><span class="sd-chip" style="background:#b45309;color:#fff;font-weight:800">' + esc(t('to_close', { n: d.mine.length })) + '</span></div>'
      + '<p class="sd-muted" style="margin:4px 0 0;font-size:13px">' + esc(t('sub')) + '</p>' + hiLine()
      + '<ul class="sd-list" style="' + LIST + '">' + shown.map(function (j) { return jobHtml(j, 'mine'); }).join('') + '</ul>'
      + (d.mine.length > shown.length || d.others.length ? '<button type="button" class="sd-btn ghost" style="margin-top:10px" data-sj-all>' + esc(t('see_all')) + (d.mine.length > shown.length ? ' (' + d.mine.length + ')' : '') + '</button>' : '') + '</div>';
  }
  function boardSection() {
    var d = S.data; if (!d || d.king_view) return '';
    var byPerson = (d.team || []).map(function (p) { return { p: p, jobs: d.others.filter(function (j) { return j.people.some(function (x) { return x.key === p.key; }); }) }; }).filter(function (g) { return g.jobs.length; });
    return '<div class="sd-card" data-sj-board style="margin-top:12px;border:2px solid #b45309;background:#fffbeb">'
      + '<div class="sd-row" style="gap:10px;flex-wrap:wrap"><h3 style="margin:0;color:#92400e">📌 ' + esc(t('title')) + '</h3>' + (d.mine.length ? '<span class="sd-chip" style="background:#b45309;color:#fff;font-weight:800">' + esc(t('to_close', { n: d.mine.length })) + '</span>' : '') + '</div>'
      + '<p class="sd-muted" style="margin:4px 0 0;font-size:13px">' + esc(t('sub')) + '</p>' + hiLine()
      + (d.mine.length ? '<ul class="sd-list" style="' + LIST + '">' + d.mine.map(function (j) { return jobHtml(j, 'mine'); }).join('') + '</ul>' : '<p data-sj-none style="font-weight:800;color:#166534;margin:10px 0 0">✅ ' + esc(t('none')) + '</p>')
      + byPerson.map(function (g) { return '<details data-sj-theirs="' + esc(g.p.key) + '" style="margin-top:12px"><summary style="cursor:pointer;font-weight:800">👥 ' + esc(t('theirs', { name: g.p.name })) + ' (' + g.jobs.length + ')</summary><ul class="sd-list" style="' + LIST + '">' + g.jobs.map(function (j) { return jobHtml(j, 'theirs'); }).join('') + '</ul></details>'; }).join('')
      + (d.done.length ? '<details data-sj-closed style="margin-top:12px"><summary style="cursor:pointer;font-weight:800">✅ ' + esc(t('done_week')) + ' (' + d.done.length + ')</summary><ul class="sd-list" style="' + LIST + '">' + d.done.map(function (j) { return jobHtml(j, 'done'); }).join('') + '</ul></details>' : '') + '</div>';
  }

  // --------------------------------------------------------- what is tapped ----
  function changed(d) { if (d) { S.data = d; S.at = Date.now(); } if (S.asking) drawAsk(); if (D.onChange) D.onChange(); }
  /** What our server said, or plain words when the line is down ("Failed to fetch"). */
  function said(e) { var m = String((e && e.message) || ''); return !m || /fetch|network|load failed|abort/i.test(m) ? t('failed') : m; }
  function send(path, body, id) {
    if (S.busy) return Promise.resolve(false);
    S.busy = id; delete S.err[id];
    return D.api(path, { method: 'POST', body: body || {} }).then(function (d) { S.busy = ''; S.failed = ''; changed(d); return true; }, function (e) { S.busy = ''; S.failed = id; S.err[id] = said(e); changed(); return false; });
  }
  function bind(host) {
    if (!host) return;
    qa('[data-sj-job]', host).forEach(function (li) {
      var id = li.getAttribute('data-sj-job');
      var on = function (sel, fn) { var b = q(sel, li); if (b) b.onclick = fn; };
      var box = q('[data-sj-text]', li); if (box) { box.oninput = function () { S.text[id] = box.value; }; }
      on('[data-sj-yes]', function () { S.form = { id: id, done: true }; S.text[id] = ''; delete S.err[id]; changed(); focusForm(id); });
      on('[data-sj-no]', function () { S.form = { id: id, done: false }; S.text[id] = ''; delete S.err[id]; changed(); focusForm(id); });
      on('[data-sj-cancel]', function () { S.form = null; delete S.err[id]; changed(); });
      qa('[data-sj-quick]', li).forEach(function (b) { b.onclick = function () { S.text[id] = W.en[b.getAttribute('data-sj-quick')]; var save = q('[data-sj-save]', li); if (save) save.click(); }; });
      on('[data-sj-save]', function () {
        var job = find(id); var done = S.form && S.form.done; var text = String(S.text[id] || '').trim();
        if (done && job && job.needs_answer && text.length < 2) { S.err[id] = t('must'); changed(); focusForm(id); return; }
        send('/desk/jobs/' + id + '/answer', { done: Boolean(done), text: text }, id).then(function (ok) {
          if (!ok) return;
          S.form = null; delete S.text[id];
          // A closed one has left the list by itself; one answered "not yet" is still at its front.
          if (S.asking && S.list[0] === id) nextAsk(); else changed();
        });
      });
      qa('[data-sj-share]', li).forEach(function (b) { b.onclick = function () { send('/desk/jobs/' + id + '/share', { with: b.getAttribute('data-sj-share') }, id).then(function (ok) { if (ok && S.asking && S.list[0] === id) nextAsk(); }); }; });
      on('[data-sj-take]', function () { send('/desk/jobs/' + id + '/take', {}, id); });
      on('[data-sj-undo]', function () { send('/desk/jobs/' + id + '/reopen', {}, id); });
      on('[data-sj-read]', function () { S.open[id] = !S.open[id]; changed(); });
    });
    qa('[data-sj-all]', host).forEach(function (b) { b.onclick = function () { if (D.go) D.go('blackboard'); }; });
    if (D.bindPhoneEyes) D.bindPhoneEyes(host);
  }
  function focusForm(id) { setTimeout(function () { var root = S.asking ? q('#sj-ask') : document; var el = root && q('[data-sj-job="' + id + '"] [data-sj-text]', root); if (el && el.focus) el.focus(); }, 30); }

  // ------------------------------------------------ "Before you start" ------
  function kampalaDay() { return new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); }
  function askDayKey() { return 'sj-asked-' + (data().me || ''); }
  function askedToday() { if (S.askedDay === kampalaDay()) return true; try { return sessionStorage.getItem(askDayKey()) === kampalaDay(); } catch (x) { return false; } }
  /** Once a day, the first time they open the desk: every job that is due a word, one at a time. Never over a call. */
  function maybeAsk(name) {
    var d = S.data; if (!d || S.asking || askedToday()) return false;
    S.list = (d.mine || []).filter(function (j) { return j.ask_now; }).map(function (j) { return j.id; });
    if (!S.list.length) return false;
    S.asking = true; S.name = name || ''; S.total = S.list.length; drawAsk();
    return true;
  }
  function nextAsk() {
    S.list = S.list.slice(1); S.form = null;
    if (!S.list.length) { closeAsk(); return; }
    drawAsk();
  }
  /** later: it could not be saved, so the next visit asks again. */
  function closeAsk(later) {
    S.asking = false; S.form = null; S.askedDay = kampalaDay();
    if (!later) try { sessionStorage.setItem(askDayKey(), kampalaDay()); } catch (x) { /* private mode: asked again on the next visit */ }
    var el = q('#sj-ask'); if (el) el.remove();
    if (D.onChange) D.onChange();
  }
  function drawAsk() {
    // Closed meanwhile by the other person: on to the next one.
    while (S.list.length && !(data().mine || []).some(function (j) { return j.id === S.list[0] && j.status === 'open'; })) S.list = S.list.slice(1);
    if (!S.list.length) { closeAsk(); return; }
    var job = find(S.list[0]);
    var el = q('#sj-ask');
    if (!el) { el = document.createElement('div'); el.id = 'sj-ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'sj-ask-title'); el.setAttribute('style', 'position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.6);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:6vh 14px 30px;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif'); document.body.appendChild(el); }
    el.innerHTML = '<div class="sd-card" style="max-width:600px;width:100%;background:#fffbeb;border:2px solid #b45309;color:#0f172a" ' + (lang() === 'ar' ? 'dir="rtl"' : '') + '>'
      + '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><h2 id="sj-ask-title" style="margin:0;font-size:20px;font-weight:900;color:#92400e">📌 ' + esc(t('before', { name: S.name || '' }).replace(/[,،፣]\s*$/, '')) + '</h2><span class="sd-chip" style="background:#b45309;color:#fff;font-weight:800;white-space:nowrap;flex:0 0 auto">' + esc(t('of', { a: S.total - S.list.length + 1, b: S.total })) + '</span></div>'
      + '<ul style="' + LIST + '">' + jobHtml(job, 'ask') + '</ul>'
      // Nobody is kept from their work by a line that is down: it is on the dashboard, and asked again next time.
      + (S.err[job.id] && S.failed === job.id ? '<button type="button" class="sd-btn ghost" data-sj-later style="margin-top:6px">' + esc(t('later')) + '</button>' : '') + '</div>';
    bind(el);
    var later = q('[data-sj-later]', el); if (later) later.onclick = function () { closeAsk(true); };
  }

  function load() {
    if (!D.api) return Promise.resolve(null);
    return D.api('/desk/jobs').then(function (d) { S.data = d; S.at = Date.now(); if (S.asking) { if (!S.form) drawAsk(); } if (D.onChange && !S.form) D.onChange(); return d; }, function () { return null; });
  }
  function init(deps) { Object.keys(deps || {}).forEach(function (k) { D[k] = deps[k]; }); return load(); }
  window.makaugJobs = { init: init, load: load, homeCard: homeCard, boardSection: boardSection, bind: bind, maybeAsk: maybeAsk, typing: function () { return Boolean(S.form); }, state: S, words: W };
})();
