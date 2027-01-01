(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MakaugMobileShuffle = factory();
    if (root.MakaugMobileShuffle.isMobileViewport() && typeof root.dispatchEvent === "function" && typeof root.Event === "function") {
      root.dispatchEvent(new root.Event("makaug:mobile-shuffle-ready"));
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MOBILE_BREAKPOINT_PX = 768;
  const SWIPE_THRESHOLD_PX = 72;
  const SESSION_KEY = "makaug_shuffle_session_v1";
  const MODE_KEY = "makaug_shuffle_view_mode_v1";
  const SEEN_VIEWS_KEY = "makaug_shuffle_seen_views_v1";
  const PROPERTY_CATEGORIES = new Set(["sale", "rent", "students", "commercial", "land", "ai-search", "discover", "saved", "featured", "short-term", "off-plan"]);

  const SHUFFLE_I18N = {
    en: {
      shuffle: "Shuffle",
      list: "List",
      skip: "Skip",
      details: "Details",
      swipeHint: "Swipe left to skip · right for details",
      stampSkip: "SKIP",
      stampDetails: "DETAILS",
      cardOf: "{current} of {total}",
      foundOnline: "Found Online",
      registeredAgent: "MakaUG Registered Agent",
      directOwner: "Direct Owner",
      bookOrProfile: "Book / Profile",
      viewsOne: "1 view",
      viewsMany: "{n} views",
      engagementsOne: "1 interaction",
      engagementsMany: "{n} interactions",
      backToShuffle: "Back to Shuffle",
      backToShuffleProgress: "Back to Shuffle ({current}/{total})",
      backToShufflePrompt: "Done checking this listing? Jump right back into your Shuffle deck.",
      endTitleProperties: "You've seen all {total} properties here",
      endSubtitleProperties: "Try a recommended area nearby, adjust your filters, or shuffle this list again.",
      recommendedAreas: "Recommended areas to explore",
      shuffleAgain: "Shuffle again",
      adjustFilters: "Adjust filters",
      viewAsList: "View as list",
      undo: "Previous",
      openDetails: "View full details",
      playVideo: "Play video",
      fullscreen: "Full screen",
      closeFullscreen: "Close",
      photoOf: "{current} / {total}",
      makaugHelp: "MakaUG Help",
      whatsappListing: "WhatsApp listing",
      swipeLeftShort: "Skip",
      swipeRightShort: "Details",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Need MakaUG help? Chat on WhatsApp",
      videoBadge: "Video"
    },
    lg: {
      shuffle: "Shuffle",
      list: "Olukalala",
      skip: "Buuka",
      details: "Ebisingawo",
      swipeHint: "Sika ku kkono okubuuka · ku ddyo okulaba ebisingawo",
      stampSkip: "BUUKA",
      stampDetails: "EBISINGAWO",
      cardOf: "{current} ku {total}",
      foundOnline: "Byazuulibwa ku Yintaneeti",
      registeredAgent: "Agennti Omuwandiise ku MakaUG",
      directOwner: "Nnannyini butereevu",
      bookOrProfile: "Bookinga / Ebimukwatako",
      viewsOne: "okulabibwa 1",
      viewsMany: "okulabibwa {n}",
      engagementsOne: "enkolagana 1",
      engagementsMany: "enkolagana {n}",
      backToShuffle: "Ddayo ku Shuffle",
      backToShuffleProgress: "Ddayo ku Shuffle ({current}/{total})",
      backToShufflePrompt: "Omaze okulaba ekintu kino? Ddayo butereevu ku Shuffle.",
      endTitleProperties: "Omaze okulaba ebintu byonna {total} wano",
      endSubtitleProperties: "Gezaako ekitundu ekirala ekiriraanye, kyusa obusengejja, oba ddamu okushuffle.",
      recommendedAreas: "Ebitundu ebirala ebirungi okunoonya",
      shuffleAgain: "Ddamu okushuffle",
      adjustFilters: "Kyusa obusengejja",
      viewAsList: "Laba ng'olukalala",
      undo: "Ekyayise",
      openDetails: "Laba ebisingawo byonna",
      playVideo: "Laba vidiyo",
      fullscreen: "Sikulini yonna",
      closeFullscreen: "Ggalawo",
      photoOf: "{current} / {total}",
      makaugHelp: "Obuyambi bwa MakaUG",
      whatsappListing: "WhatsApp ennyumba eno",
      swipeLeftShort: "Buuka",
      swipeRightShort: "Ebisingawo",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Weetaaga obuyambi bwa MakaUG? Kuba WhatsApp",
      videoBadge: "Vidiyo"
    },
    sw: {
      shuffle: "Shuffle",
      list: "Orodha",
      skip: "Ruka",
      details: "Maelezo",
      swipeHint: "Telezesha kushoto kuruka · kulia kwa maelezo",
      stampSkip: "RUKA",
      stampDetails: "MAELEZO",
      cardOf: "{current} kati ya {total}",
      foundOnline: "Imepatikana Mtandaoni",
      registeredAgent: "Wakala Aliyesajiliwa MakaUG",
      directOwner: "Mmiliki Moja kwa Moja",
      bookOrProfile: "Weka Miadi / Wasifu",
      viewsOne: "mtazamo 1",
      viewsMany: "mitazamo {n}",
      engagementsOne: "mwingiliano 1",
      engagementsMany: "miingiliano {n}",
      backToShuffle: "Rudi kwenye Shuffle",
      backToShuffleProgress: "Rudi kwenye Shuffle ({current}/{total})",
      backToShufflePrompt: "Umemaliza kutazama mali hii? Rudi moja kwa moja kwenye Shuffle.",
      endTitleProperties: "Umetazama mali zote {total} hapa",
      endSubtitleProperties: "Jaribu eneo lingine la karibu, rekebisha vichujio, au anza Shuffle tena.",
      recommendedAreas: "Maeneo yanayopendekezwa",
      shuffleAgain: "Anza Shuffle tena",
      adjustFilters: "Rekebisha vichujio",
      viewAsList: "Tazama kama orodha",
      undo: "Iliyopita",
      openDetails: "Tazama maelezo kamili",
      playVideo: "Cheza video",
      fullscreen: "Skrini nzima",
      closeFullscreen: "Funga",
      photoOf: "{current} / {total}",
      makaugHelp: "Msaada wa MakaUG",
      whatsappListing: "WhatsApp tangazo hili",
      swipeLeftShort: "Ruka",
      swipeRightShort: "Maelezo",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Unahitaji msaada wa MakaUG? Tuma WhatsApp",
      videoBadge: "Video"
    },
    ac: {
      shuffle: "Shuffle",
      list: "Nying",
      skip: "Kal",
      details: "Lok matut",
      swipeHint: "Ywayi tung cam me kalo · tung lacuc me neno lok matut",
      stampSkip: "KAL",
      stampDetails: "LOK MATUT",
      cardOf: "{current} i kin {total}",
      foundOnline: "Kinongo i Intanet",
      registeredAgent: "Agent ma Ocone i MakaUG",
      directOwner: "Won jami atir",
      bookOrProfile: "Buk / Lok ikome",
      viewsOne: "neno 1",
      viewsMany: "neno {n}",
      engagementsOne: "tic 1",
      engagementsMany: "tic {n}",
      backToShuffle: "Dok cen i Shuffle",
      backToShuffleProgress: "Dok cen i Shuffle ({current}/{total})",
      backToShufflePrompt: "Ityeko neno jami man? Dok cen i Shuffle ka ma iweko iye.",
      endTitleProperties: "Ineno jami ducu {total} kany",
      endSubtitleProperties: "Tem kabedo mukene ma cok, lok yero, onyo cak Shuffle odoco.",
      recommendedAreas: "Kabedo mukene mabeco me yeny",
      shuffleAgain: "Shuffle odoco",
      adjustFilters: "Lok yero",
      viewAsList: "Nen calo nying",
      undo: "Mukwongo",
      openDetails: "Nen lok matut ducu",
      playVideo: "Nen vidio",
      fullscreen: "Skrin ducu",
      closeFullscreen: "Lor",
      photoOf: "{current} / {total}",
      makaugHelp: "Kony pa MakaUG",
      whatsappListing: "WhatsApp ot man",
      swipeLeftShort: "Kal",
      swipeRightShort: "Lok mapol",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Imito kony pa MakaUG? Coo WhatsApp",
      videoBadge: "Vidio"
    },
    ny: {
      shuffle: "Shuffle",
      list: "Orukarara",
      skip: "Raba",
      details: "Ebirikukiraho",
      swipeHint: "Kurura bumosho okuraba · buryo okureeba ebirikukiraho",
      stampSkip: "RABA",
      stampDetails: "EBIRIKUKIRAHO",
      cardOf: "{current} ahari {total}",
      foundOnline: "Byabonekirwe aha Intaneeti",
      registeredAgent: "Agent Owandiikire aha MakaUG",
      directOwner: "Mukama waabyo butereevu",
      bookOrProfile: "Bookinga / Ebirikumukwataho",
      viewsOne: "okureebwa 1",
      viewsMany: "okureebwa {n}",
      engagementsOne: "enkoragana 1",
      engagementsMany: "enkoragana {n}",
      backToShuffle: "Garuka aha Shuffle",
      backToShuffleProgress: "Garuka aha Shuffle ({current}/{total})",
      backToShufflePrompt: "Oherize kureeba ekintu eki? Garuka aha Shuffle.",
      endTitleProperties: "Oreebire ebintu byona {total} aha",
      endSubtitleProperties: "Gezaho ekicweka ekindi ekiri haihi, hindura obushunguzo, rundi garuka oshuffle.",
      recommendedAreas: "Ebicweka ebindi ebirungi okusherura",
      shuffleAgain: "Garuka oshuffle",
      adjustFilters: "Hindura obushunguzo",
      viewAsList: "Reeba nk'orukarara",
      undo: "Ekyahweire",
      openDetails: "Reeba ebirikukiraho byona",
      playVideo: "Reeba vidiyo",
      fullscreen: "Esikiriini yoona",
      closeFullscreen: "Kinga",
      photoOf: "{current} / {total}",
      makaugHelp: "Obuyambi bwa MakaUG",
      whatsappListing: "WhatsApp enju egi",
      swipeLeftShort: "Rabaaho",
      swipeRightShort: "Ebikwatiraine",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Noyenda obuyambi bwa MakaUG? Handiika WhatsApp",
      videoBadge: "Vidiyo"
    },
    // Rukiga, as in the site's menu (it was Kinyarwanda until 1 Jan 2027).
    rn: {
      shuffle: "Shuffle",
      list: "Orukarara",
      skip: "Raba",
      details: "Ebirikukiraho",
      swipeHint: "Kurura bumosho okuraba · buryo okureeba ebirikukiraho",
      stampSkip: "RABA",
      stampDetails: "EBIRIKUKIRAHO",
      cardOf: "{current} aha {total}",
      foundOnline: "Kizoirwe aha mutimbagano",
      registeredAgent: "Agenti Owaandikisiibwe aha MakaUG",
      directOwner: "Mukama waakyo butunu",
      bookOrProfile: "Teekaho eshaaha / Ebirikumukwataho",
      viewsOne: "okureebwa 1",
      viewsMany: "okureebwa {n}",
      engagementsOne: "enkoragana 1",
      engagementsMany: "enkoragana {n}",
      backToShuffle: "Garuka aha Shuffle",
      backToShuffleProgress: "Garuka aha Shuffle ({current}/{total})",
      backToShufflePrompt: "Waaheza kureeba ekintu eki? Garuka aha Shuffle.",
      endTitleProperties: "Waareeba ebintu byona {total} hanu",
      endSubtitleProperties: "Gezaho ahandi hantu hari haihi, hindura ebi orikushaka, nari ogarukye oshuffle.",
      recommendedAreas: "Ahandi harungi okushaka",
      shuffleAgain: "Garuka oshuffle",
      adjustFilters: "Hindura ebi orikushaka",
      viewAsList: "Reeba nk'orukarara",
      undo: "Ekyabanza",
      openDetails: "Reeba ebirikukiraho byona",
      playVideo: "Reeba vidiyo",
      fullscreen: "Esikiriini yoona",
      closeFullscreen: "Kinga",
      photoOf: "{current} / {total}",
      makaugHelp: "Obuhwezi bwa MakaUG",
      whatsappListing: "WhatsApp enju egi",
      swipeLeftShort: "Raba",
      swipeRightShort: "Ebirikukiraho",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Noyenda obuhwezi bwa MakaUG? Handiika aha WhatsApp",
      videoBadge: "Vidiyo"
    },
    // Lusoga, as in the site's menu (it was Somali until 1 Jan 2027).
    sm: {
      shuffle: "Shuffle",
      list: "Olukalala",
      skip: "Buuka",
      details: "Ebisingawo",
      swipeHint: "Sika ku kkono okubuuka · ku ddyo okulaba ebisingawo",
      stampSkip: "BUUKA",
      stampDetails: "EBISINGAWO",
      cardOf: "{current} ku {total}",
      foundOnline: "Kizuuliddwa ku mutimbagano",
      registeredAgent: "Agenti Omuwandiike ku MakaUG",
      directOwner: "Mukama waakyo butereevu",
      bookOrProfile: "Tegeka okukyala / Ebimukwataku",
      viewsOne: "okulabibwa 1",
      viewsMany: "okulabibwa {n}",
      engagementsOne: "enkolagana 1",
      engagementsMany: "enkolagana {n}",
      backToShuffle: "Irayo ku Shuffle",
      backToShuffleProgress: "Irayo ku Shuffle ({current}/{total})",
      backToShufflePrompt: "Omalire okulaba ekintu kino? Irayo ku Shuffle.",
      endTitleProperties: "Omalire okulaba ebintu byonna {total} wano",
      endSubtitleProperties: "Gezaaku ekitundu ekindi ekiri okumpi, kyusa by'onoonia, oba iramu oshuffle.",
      recommendedAreas: "Ebitundu ebindi ebisa okunoonia",
      shuffleAgain: "Iramu oshuffle",
      adjustFilters: "Kyusa by'onoonia",
      viewAsList: "Laba ng'olukalala",
      undo: "Ekyayitire",
      openDetails: "Laba ebisingawo byonna",
      playVideo: "Laba vidiyo",
      fullscreen: "Sikulini yonna",
      closeFullscreen: "Ggalawo",
      photoOf: "{current} / {total}",
      makaugHelp: "Obuyambi bwa MakaUG",
      whatsappListing: "WhatsApp enhumba eno",
      swipeLeftShort: "Buuka",
      swipeRightShort: "Ebisingawo",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Weetaaga obuyambi bwa MakaUG? Wandiika ku WhatsApp",
      videoBadge: "Vidiyo"
    },
    am: {
      shuffle: "Shuffle",
      list: "ዝርዝር",
      skip: "ዝለል",
      details: "ዝርዝር መረጃ",
      swipeHint: "ለመዝለል ወደ ግራ ያንሸራትቱ · ለዝርዝር ወደ ቀኝ",
      stampSkip: "ዝለል",
      stampDetails: "ዝርዝር",
      cardOf: "{current} ከ {total}",
      foundOnline: "በመስመር ላይ ተገኝቷል",
      registeredAgent: "የMakaUG የተመዘገበ ወኪል",
      directOwner: "ቀጥታ ባለቤት",
      bookOrProfile: "ቀጠሮ / መገለጫ",
      viewsOne: "1 እይታ",
      viewsMany: "{n} እይታዎች",
      engagementsOne: "1 መስተጋብር",
      engagementsMany: "{n} መስተጋብሮች",
      backToShuffle: "ወደ Shuffle ተመለስ",
      backToShuffleProgress: "ወደ Shuffle ተመለስ ({current}/{total})",
      backToShufflePrompt: "ይህን ንብረት አይተው ጨርሰዋል? ወደ Shuffle ይመለሱ።",
      endTitleProperties: "እዚህ ያሉትን ሁሉንም {total} ንብረቶች አይተዋል",
      endSubtitleProperties: "በአቅራቢያ ያለ ሌላ አካባቢ ይሞክሩ፣ ማጣሪያዎችን ያስተካክሉ ወይም እንደገና Shuffle ያድርጉ።",
      recommendedAreas: "የሚመከሩ አካባቢዎች",
      shuffleAgain: "እንደገና Shuffle",
      adjustFilters: "ማጣሪያዎችን ያስተካክሉ",
      viewAsList: "እንደ ዝርዝር ይመልከቱ",
      undo: "ቀዳሚ",
      openDetails: "ሙሉ ዝርዝር ይመልከቱ",
      playVideo: "ቪዲዮ አጫውት",
      fullscreen: "ሙሉ ማያ",
      closeFullscreen: "ዝጋ",
      photoOf: "{current} / {total}",
      makaugHelp: "የMakaUG እርዳታ",
      whatsappListing: "ይህን ንብረት በWhatsApp ያግኙ",
      swipeLeftShort: "ዝለል",
      swipeRightShort: "ዝርዝር",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "የMakaUG እርዳታ ይፈልጋሉ? በWhatsApp ይጻፉ",
      videoBadge: "ቪዲዮ"
    },
    ar: {
      shuffle: "تصفّح سريع",
      list: "قائمة",
      skip: "تخطّي",
      details: "التفاصيل",
      swipeHint: "اسحب يساراً للتخطّي · ويميناً للتفاصيل",
      stampSkip: "تخطّي",
      stampDetails: "التفاصيل",
      cardOf: "{current} من {total}",
      foundOnline: "وُجد عبر الإنترنت",
      registeredAgent: "وكيل مسجّل في MakaUG",
      directOwner: "المالك مباشرة",
      bookOrProfile: "حجز / الملف",
      viewsOne: "مشاهدة واحدة",
      viewsMany: "{n} مشاهدة",
      engagementsOne: "تفاعل واحد",
      engagementsMany: "{n} تفاعل",
      backToShuffle: "العودة إلى التصفّح السريع",
      backToShuffleProgress: "العودة إلى التصفّح السريع ({current}/{total})",
      backToShufflePrompt: "انتهيت من معاينة هذا العقار؟ ارجع مباشرة إلى بطاقات التصفّح.",
      endTitleProperties: "شاهدت جميع العقارات ({total}) هنا",
      endSubtitleProperties: "جرّب منطقة مقترحة قريبة، أو عدّل الفلاتر، أو ابدأ التصفّح السريع مجدداً.",
      recommendedAreas: "مناطق مقترحة للاستكشاف",
      shuffleAgain: "تصفّح مجدداً",
      adjustFilters: "تعديل الفلاتر",
      viewAsList: "عرض كقائمة",
      undo: "السابق",
      openDetails: "عرض كل التفاصيل",
      playVideo: "تشغيل الفيديو",
      fullscreen: "ملء الشاشة",
      closeFullscreen: "إغلاق",
      photoOf: "{current} / {total}",
      makaugHelp: "مساعدة MakaUG",
      whatsappListing: "واتساب هذا العقار",
      swipeLeftShort: "تخطي",
      swipeRightShort: "التفاصيل",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "تحتاج مساعدة MakaUG؟ راسلنا على واتساب",
      videoBadge: "فيديو"
    }
  };

  function getActiveLang() {
    if (typeof window !== "undefined") {
      const htmlLang = String(document.documentElement?.getAttribute("lang") || "").toLowerCase().split("-")[0];
      if (SHUFFLE_I18N[htmlLang]) return htmlLang;
      if (typeof window.currentLang === "string" && SHUFFLE_I18N[window.currentLang]) return window.currentLang;
    }
    return "en";
  }

  function isRtlLang(lang) {
    return String(lang || getActiveLang()).toLowerCase() === "ar";
  }

  function t(key, vars, langOverride) {
    const lang = langOverride && SHUFFLE_I18N[langOverride] ? langOverride : getActiveLang();
    const dict = SHUFFLE_I18N[lang] || SHUFFLE_I18N.en;
    let text = dict[key] || SHUFFLE_I18N.en[key] || key;
    if (vars && typeof vars === "object") {
      Object.keys(vars).forEach((k) => {
        text = text.replace(new RegExp("\{" + k + "\}", "g"), String(vars[k]));
      });
    }
    return text;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isMobileViewport(widthOverride) {
    if (typeof widthOverride === "number") return widthOverride <= MOBILE_BREAKPOINT_PX;
    if (typeof window === "undefined") return false;
    if (Number(window.innerWidth || 0) <= MOBILE_BREAKPOINT_PX) return true;
    // A card flying off-screen can temporarily widen the mobile visual layout.
    // The document's client width still reflects the phone's actual viewport.
    if (typeof document !== "undefined" && document.body?.classList?.contains("mk-shuffle-active")) {
      const clientWidth = Number(document.documentElement?.clientWidth || 0);
      return clientWidth > 0 && clientWidth <= MOBILE_BREAKPOINT_PX;
    }
    return false;
  }

  function safeSessionStorage() {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) return window.sessionStorage;
    } catch (_) {}
    return null;
  }

  function getShuffleSessionId() {
    const storage = safeSessionStorage();
    const key = "makaug_shuffle_client_sid";
    if (storage) {
      let existing = storage.getItem(key);
      if (existing) return existing;
      existing = "shf_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
      try { storage.setItem(key, existing); } catch (_) {}
      return existing;
    }
    return "shf_mem";
  }

  function getViewMode(scope) {
    const storage = safeSessionStorage();
    if (!storage) return "shuffle";
    try {
      const parsed = JSON.parse(storage.getItem(MODE_KEY) || "{}");
      const v = parsed[scope || "default"];
      return v === "list" ? "list" : "shuffle";
    } catch (_) {
      return "shuffle";
    }
  }

  function setViewMode(scope, mode) {
    const next = mode === "list" ? "list" : "shuffle";
    const storage = safeSessionStorage();
    if (storage) {
      try {
        const parsed = JSON.parse(storage.getItem(MODE_KEY) || "{}");
        parsed[scope || "default"] = next;
        storage.setItem(MODE_KEY, JSON.stringify(parsed));
      } catch (_) {}
    }
    return next;
  }

  function loadShuffleSession() {
    const storage = safeSessionStorage();
    if (!storage) return null;
    try {
      const raw = storage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      // Discard sessions saved by the retired agent deck and Discover agent deck.
      const legacyDiscoverAgent = parsed.scope === "discover" && (
        (parsed.discover && parsed.discover.chipId === "broker") ||
        /^\/agents?\//.test(String(parsed.customDetailPath || ""))
      );
      if (parsed.kind === "agent" || parsed.scope === "brokers" || legacyDiscoverAgent) {
        storage.removeItem(SESSION_KEY);
        return null;
      }
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function saveShuffleSession(session) {
    const storage = safeSessionStorage();
    if (!storage) return;
    try {
      if (!session) {
        storage.removeItem(SESSION_KEY);
      } else {
        storage.setItem(SESSION_KEY, JSON.stringify(session));
      }
    } catch (_) {}
  }

  function clearShuffleSession() {
    saveShuffleSession(null);
  }

  // Dedupe views per card per browser shuffle session
  const seenMemory = { property: new Set(), agent: new Set() };

  function loadSeenSet(kind) {
    const set = seenMemory[kind] || new Set();
    const storage = safeSessionStorage();
    if (storage) {
      try {
        const raw = JSON.parse(storage.getItem(SEEN_VIEWS_KEY) || "{}");
        const arr = Array.isArray(raw[kind]) ? raw[kind] : [];
        arr.forEach((id) => set.add(String(id)));
      } catch (_) {}
    }
    return set;
  }

  function markCardSeen(kind, id) {
    const key = String(id || "").trim();
    if (!key) return false;
    const set = loadSeenSet(kind);
    if (set.has(key)) return false;
    set.add(key);
    seenMemory[kind] = set;
    const storage = safeSessionStorage();
    if (storage) {
      try {
        const raw = JSON.parse(storage.getItem(SEEN_VIEWS_KEY) || "{}");
        raw[kind] = Array.from(set).slice(-300);
        storage.setItem(SEEN_VIEWS_KEY, JSON.stringify(raw));
      } catch (_) {}
    }
    return true;
  }

  function resetSeenMemoryForTests() {
    seenMemory.property = new Set();
    seenMemory.agent = new Set();
  }

  function computeSwipeOutcome(dx, dy, threshold = SWIPE_THRESHOLD_PX) {
    const absX = Math.abs(Number(dx) || 0);
    const absY = Math.abs(Number(dy) || 0);
    if (absX < threshold || absX <= absY * 1.15) return "cancel";
    return dx < 0 ? "left" : "right";
  }

  function computeRecommendedAreas(allListings, { category, excludeArea, excludeDistrict, limit = 6 } = {}) {
    const norm = (s) => String(s || "").trim().toLowerCase();
    const exArea = norm(excludeArea);
    const counts = new Map();
    const displayNames = new Map();

    (Array.isArray(allListings) ? allListings : []).forEach((item) => {
      if (!item) return;
      const itemType = norm(item.type || item.listing_type);
      if (category && category !== "all") {
        const target = category === "students" ? "student" : category;
        if (itemType && itemType !== target && !(category === "students" && itemType === "rent")) return;
      }
      const areaName = String(item.area || "").trim();
      const districtName = String(item.district || "").trim();
      const label = areaName || districtName;
      if (!label) return;
      const key = norm(label);
      if (!key || (exArea && (key === exArea || key.includes(exArea) || exArea.includes(key)))) return;
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!displayNames.has(key)) displayNames.set(key, label);
    });

    const ranked = Array.from(counts.entries())
      .map(([key, count]) => ({ name: displayNames.get(key), count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, limit);

    if (ranked.length >= 3) return ranked;

    const fallbacks = ["Kololo", "Ntinda", "Muyenga", "Kira", "Bugolobi", "Naalya", "Lubowa", "Entebbe", "Wakiso"];
    for (const name of fallbacks) {
      if (ranked.length >= limit) break;
      const key = norm(name);
      if (exArea && (key === exArea || key.includes(exArea))) continue;
      if (ranked.some((r) => norm(r.name) === key)) continue;
      ranked.push({ name, count: 0 });
    }
    return ranked;
  }

  // In-memory deck state per category/scope
  const decks = Object.create(null);

  function getDeckState(scope) {
    if (!decks[scope]) {
      decks[scope] = {
        scope,
        kind: "property",
        items: [],
        index: 0,
        options: {},
        queryLabel: "",
        active: false
      };
    }
    return decks[scope];
  }

  function formatViewsLabel(n) {
    const num = Math.max(0, Number(n) || 0);
    return num === 1 ? t("viewsOne") : t("viewsMany", { n: num.toLocaleString() });
  }

  function formatEngagementsLabel(n) {
    const num = Math.max(0, Number(n) || 0);
    return num === 1 ? t("engagementsOne") : t("engagementsMany", { n: num.toLocaleString() });
  }

  function getPropertyViewsTotal(property) {
    if (!property) return 0;
    const serverViews = Math.max(0, Number(property.views_count || 0) || 0);
    const localViews = typeof window !== "undefined" && typeof window.getPropertyViewCount === "function"
      ? Math.max(0, Number(window.getPropertyViewCount(property.id) || 0) || 0)
      : 0;
    return Math.max(serverViews, localViews);
  }

  function getPropertyEngagementTotal(property) {
    if (!property) return 0;
    return Math.max(0, Number(property.engagement_count || 0) || 0);
  }

  function syncPropertyMetricDom(propertyId, viewsCount, engagementCount) {
    if (typeof document === "undefined" || !propertyId) return;
    const pid = String(propertyId);
    if (Number.isFinite(Number(viewsCount))) {
      document.querySelectorAll('[data-property-views-count="' + pid + '"]').forEach((el) => {
        el.textContent = formatViewsLabel(viewsCount);
      });
      document.querySelectorAll('[data-property-views-num="' + pid + '"]').forEach((el) => {
        el.textContent = Number(viewsCount).toLocaleString();
      });
    }
    if (Number.isFinite(Number(engagementCount))) {
      document.querySelectorAll('[data-property-engagements-count="' + pid + '"]').forEach((el) => {
        el.textContent = formatEngagementsLabel(engagementCount);
      });
    }
  }

  function apiBaseUrl() {
    if (typeof window !== "undefined" && typeof window.API_BASE === "string") return window.API_BASE;
    return "";
  }

  function customShuffleMetricPath(href, id, action) {
    const value = String(href || "");
    const agent = value.match(/^\/agents?\/([^/?#]+)/);
    if (agent) return "/api/agents/" + encodeURIComponent(id) + "/" + action;
    return null;
  }

  function postCardMetric(property, action, payload) {
    if (property && property._shuffleHref && isMobileViewport()) {
      const custom = customShuffleMetricPath(property._shuffleHref, property.id, action);
      return custom ? postMetric(custom, payload) : Promise.resolve(null);
    }
    return postMetric("/api/properties/" + encodeURIComponent(property.id) + "/" + action, payload);
  }

  function postMetric(path, payload) {
    if (typeof fetch !== "function") return Promise.resolve(null);
    return fetch(apiBaseUrl() + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      keepalive: true,
      body: JSON.stringify(payload || {})
    })
      .then((res) => (res && res.ok ? res.json().catch(() => null) : null))
      .catch(() => null);
  }

  function recordShufflePropertyView(property, source = "mobile_shuffle_card") {
    if (!property || !property.id) return false;
    const isNew = markCardSeen("property", property.id);
    if (!isNew) return false;

    const nextLocal = getPropertyViewsTotal(property) + 1;
    property.views_count = nextLocal;
    if (typeof window !== "undefined" && typeof window.recordUserPropertyView === "function" && !(property._shuffleHref && isMobileViewport())) {
      try { window.recordUserPropertyView(property.id, source); } catch (_) {}
    }
    syncPropertyMetricDom(property.id, nextLocal, property.engagement_count);

    if (typeof window !== "undefined" && typeof window.trackEvent === "function") {
      try {
        window.trackEvent("property_view", {
          property_id: String(property.id),
          source,
          surface: "mobile_shuffle"
        });
      } catch (_) {}
    }

    postCardMetric(property, "view", {
      source,
      surface: "mobile_shuffle",
      session_id: getShuffleSessionId(),
      page_path: typeof window !== "undefined" ? window.location.pathname : "/"
    }).then((res) => {
      const serverViews = res?.data?.views_count;
      const serverEng = res?.data?.engagement_count;
      if (Number.isFinite(Number(serverViews))) {
        property.views_count = Math.max(Number(property.views_count || 0), Number(serverViews));
      }
      if (Number.isFinite(Number(serverEng))) {
        property.engagement_count = Math.max(Number(property.engagement_count || 0), Number(serverEng));
      }
      syncPropertyMetricDom(property.id, property.views_count, property.engagement_count);
    });
    return true;
  }

  function recordShufflePropertyEngagement(property, action, extra = {}) {
    if (!property || !property.id) return;
    property.engagement_count = getPropertyEngagementTotal(property) + 1;
    syncPropertyMetricDom(property.id, getPropertyViewsTotal(property), property.engagement_count);

    if (typeof window !== "undefined" && typeof window.trackEvent === "function") {
      try {
        window.trackEvent("property_engagement", {
          property_id: String(property.id),
          action,
          surface: "mobile_shuffle",
          ...extra
        });
      } catch (_) {}
    }

    postCardMetric(property, "engagement", {
      action,
      direction: extra.direction || "",
      source: extra.source || "mobile_shuffle",
      surface: "mobile_shuffle",
      session_id: getShuffleSessionId(),
      page_path: typeof window !== "undefined" ? window.location.pathname : "/"
    }).then((res) => {
      const serverViews = res?.data?.views_count;
      const serverEng = res?.data?.engagement_count;
      if (Number.isFinite(Number(serverViews))) {
        property.views_count = Math.max(Number(property.views_count || 0), Number(serverViews));
      }
      if (Number.isFinite(Number(serverEng))) {
        property.engagement_count = Math.max(Number(property.engagement_count || 0), Number(serverEng));
      }
      syncPropertyMetricDom(property.id, property.views_count, property.engagement_count);
    });
  }

  function isPropertyFoundOnline(p) {
    if (p && p._shuffleShortStayOrigin) return p._shuffleShortStayOrigin === "found_online";
    if (typeof window !== "undefined" && typeof window.isFoundOnlineListing === "function") {
      return window.isFoundOnlineListing(p);
    }
    return Boolean(p?.third_party_discovery_result || p?.listing_origin === "found_online" || p?.extra_fields?.found_online);
  }

  function resolvePropertyBroker(p) {
    if (!p || isPropertyFoundOnline(p)) return null;
    if (typeof window !== "undefined" && typeof window.findBrokerById === "function") {
      const found = window.findBrokerById(p.agent || p.agent_id);
      if (found) return found;
    }
    if (p.agent_id || p.agent_name) {
      return {
        id: p.agent_id || p.agent || "",
        name: p.agent_name || p.lister_name || "Registered Agent",
        company: p.agent_company || "",
        photo: p.agent_photo || "",
        verified_by_makaug: p.agent_verified_by_makaug === true || p.agent_registration_status === "verified"
      };
    }
    return null;
  }

  function propertyOriginStickerHtml(p, broker) {
    if (isPropertyFoundOnline(p)) {
      return '<span class="mk-shuffle-origin-badge is-found-online" data-shuffle-sticker="found_online"><i class="fas fa-globe" aria-hidden="true"></i> ' + escapeHtml(t("foundOnline")) + "</span>";
    }
    if (broker || p?.listing_origin === "agent" || p?.listed_by === "agent") {
      return '<span class="mk-shuffle-origin-badge is-registered" data-shuffle-sticker="registered_agent"><i class="fas fa-shield-halved" aria-hidden="true"></i> ' + escapeHtml(t("registeredAgent")) + "</span>";
    }
    return '<span class="mk-shuffle-origin-badge is-owner" data-shuffle-sticker="direct_owner"><i class="fas fa-user-check" aria-hidden="true"></i> ' + escapeHtml(t("directOwner")) + "</span>";
  }

  function propertyPhotoSrc(p) {
    if (!p) return "";
    const extra = p.extra_fields && typeof p.extra_fields === "object" ? p.extra_fields : {};
    let raw = p.img || p.primary_image_url || p.image || (Array.isArray(p.images) && p.images[0] ? (p.images[0].url || p.images[0]) : "");
    if (!raw && typeof window !== "undefined" && typeof window.propertyVideoFirstMedia === "function") {
      try {
        const vm = window.propertyVideoFirstMedia(p);
        raw = vm?.poster || vm?.thumbnail || vm?.thumb || vm?.image || "";
      } catch (_) {}
    }
    if (!raw) {
      raw = extra.cover_image_url || extra.thumbnail_url || extra.video_thumbnail_url || extra.tiktok_thumbnail_url || extra.source_thumbnail_url || extra.oembed_thumbnail_url || "";
    }
    if (!raw) return "";
    if (typeof window !== "undefined" && typeof window.isStockOrPlaceholderPhoto === "function" && window.isStockOrPlaceholderPhoto(raw)) {
      return "";
    }
    if (typeof window !== "undefined" && typeof window.publicImageSrc === "function") {
      return window.publicImageSrc(raw);
    }
    return String(raw);
  }


  const NUDGE_SEEN_KEY = "makaug_shuffle_nudged_v2";
  const detailMediaCache = new Map();

  function getShuffleVariant() {
    if (typeof window !== "undefined") {
      if (window.__MAKAUG_SHUFFLE_VARIANT && ["a", "b", "c"].includes(String(window.__MAKAUG_SHUFFLE_VARIANT).toLowerCase())) {
        return String(window.__MAKAUG_SHUFFLE_VARIANT).toLowerCase();
      }
      try {
        const sp = new URLSearchParams(window.location.search || "");
        const q = String(sp.get("shuffle_ui") || "").toLowerCase();
        if (["a", "b", "c"].includes(q)) return q;
      } catch (_) {}
    }
    return "a";
  }

  function syncBodyVariantAndHelpLabel() {
    if (typeof document === "undefined") return;
    const variant = getShuffleVariant();
    document.body.setAttribute("data-shuffle-variant", variant);
    const wa = document.getElementById("floating-whatsapp-link");
    if (wa) {
      wa.setAttribute("data-makaug-help-label", t("makaugHelp"));
      wa.setAttribute("title", t("makaugHelp"));
    }
  }

  function extractYouTubeId(url) {
    const s = String(url || "").trim();
    if (!s) return "";
    const m = s.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : "";
  }

  function extractTikTokId(url) {
    const s = String(url || "").trim();
    const m = s.match(/tiktok\.com\/[^\s?#]*\/video\/(\d+)/i);
    return m ? m[1] : "";
  }

  function extractXPostId(url) {
    const s = String(url || "").trim();
    const m = s.match(/(?:x\.com|twitter\.com)\/[^\s?#]+\/status\/(\d+)/i);
    return m ? m[1] : "";
  }

  function isDirectVideoUrl(url) {
    const s = String(url || "").trim();
    if (!/^https?:\/\//i.test(s) && !s.startsWith("/")) return false;
    return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(s) || (/\/video\//i.test(s) && /media\.makaug\.com/i.test(s));
  }

  function extractPropertyVideo(p) {
    if (!p || typeof p !== "object") return null;
    const ef = p.extra_fields && typeof p.extra_fields === "object" ? p.extra_fields : {};
    const candidates = []
      .concat(p.video_url || [])
      .concat(p.youtube_url || [])
      .concat(ef.video_url || [])
      .concat(Array.isArray(ef.video_urls) ? ef.video_urls : [])
      .concat(Array.isArray(ef.video_tours) ? ef.video_tours : [])
      .concat(Array.isArray(p.videos) ? p.videos : [])
      .concat(p.source_url || [])
      .concat(ef.source_url || [])
      .map((item) => (typeof item === "string" ? item : (item && (item.url || item.video_url || item.src)) || ""))
      .map((s) => String(s || "").trim())
      .filter(Boolean);

    const poster = propertyPhotoSrc(p);
    for (const url of candidates) {
      if (isDirectVideoUrl(url)) return { kind: "direct", url, poster };
    }
    for (const url of candidates) {
      const yt = extractYouTubeId(url);
      if (yt) return { kind: "youtube", url, id: yt, poster: poster || ("https://i.ytimg.com/vi/" + encodeURIComponent(yt) + "/hqdefault.jpg") };
      const tt = extractTikTokId(url);
      if (tt) return { kind: "tiktok", url, id: tt, poster };
      const xid = extractXPostId(url);
      if (xid) return { kind: "x", url, id: xid, poster };
    }
    return null;
  }

  function normalizePhotoUrl(raw) {
    const s = String(raw || "").trim();
    if (!s || s.startsWith("data:image/svg")) return "";
    if (typeof window !== "undefined" && typeof window.isStockOrPlaceholderPhoto === "function" && window.isStockOrPlaceholderPhoto(s)) {
      return "";
    }
    if (typeof window !== "undefined" && typeof window.publicImageSrc === "function") {
      return window.publicImageSrc(s);
    }
    return s;
  }

  function extractPropertyPhotos(p) {
    if (!p || typeof p !== "object") return [];
    const ef = p.extra_fields && typeof p.extra_fields === "object" ? p.extra_fields : {};
    const out = [];
    const seen = new Set();
    const push = (raw) => {
      const val = typeof raw === "string" ? raw : (raw && (raw.url || raw.image_url || raw.src)) || "";
      const norm = normalizePhotoUrl(val);
      if (!norm || seen.has(norm)) return;
      seen.add(norm);
      out.push(norm);
    };
    const primary = propertyPhotoSrc(p);
    if (primary) push(primary);
    [p.images, p.photos, p.gallery, ef.images, ef.photos, ef.gallery].forEach((arr) => {
      if (Array.isArray(arr)) arr.forEach(push);
    });
    return out;
  }

  function buildVideoPlayerMarkup(video) {
    if (!video) return "";
    if (video.kind === "direct") {
      return '<video controls playsinline autoplay preload="auto" src="' + escapeHtml(video.url) + '"' + (video.poster ? ' poster="' + escapeHtml(video.poster) + '"' : "") + '></video>';
    }
    if (video.kind === "youtube") {
      const src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video.id) + "?autoplay=1&rel=0&playsinline=1&modestbranding=1";
      return '<iframe src="' + escapeHtml(src) + '" title="Property video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
    }
    if (video.kind === "tiktok") {
      const src = "https://www.tiktok.com/player/v1/" + encodeURIComponent(video.id) + "?autoplay=1&rel=0&description=0&music_info=0";
      return '<iframe src="' + escapeHtml(src) + '" title="TikTok property video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
    }
    if (video.kind === "x") {
      return '<div class="social-video-player relative w-full h-full bg-black" data-social-video="x" data-video-src="' + escapeHtml(video.url) + '" data-video-cover="' + escapeHtml(video.poster || "") + '">' +
        '<button type="button" data-shuffle-x-autoboot="1" class="absolute inset-0 grid place-items-center text-white text-xs font-bold">Loading video…</button>' +
      "</div>";
    }
    return "";
  }

  function mountVideoIntoContainer(stageEl, video) {
    if (!stageEl || !video) return;
    stageEl.innerHTML = buildVideoPlayerMarkup(video);
    if (video.kind === "direct") {
      const v = stageEl.querySelector("video");
      if (v) {
        const pr = v.play && v.play();
        if (pr && typeof pr.catch === "function") pr.catch(() => {});
      }
    } else if (video.kind === "x") {
      const btn = stageEl.querySelector("[data-shuffle-x-autoboot]");
      if (btn && typeof window !== "undefined" && typeof window.playSocialVideo === "function") {
        window.playSocialVideo(btn);
      } else if (stageEl) {
        const embed = "https://platform.twitter.com/embed/Tweet.html?id=" + encodeURIComponent(video.id) + "&dnt=true&hide_thread=true";
        stageEl.innerHTML = '<iframe src="' + escapeHtml(embed) + '" title="X property video" allowfullscreen></iframe>';
      }
    }
  }

  function closeFullscreenMedia() {
    if (typeof document === "undefined") return;
    const modal = document.getElementById("mk-shuffle-fullscreen-modal");
    if (modal) modal.remove();
  }

  function openFullscreenMedia(property, state, mode, startIndex) {
    if (typeof document === "undefined" || !property) return;
    closeFullscreenMedia();
    const video = extractPropertyVideo(property);
    const photos = extractPropertyPhotos(property);
    const isVideo = mode === "video" && !!video;
    let photoIdx = Math.max(0, Math.min(Number(startIndex || 0), Math.max(0, photos.length - 1)));
    const title = propertyTitleFormatted(property);
    const dir = isRtlLang() ? "rtl" : "ltr";

    recordShufflePropertyEngagement(property, isVideo ? "card_video_fullscreen" : "card_photo_fullscreen", {
      mode: isVideo ? "video" : "photo"
    });

    const modal = document.createElement("div");
    modal.id = "mk-shuffle-fullscreen-modal";
    modal.className = "mk-shuffle-fs-modal";
    modal.setAttribute("dir", dir);
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML =
      '<div class="mk-shuffle-fs-header">' +
        '<div class="min-w-0 flex-1"><div class="text-sm font-extrabold truncate">' + escapeHtml(title) + "</div>" +
        (!isVideo && photos.length > 1 ? '<div class="text-[11px] text-slate-300" data-fs-counter>' + escapeHtml(t("photoOf", { current: photoIdx + 1, total: photos.length })) + "</div>" : "") +
        "</div>" +
        '<button type="button" class="w-9 h-9 rounded-full bg-white/15 text-white flex items-center justify-center text-base font-black" data-fs-close aria-label="' + escapeHtml(t("closeFullscreen")) + '">✕</button>' +
      "</div>" +
      '<div class="mk-shuffle-fs-stage" data-fs-stage></div>' +
      '<div class="mk-shuffle-fs-footer">' +
        (!isVideo && photos.length > 1
          ? '<div class="flex items-center gap-2">' +
              '<button type="button" class="px-3 py-1.5 rounded-full bg-white/15 text-white text-xs font-extrabold" data-fs-prev><i class="fas fa-chevron-left"></i></button>' +
              '<button type="button" class="px-3 py-1.5 rounded-full bg-white/15 text-white text-xs font-extrabold" data-fs-next><i class="fas fa-chevron-right"></i></button>' +
            "</div>"
          : "<span></span>") +
        '<button type="button" class="px-4 py-2 rounded-full bg-green-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5" data-fs-details>' +
          '<span>' + escapeHtml(t("openDetails")) + '</span><i class="fas ' + (isRtlLang() ? "fa-arrow-left" : "fa-arrow-right") + '"></i>' +
        "</button>" +
      "</div>";

    document.body.appendChild(modal);
    const stage = modal.querySelector("[data-fs-stage]");
    const counter = modal.querySelector("[data-fs-counter]");

    const renderFsPhoto = () => {
      if (!stage || !photos.length) return;
      stage.innerHTML = '<img src="' + escapeHtml(photos[photoIdx]) + '" alt="' + escapeHtml(title) + '">';
      if (counter) counter.textContent = t("photoOf", { current: photoIdx + 1, total: photos.length });
    };

    if (isVideo) {
      mountVideoIntoContainer(stage, video);
    } else {
      renderFsPhoto();
      const prevBtn = modal.querySelector("[data-fs-prev]");
      const nextBtn = modal.querySelector("[data-fs-next]");
      if (prevBtn) prevBtn.addEventListener("click", () => { photoIdx = (photoIdx - 1 + photos.length) % photos.length; renderFsPhoto(); });
      if (nextBtn) nextBtn.addEventListener("click", () => { photoIdx = (photoIdx + 1) % photos.length; renderFsPhoto(); });
    }

    modal.querySelector("[data-fs-close]")?.addEventListener("click", closeFullscreenMedia);
    modal.querySelector("[data-fs-details]")?.addEventListener("click", () => {
      closeFullscreenMedia();
      openPropertyFromShuffle(property, state, "fullscreen_details");
    });
  }

  function hydratePropertyGallery(p, cardEl, onPhotosUpdated) {
    if (!p || !p.id || typeof fetch !== "function" || p._shuffleNoDetailFetch) return;
    const id = String(p.backend_id || p.id);
    if (detailMediaCache.has(id)) {
      const cached = detailMediaCache.get(id);
      if (cached && cached.length > 1) {
        p.images = cached;
        if (typeof onPhotosUpdated === "function") onPhotosUpdated(cached);
      }
      return;
    }
    const existing = extractPropertyPhotos(p);
    if (existing.length > 1) {
      detailMediaCache.set(id, existing);
      return;
    }
    detailMediaCache.set(id, existing);
    fetch("/api/properties/" + encodeURIComponent(id), { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        const d = payload && (payload.data || payload);
        if (!d) return;
        const merged = extractPropertyPhotos({ ...p, images: d.images, photos: d.photos, extra_fields: d.extra_fields || p.extra_fields });
        if (merged.length > 1) {
          detailMediaCache.set(id, merged);
          p.images = merged;
          if (cardEl && cardEl.isConnected && typeof onPhotosUpdated === "function") {
            onPhotosUpdated(merged);
          }
        }
      })
      .catch(() => {});
  }

  function shouldNudgeFirstUse() {
    try {
      if (typeof sessionStorage === "undefined") return false;
      if (sessionStorage.getItem(NUDGE_SEEN_KEY) === "1") return false;
      sessionStorage.setItem(NUDGE_SEEN_KEY, "1");
      return true;
    } catch (_) {
      return false;
    }
  }

  function propertyPriceFormatted(p, category) {
    if (typeof window !== "undefined" && typeof window.listingPriceHtml === "function") {
      return window.listingPriceHtml(p, category === "students" ? (p.period || "sem") : p.period);
    }
    if (p?._shufflePrice) return escapeHtml(p._shufflePrice);
    const price = Number(p?.price || 0);
    if (!price) return "Price on application";
    return "UGX " + price.toLocaleString("en-US");
  }

  function propertyTitleFormatted(p) {
    if (typeof window !== "undefined" && typeof window.getLocalizedPropertyTitle === "function") {
      return window.getLocalizedPropertyTitle(p);
    }
    return String(p?.title || "Property on MakaUG");
  }

  function propertyLocationFormatted(p) {
    if (typeof window !== "undefined" && typeof window.publicPropertyLocationLabel === "function") {
      return window.publicPropertyLocationLabel(p);
    }
    return [p?.area, p?.district].filter(Boolean).join(", ") || "Uganda";
  }

  function renderToggleHtml(scope) {
    const mode = getViewMode(scope);
    const dir = isRtlLang() ? "rtl" : "ltr";
    return (
      '<div class="mk-shuffle-toggle-wrap mk-shuffle-mobile-only" dir="' + dir + '" role="group" aria-label="Mobile view mode" data-shuffle-toggle-scope="' + escapeHtml(scope) + '">' +
        '<button type="button" class="mk-shuffle-toggle-btn ' + (mode === "shuffle" ? "is-active" : "") + '" data-shuffle-mode="shuffle" aria-pressed="' + (mode === "shuffle" ? "true" : "false") + '">' +
          '<i class="fas fa-layer-group" aria-hidden="true"></i><span>' + escapeHtml(t("shuffle")) + "</span>" +
        "</button>" +
        '<button type="button" class="mk-shuffle-toggle-btn ' + (mode === "list" ? "is-active" : "") + '" data-shuffle-mode="list" aria-pressed="' + (mode === "list" ? "true" : "false") + '">' +
          '<i class="fas fa-list" aria-hidden="true"></i><span>' + escapeHtml(t("list")) + "</span>" +
        "</button>" +
      "</div>"
    );
  }

  function ensureToggleMounted(scope, anchorEl) {
    if (!anchorEl || typeof document === "undefined") return;
    let host = document.getElementById("mk-shuffle-toggle-host-" + scope);
    if (!host) {
      host = document.createElement("div");
      host.id = "mk-shuffle-toggle-host-" + scope;
      host.className = "mk-shuffle-mobile-only flex items-center justify-between gap-2 mb-3";
      anchorEl.parentElement.insertBefore(host, anchorEl);
    }
    host.innerHTML = renderToggleHtml(scope);
    host.querySelectorAll("[data-shuffle-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.getAttribute("data-shuffle-mode") || "shuffle";
        setViewMode(scope, next);
        host.innerHTML = renderToggleHtml(scope);
        ensureToggleMounted(scope, anchorEl);
        const state = getDeckState(scope);
        renderPropertyShuffleOrList(scope, state.items, state.options);
      });
    });
  }

  function ensureShuffleContainer(scope, gridEl) {
    if (!gridEl || !gridEl.parentElement) return null;
    let box = document.getElementById("mk-shuffle-deck-" + scope);
    if (!box) {
      box = document.createElement("div");
      box.id = "mk-shuffle-deck-" + scope;
      box.className = "mk-shuffle-shell mk-shuffle-mobile-only";
      gridEl.parentElement.insertBefore(box, gridEl);
    }
    return box;
  }

  // A word about this one, from the page that asked for the cards: on a WhatsApp
  // search's cards, that it is only close to what was asked for (1 Jan 2027).
  function cardNoteHtml(p, state) {
    const note = typeof state.options?.cardNote === "function" ? String(state.options.cardNote(p) || "") : "";
    return note ? '<span class="mk-shuffle-note-badge" data-shuffle-note="1">' + escapeHtml(note) + "</span>" : "";
  }

  function buildPropertyCardHtml(p, state) {
    const dir = isRtlLang() ? "rtl" : "ltr";
    const variant = getShuffleVariant();
    const broker = resolvePropertyBroker(p);
    const photos = extractPropertyPhotos(p);
    const photo = photos[0] || "";
    const video = extractPropertyVideo(p);
    const title = propertyTitleFormatted(p);
    const location = propertyLocationFormatted(p);
    const priceHtml = propertyPriceFormatted(p, state.scope);
    const views = getPropertyViewsTotal(p);
    const engagements = getPropertyEngagementTotal(p);
    const saved = typeof window !== "undefined" && typeof window.isPropertySaved === "function" ? window.isPropertySaved(p.id) : false;
    const total = state.items.length;
    const currentNum = Math.min(state.index + 1, total);
    const pct = total > 0 ? Math.round((currentNum / total) * 100) : 100;
    const hasNext = state.index + 1 < total;
    const nudgeClass = state.index === 0 && shouldNudgeFirstUse() ? " is-nudge" : "";

    const specs = [];
    if (p.beds || p.bedrooms) specs.push('<span class="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700"><i class="fas fa-bed text-green-700"></i> ' + escapeHtml(p.beds || p.bedrooms) + "</span>");
    if (p.baths || p.bathrooms) specs.push('<span class="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700"><i class="fas fa-bath text-green-700"></i> ' + escapeHtml(p.baths || p.bathrooms) + "</span>");
    if (p.size) specs.push('<span class="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700"><i class="fas fa-vector-square text-green-700"></i> ' + escapeHtml(p.size) + "</span>");
    if (p.subtype || p.property_type) specs.push('<span class="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-800">' + escapeHtml(p.subtype || p.property_type) + "</span>");

    let agentStripHtml = "";
    if (broker && !isPropertyFoundOnline(p)) {
      const avatar = broker.photo || broker.profile_photo_url || ("https://ui-avatars.com/api/?name=" + encodeURIComponent(broker.name || "Agent") + "&background=dcfce7&color=166534&size=120");
      agentStripHtml =
        '<div class="mk-shuffle-agent-strip" data-shuffle-agent-open="' + escapeHtml(broker.id || "") + '" role="button" tabindex="0">' +
          '<div class="flex items-center gap-2 min-w-0">' +
            '<img src="' + escapeHtml(avatar) + '" alt="' + escapeHtml(broker.name || "Agent") + '" class="w-8 h-8 rounded-full object-cover border border-green-200 shrink-0">' +
            '<div class="min-w-0">' +
              '<div class="text-xs font-extrabold text-green-950 truncate">' + escapeHtml(broker.name || "MakaUG Agent") + (broker.verified_by_makaug ? ' <i class="fas fa-circle-check text-green-600"></i>' : "") + "</div>" +
              (broker.company && String(broker.company).trim().toLowerCase() !== String(broker.name || "").trim().toLowerCase() ? '<div class="text-[11px] text-green-800 truncate">' + escapeHtml(broker.company) + "</div>" : "") +
            "</div>" +
          "</div>" +
          '<span class="shrink-0 inline-flex items-center gap-1 rounded-full bg-green-700 text-white text-[11px] font-bold px-2.5 py-1">' + escapeHtml(t("bookOrProfile")) + "</span>" +
        "</div>";
    }

    const galleryDotsHtml = photos.length > 1
      ? '<div class="mk-shuffle-gallery-dots" data-shuffle-gallery-dots>' +
          photos.slice(0, 8).map((_, idx) => '<span class="mk-shuffle-gallery-dot' + (idx === 0 ? " is-active" : "") + '" data-gallery-dot="' + idx + '"></span>').join("") +
        "</div>" +
        '<button type="button" class="mk-shuffle-gallery-zone mk-shuffle-gallery-zone-prev" data-shuffle-photo-prev aria-label="Previous photo"><span class="mk-shuffle-gallery-arrow"><i class="fas fa-chevron-left"></i></span></button>' +
        '<button type="button" class="mk-shuffle-gallery-zone mk-shuffle-gallery-zone-next" data-shuffle-photo-next aria-label="Next photo"><span class="mk-shuffle-gallery-arrow"><i class="fas fa-chevron-right"></i></span></button>' +
        '<span class="mk-shuffle-photo-counter" data-shuffle-photo-counter>' + escapeHtml(t("photoOf", { current: 1, total: photos.length })) + "</span>"
      : '<div data-shuffle-gallery-slot></div>';

    const videoOverlayHtml = video
      ? '<button type="button" class="mk-shuffle-video-play-btn" data-shuffle-video-play="1" aria-label="' + escapeHtml(t("playVideo")) + '"><i class="fas fa-play" aria-hidden="true"></i><span>' + escapeHtml(t("playVideo")) + "</span></button>"
      : "";

    const expandBtnHtml = (video || photo)
      ? '<button type="button" class="mk-shuffle-media-expand-btn" data-shuffle-media-expand="1" aria-label="' + escapeHtml(t("fullscreen")) + '" title="' + escapeHtml(t("fullscreen")) + '"><i class="fas fa-expand" aria-hidden="true"></i></button>'
      : "";

    return (
      '<div dir="' + dir + '" data-shuffle-active-deck="' + escapeHtml(state.scope) + '" data-shuffle-variant="' + escapeHtml(variant) + '">' +
        '<div class="mk-shuffle-topbar">' +
          '<span class="mk-shuffle-progress-pill" data-shuffle-progress>' +
            '<i class="fas fa-layer-group" aria-hidden="true"></i> ' +
            escapeHtml(t("cardOf", { current: currentNum, total })) +
          "</span>" +
          '<span class="mk-shuffle-hint-text">' +
            '<span class="mk-shuffle-hint-left">← ' + escapeHtml(t("swipeLeftShort")) + "</span>" +
            '<span aria-hidden="true">·</span>' +
            '<span class="mk-shuffle-hint-right">' + escapeHtml(t("swipeRightShort")) + " →</span>" +
          "</span>" +
        "</div>" +
        '<div class="mk-shuffle-progress-bar"><div class="mk-shuffle-progress-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="mk-shuffle-stack">' +
          '<span class="mk-shuffle-edge-cue mk-shuffle-edge-cue-left" aria-hidden="true"><i class="fas fa-chevron-left"></i></span>' +
          '<span class="mk-shuffle-edge-cue mk-shuffle-edge-cue-right" aria-hidden="true"><i class="fas fa-chevron-right"></i></span>' +
          (hasNext ? '<div class="mk-shuffle-peek-card" aria-hidden="true"></div>' : "") +
          '<article class="mk-shuffle-card' + nudgeClass + '" data-shuffle-card="property" data-property-id="' + escapeHtml(p.id) + '" data-has-video="' + (video ? "1" : "0") + '">' +
            '<div class="mk-shuffle-media" data-shuffle-media="1">' +
              (photo
                ? '<img src="' + escapeHtml(photo) + '" alt="' + escapeHtml(title) + '" decoding="async" data-shuffle-main-img="1">'
                : '<div class="w-full h-full flex items-center justify-center bg-slate-900 text-green-100 text-sm font-bold" data-shuffle-main-img="1">MakaUG</div>') +
              '<div class="mk-shuffle-media-scrim"></div>' +
              galleryDotsHtml +
              videoOverlayHtml +
              expandBtnHtml +
              '<div class="mk-shuffle-stamp mk-shuffle-stamp-skip" data-stamp-skip>' + escapeHtml(t("stampSkip")) + "</div>" +
              '<div class="mk-shuffle-stamp mk-shuffle-stamp-details" data-stamp-details>' + escapeHtml(t("stampDetails")) + "</div>" +
              '<div class="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 z-[4]" style="top:' + (photos.length > 1 ? "16px" : "10px") + '">' +
                '<div class="flex items-center gap-1.5 flex-wrap">' +
                  propertyOriginStickerHtml(p, broker) +
                  (video ? '<span class="mk-shuffle-video-badge"><i class="fas fa-video" aria-hidden="true"></i> ' + escapeHtml(t("videoBadge")) + "</span>" : "") +
                  cardNoteHtml(p, state) +
                "</div>" +
                '<div class="flex items-center gap-1.5 shrink-0">' +
                  '<span class="mk-shuffle-views-pill"><i class="fas fa-eye" aria-hidden="true"></i> <span data-prop-views-count="' + escapeHtml(p.id) + '">' + escapeHtml(formatViewsLabel(views)) + "</span></span>" +
                  '<button type="button" class="w-8 h-8 rounded-full bg-white/90 text-gray-800 flex items-center justify-center shadow text-xs" data-shuffle-save="' + escapeHtml(p.id) + '" aria-pressed="' + (saved ? "true" : "false") + '" aria-label="Save property">' +
                    '<i class="' + (saved ? "fas fa-heart text-red-500" : "far fa-heart") + '"></i>' +
                  "</button>" +
                "</div>" +
              "</div>" +
              '<div class="absolute bottom-3 left-3 z-[4]"><span class="mk-shuffle-price-pill">' + priceHtml + "</span></div>" +
            "</div>" +
            '<div class="mk-shuffle-body" data-shuffle-open-trigger="1">' +
              '<h3 class="text-[15px] font-black text-gray-900 leading-snug line-clamp-2">' + escapeHtml(title) + "</h3>" +
              '<p class="text-xs text-gray-600 mt-0.5 flex items-center gap-1.5 truncate"><i class="fas fa-location-dot text-green-700 shrink-0" aria-hidden="true"></i><span class="truncate">' + escapeHtml(location) + "</span></p>" +
              (specs.length ? '<div class="flex flex-wrap items-center gap-1 mt-1.5">' + specs.join("") + "</div>" : "") +
              '<div class="mt-1.5 flex items-center justify-between text-[11px] font-semibold text-gray-500">' +
                '<span class="inline-flex items-center gap-3">' +
                  '<span><i class="fas fa-eye text-green-700 mr-1" aria-hidden="true"></i><span data-prop-views-count="' + escapeHtml(p.id) + '">' + escapeHtml(formatViewsLabel(views)) + "</span></span>" +
                  '<span><i class="fas fa-bolt text-amber-500 mr-1" aria-hidden="true"></i><span data-prop-eng-count="' + escapeHtml(p.id) + '">' + escapeHtml(formatEngagementsLabel(engagements)) + "</span></span>" +
                "</span>" +
              "</div>" +
              agentStripHtml +
              '<div class="mk-shuffle-corner-cues">' +
                '<span class="mk-shuffle-hint-left">← ' + escapeHtml(t("swipeLeftShort")) + "</span>" +
                '<span class="mk-shuffle-hint-right">' + escapeHtml(t("swipeRightShort")) + " →</span>" +
              "</div>" +
            "</div>" +
          "</article>" +
        "</div>" +
        '<div class="mk-shuffle-actions">' +
          '<button type="button" class="mk-shuffle-btn mk-shuffle-btn-undo" data-shuffle-action="undo" ' + (state.index === 0 ? "disabled" : "") + ' aria-label="' + escapeHtml(t("undo")) + '" title="' + escapeHtml(t("undo")) + '"><i class="fas fa-rotate-left"></i></button>' +
          '<button type="button" class="mk-shuffle-btn mk-shuffle-btn-skip" data-shuffle-action="skip"><i class="fas fa-xmark" aria-hidden="true"></i><span class="mk-shuffle-btn-label">' + escapeHtml(t("skip")) + "</span></button>" +
          '<button type="button" class="mk-shuffle-btn mk-shuffle-btn-details" data-shuffle-action="details"><span class="mk-shuffle-btn-label">' + escapeHtml(t("details")) + '</span><i class="fas ' + (isRtlLang() ? "fa-arrow-left" : "fa-arrow-right") + '" aria-hidden="true"></i></button>' +
        "</div>" +
        '<div class="mk-shuffle-help-micro"><a href="https://wa.me/256780863394" target="_blank" rel="noopener noreferrer" class="underline font-semibold text-green-800">' + escapeHtml(t("needMakaugHelp")) + "</a></div>" +
      "</div>"
    );
  }

  function currentAreaQueryForCategory(category) {
    if (typeof document === "undefined") return "";
    const locInput = document.getElementById(category + "-location-f");
    if (locInput && locInput.value) return String(locInput.value).trim();
    const distSelect = document.getElementById(category + "-district-f");
    if (distSelect && distSelect.value) return String(distSelect.value).trim();
    return "";
  }

  // The last card of a deck with a page of its own (makaug.com/s/…): where the
  // rest are, a new search, and a person to ask. Links only, said by the page.
  function customEndLinksHtml(end) {
    return (Array.isArray(end?.links) ? end.links : [])
      .filter((link) => link && link.href && link.label)
      .map((link) => '<a href="' + escapeHtml(link.href) + '"' + (link.external ? ' target="_blank" rel="noopener noreferrer"' : "") + ' data-shuffle-end-link="' + escapeHtml(link.key || "") + '" class="block w-full py-2.5 rounded-xl border ' + (link.primary ? "border-green-700 bg-green-700 text-white" : "border-green-200 bg-green-50 text-green-900") + ' font-bold text-sm text-center">' + escapeHtml(link.label) + "</a>")
      .join("");
  }

  function buildCustomEndHtml(state, end) {
    const dir = isRtlLang() ? "rtl" : "ltr";
    return (
      '<div class="mk-shuffle-end-card" dir="' + dir + '" data-shuffle-end-of-deck="' + escapeHtml(state.scope) + '">' +
        '<div class="w-12 h-12 mx-auto rounded-full bg-green-100 text-green-700 flex items-center justify-center text-xl mb-3"><i class="fas fa-check" aria-hidden="true"></i></div>' +
        '<h3 class="text-lg font-black text-gray-900">' + escapeHtml(t("endTitleProperties", { total: state.items.length })) + "</h3>" +
        (end.text ? '<p class="text-sm text-gray-600 mt-1.5">' + escapeHtml(end.text) + "</p>" : "") +
        '<div class="mt-5 flex flex-col gap-2.5">' +
          customEndLinksHtml(end) +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" class="py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 font-bold text-xs" data-shuffle-end-action="restart">' +
              '<i class="fas fa-rotate-right mr-1" aria-hidden="true"></i> ' + escapeHtml(t("shuffleAgain")) +
            "</button>" +
            '<button type="button" class="py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 font-bold text-xs" data-shuffle-end-action="list">' +
              '<i class="fas fa-list mr-1" aria-hidden="true"></i> ' + escapeHtml(t("viewAsList")) +
            "</button>" +
          "</div>" +
        "</div>" +
      "</div>"
    );
  }

  function buildEndOfDeckHtml(state) {
    const customEnd = typeof state.options?.end === "function" ? state.options.end() : null;
    if (customEnd) return buildCustomEndHtml(state, customEnd);
    const dir = isRtlLang() ? "rtl" : "ltr";
    const total = state.items.length;
    const title = t("endTitleProperties", { total });
    const subtitle = t("endSubtitleProperties");

    const allListings = typeof window !== "undefined" && typeof window.getPublicListings === "function" ? window.getPublicListings() : state.items;
    const chips = computeRecommendedAreas(allListings, {
      category: state.scope,
      excludeArea: currentAreaQueryForCategory(state.scope),
      limit: 6
    });

    return (
      '<div class="mk-shuffle-end-card" dir="' + dir + '" data-shuffle-end-of-deck="' + escapeHtml(state.scope) + '">' +
        '<div class="w-12 h-12 mx-auto rounded-full bg-green-100 text-green-700 flex items-center justify-center text-xl mb-3"><i class="fas fa-check"></i></div>' +
        '<h3 class="text-lg font-black text-gray-900">' + escapeHtml(title) + "</h3>" +
        '<p class="text-sm text-gray-600 mt-1.5">' + escapeHtml(subtitle) + "</p>" +
        '<div class="mt-5 text-left">' +
          '<div class="text-xs font-extrabold uppercase tracking-wide text-gray-500 mb-2 text-center">' + escapeHtml(t("recommendedAreas")) + "</div>" +
          '<div class="flex flex-wrap justify-center gap-2">' +
            chips.map((c) => (
              '<button type="button" class="mk-shuffle-area-chip" data-shuffle-rec-area="' + escapeHtml(c.name) + '">' +
                '<i class="fas fa-location-dot text-green-700" aria-hidden="true"></i> ' +
                '<span>' + escapeHtml(c.name) + "</span>" +
                (c.count > 0 ? '<span class="text-[11px] font-extrabold text-green-800 bg-white px-1.5 py-0.5 rounded-full">' + c.count + "</span>" : "") +
              "</button>"
            )).join("") +
          "</div>" +
        "</div>" +
        '<div class="mt-6 flex flex-col gap-2.5">' +
          '<button type="button" class="w-full py-3 rounded-xl bg-green-700 text-white font-extrabold text-sm shadow" data-shuffle-end-action="restart">' +
            '<i class="fas fa-rotate-right mr-1.5" aria-hidden="true"></i> ' + escapeHtml(t("shuffleAgain")) +
          "</button>" +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" class="py-2.5 rounded-xl border border-green-200 bg-green-50 text-green-900 font-bold text-xs" data-shuffle-end-action="filters">' +
              '<i class="fas fa-sliders mr-1" aria-hidden="true"></i> ' + escapeHtml(t("adjustFilters")) +
            "</button>" +
            '<button type="button" class="py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 font-bold text-xs" data-shuffle-end-action="list">' +
              '<i class="fas fa-list mr-1" aria-hidden="true"></i> ' + escapeHtml(t("viewAsList")) +
            "</button>" +
          "</div>" +
        "</div>" +
      "</div>"
    );
  }

  function applyRecommendedArea(state, areaName) {
    if (!areaName || typeof document === "undefined") return;
    const locInput = document.getElementById(state.scope + "-location-f");
    const distSelect = document.getElementById(state.scope + "-district-f");
    if (locInput) locInput.value = areaName;
    if (distSelect) distSelect.value = "";
    state.index = 0;
    if (typeof window.filterListings === "function") {
      window.filterListings(state.scope);
    }
  }

  function propertyDetailHref(property) {
    if (property && property._shuffleHref) return String(property._shuffleHref);
    if (typeof window !== "undefined" && typeof window.getPropertyDetailPath === "function") {
      return window.getPropertyDetailPath(property);
    }
    const id = String((property && (property.backend_id || property.id)) || "").trim();
    return id ? "/property/" + encodeURIComponent(id) : "/property";
  }

  function agentProfileHref(agent) {
    if (typeof window !== "undefined" && typeof window.getBrokerProfilePath === "function") {
      return window.getBrokerProfilePath(agent);
    }
    const id = String((agent && agent.id) || agent || "").trim();
    return id ? "/agents/" + encodeURIComponent(id) : "/brokers";
  }

  function canShowInlinePropertyDetail() {
    return !!(typeof document !== "undefined"
      && document.getElementById("page-detail")
      && document.getElementById("detail-content"));
  }

  function canShowInlineAgentProfile() {
    return !!(typeof document !== "undefined"
      && (document.getElementById("page-broker-profile") || document.getElementById("broker-profile-content")));
  }

  function currentReturnUrl() {
    if (typeof window === "undefined") return "";
    return String(window.location.pathname || "/") + String(window.location.search || "");
  }

  function goToHref(href) {
    if (!href || typeof window === "undefined") return;
    window.location.assign(href);
  }

  // AI and Discover results exist only in memory, so keep the results the
  // visitor opened a listing from across the full-page detail navigation.
  let aiShuffleResponse = null;
  let discoverShuffleResponse = null;

  function rememberAiSearch(responseBox, data, context = {}) {
    if (!isMobileViewport() || !responseBox) return;
    aiShuffleResponse = { responseBox, data, source: context.source || "ai_assistant" };
  }

  function rememberDiscover(chipId, cache) {
    if (!isMobileViewport() || !cache) return;
    discoverShuffleResponse = {
      chipId,
      cache: {
        id: cache.id, rows: cache.rows || [], noteKey: cache.noteKey || "", noteHref: cache.noteHref || "",
        ...(Array.isArray(cache.shuffleRows) ? { shuffleRows: cache.shuffleRows } : {})
      }
    };
  }

  function aiResponsePage(scopeState) {
    const grid = scopeState?.options?.gridEl;
    const page = grid?.closest?.('[id^="page-"]');
    if (page && /^page-/.test(page.id)) return page.id.slice(5);
    return document.querySelector(".page.active")?.id?.slice(5) || "";
  }

  function captureReturnContext(session, state, property) {
    if (typeof document === "undefined" || !isMobileViewport()) return session;
    if (property && property._shuffleHref) {
      try {
        const href = new URL(String(property._shuffleHref), window.location.origin);
        if (href.origin === window.location.origin) session.customDetailPath = href.pathname;
      } catch (_) {}
    }
    if (state.scope === "ai-search" && aiShuffleResponse) {
      const box = aiShuffleResponse.responseBox;
      const page = box.closest('[id^="page-"]');
      const boxes = Array.from((page || document).querySelectorAll("[data-ai-response]"));
      const shell = box.closest("[data-ai-search-shell]") || box.parentElement;
      const input = shell?.querySelector("[data-ai-message]");
      const intent = shell?.querySelector("[data-ai-intent]");
      session.returnPage = page ? page.id.slice(5) : aiResponsePage(state);
      session.aiSearch = {
        responseId: box.id || "",
        responseIndex: boxes.indexOf(box),
        query: input ? String(input.value || "") : "",
        intent: intent ? String(intent.value || "") : "",
        data: aiShuffleResponse.data,
        source: aiShuffleResponse.source
      };
    } else if (state.scope === "discover" && discoverShuffleResponse) {
      session.returnPage = "ai-chatbot";
      session.discover = discoverShuffleResponse;
    }
    return session;
  }

  function saveReturnContextSession(session) {
    const storage = safeSessionStorage();
    if (!storage) return;
    try {
      storage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (_) {
      // Preserve the navigation session even if the browser storage is full.
      const fallback = { ...session };
      delete fallback.aiSearch;
      delete fallback.discover;
      saveShuffleSession(fallback);
    }
  }

  function sameReturnPage(session) {
    if (!session || typeof window === "undefined") return false;
    const norm = (value) => String(value || "/").split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
    return norm(window.location.pathname) === norm(session.returnUrl);
  }

  function isCustomShuffleDetail(session) {
    if (!session || !session.customDetailPath || typeof window === "undefined" || !isMobileViewport()) return false;
    const norm = (value) => String(value || "/").replace(/\/+$/, "") || "/";
    const current = norm(window.location.pathname);
    if (current !== norm(session.customDetailPath)) return false;
    if (current === norm(String(session.returnUrl || "").split("?")[0])) return false;
    return /^\/(?:short-term\/|off-plan\/)/.test(current);
  }

  function restoreAiSearchAfterStartup(attempt = 0) {
    if (typeof document === "undefined" || typeof window === "undefined" || !isMobileViewport()) return false;
    const session = loadShuffleSession();
    if (!session || session.scope !== "ai-search" || !session.restoreAiSearch || !session.aiSearch || !sameReturnPage(session)) return false;
    const saved = session.aiSearch;
    const page = document.getElementById("page-" + (session.returnPage || "home"));
    const boxes = page ? Array.from(page.querySelectorAll("[data-ai-response]")) : [];
    const box = (saved.responseId && boxes.find((el) => el.id === saved.responseId))
      || (saved.responseIndex >= 0 ? boxes[saved.responseIndex] : null)
      || boxes[0];
    if (!box || typeof window.renderAiAssistantResponse !== "function") {
      if (attempt < 20) setTimeout(() => restoreAiSearchAfterStartup(attempt + 1), 250);
      return false;
    }
    if (page && !page.classList.contains("active") && typeof window.showPage === "function") {
      try {
        const before = window.location.pathname + window.location.search;
        window.showPage(session.returnPage || "home", { history: false, scroll: false });
        if (before !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, "", before);
      } catch (_) {}
    }
    // Consume once so a later refresh or new search does not revive old results.
    const next = loadShuffleSession() || session;
    next.restoreAiSearch = false;
    next.restoreScroll = true;
    saveReturnContextSession(next);
    const state = getDeckState("ai-search");
    state.items = [];
    const shell = box.closest("[data-ai-search-shell]") || box.parentElement;
    const input = shell?.querySelector("[data-ai-message]");
    const intent = shell?.querySelector("[data-ai-intent]");
    if (input) {
      input.value = saved.query || "";
      try { input.dispatchEvent(new Event("input", { bubbles: true })); } catch (_) {}
    }
    if (intent && saved.intent) intent.value = saved.intent;
    setViewMode("ai-search", "shuffle");
    window.renderAiAssistantResponse(box, saved.data || {}, { source: saved.source || "ai_assistant", restored: true });
    state.index = Math.min(Math.max(0, Number(session.index) || 0), Math.max(0, state.items.length - 1));
    const deck = document.getElementById("mk-shuffle-deck-ai-search");
    if (state.priority && state.priority.status === "pending" && !state.priority.items) return true;
    if (saved && session.propertyId) restorePriorityDeckIndex(state, session);
    if (deck && state.items.length) renderDeckBox(deck, state);
    return true;
  }

  function takeDiscoverRestore(requestedId) {
    if (typeof window === "undefined" || !isMobileViewport()) return null;
    const session = loadShuffleSession();
    if (!session || session.scope !== "discover" || !session.restoreDiscover || !session.discover || !sameReturnPage(session)) return null;
    if (requestedId && requestedId !== session.discover.chipId && requestedId !== "__initial__") {
      return null;
    }
    session.restoreDiscover = false;
    session.restoreScroll = true;
    saveReturnContextSession(session);
    const state = getDeckState("discover");
    state.items = [];
    return session.discover;
  }

  function openPropertyFromShuffle(property, state, actionName = "swipe_right") {
    if (!property || !property.id) return;
    recordShufflePropertyEngagement(property, actionName, {
      direction: actionName === "swipe_right" ? "right" : "tap",
      source: "mobile_shuffle_" + state.scope
    });
    const openingSession = {
      kind: "property",
      scope: state.scope,
      index: state.index,
      total: state.items.length,
      propertyId: String(property.id),
      ids: state.items.map((x) => String(x.id)),
      returnUrl: currentReturnUrl(),
      savedAt: Date.now()
    };
    captureReturnContext(openingSession, state, property);
    if (openingSession.aiSearch || openingSession.discover) saveReturnContextSession(openingSession);
    else saveShuffleSession(openingSession);
    const href = propertyDetailHref(property);
    // Live category routes are fragments and do not include #page-detail.
    // openDetail() returns true without showing anything, which left the
    // swiped card flown off-screen as a blank pale deck.
    if (!canShowInlinePropertyDetail()) {
      goToHref(href);
      return;
    }
    if (typeof window !== "undefined" && typeof window.openDetail === "function") {
      Promise.resolve(window.openDetail(property.id, { source: "mobile_shuffle" })).then(() => {
        const detail = document.getElementById("page-detail");
        const opened = detail && detail.classList.contains("active");
        if (!opened) {
          goToHref(href);
          return;
        }
        mountBackToShuffleControls();
      }).catch(() => goToHref(href));
      return;
    }
    goToHref(href);
  }

  function wireSwipeGestures(box, state, currentItem) {
    const card = box.querySelector("[data-shuffle-card]");
    if (!card) return;
    const stampSkip = card.querySelector("[data-stamp-skip]");
    const stampDetails = card.querySelector("[data-stamp-details]");

    let startX = 0;
    let startY = 0;
    let curX = 0;
    let curY = 0;
    let dragging = false;
    let lockedHorizontal = false;
    let animating = false;

    function triggerLeft() {
      if (animating) return;
      animating = true;
      card.classList.remove("is-dragging");
      card.classList.add("is-fly-left");
      recordShufflePropertyEngagement(currentItem, "swipe_left", { direction: "left" });
      setTimeout(() => {
        state.index += 1;
        renderDeckBox(box, state);
      }, 210);
    }

    function triggerRight(actionName = "swipe_right") {
      if (animating) return;
      animating = true;
      card.classList.remove("is-dragging");
      card.classList.add("is-fly-right");
      setTimeout(() => {
        openPropertyFromShuffle(currentItem, state, actionName);
      }, 190);
    }

    let startedOnMultiPhotoMedia = false;

    function onStart(clientX, clientY, target) {
      if (animating) return;
      if (target && target.closest && target.closest("button, a, video, iframe, .mk-shuffle-video-stage, [data-shuffle-agent-open]")) return;
      if (videoPlaying && target && target.closest && target.closest("[data-shuffle-media]")) return;
      startedOnMultiPhotoMedia = Boolean(galleryPhotos.length > 1 && target && target.closest && target.closest("[data-shuffle-media]"));
      startX = clientX;
      startY = clientY;
      curX = 0;
      curY = 0;
      dragging = true;
      lockedHorizontal = false;
    }

    function onMove(clientX, clientY, evt) {
      if (!dragging || animating) return;
      curX = clientX - startX;
      curY = clientY - startY;
      if (!lockedHorizontal) {
        if (Math.abs(curX) > 10 && Math.abs(curX) > Math.abs(curY) * 1.15) {
          lockedHorizontal = true;
          card.classList.add("is-dragging");
        } else if (Math.abs(curY) > 14) {
          dragging = false;
          return;
        } else {
          return;
        }
      }
      if (evt && evt.cancelable) evt.preventDefault();
      const rot = curX * 0.045;
      card.style.transform = "translate3d(" + curX + "px," + Math.round(curY * 0.14) + "px,0) rotate(" + rot.toFixed(2) + "deg)";
      const ratio = Math.min(1, Math.abs(curX) / SWIPE_THRESHOLD_PX);
      if (stampSkip) stampSkip.style.opacity = curX < -10 ? String(ratio) : "0";
      if (stampDetails) stampDetails.style.opacity = curX > 10 ? String(ratio) : "0";
    }

    function onEnd() {
      if (!dragging || animating) return;
      dragging = false;
      card.classList.remove("is-dragging");
      if (!lockedHorizontal) return;
      if (startedOnMultiPhotoMedia && Math.abs(curX) >= 36) {
        const stepped = curX < 0 ? stepPhoto(1) : stepPhoto(-1);
        if (stepped) {
          card.style.transform = "";
          if (stampSkip) stampSkip.style.opacity = "0";
          if (stampDetails) stampDetails.style.opacity = "0";
          return;
        }
      }
      const outcome = computeSwipeOutcome(curX, curY, SWIPE_THRESHOLD_PX);
      if (outcome === "left") {
        triggerLeft();
      } else if (outcome === "right") {
        triggerRight("swipe_right");
      } else {
        card.style.transform = "";
        if (stampSkip) stampSkip.style.opacity = "0";
        if (stampDetails) stampDetails.style.opacity = "0";
      }
    }

    card.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      onStart(e.clientX, e.clientY, e.target);
    });
    card.addEventListener("pointermove", (e) => onMove(e.clientX, e.clientY, e));
    card.addEventListener("pointerup", () => onEnd());
    card.addEventListener("pointercancel", () => onEnd());

    card.addEventListener("touchstart", (e) => {
      if (!e.touches || !e.touches[0]) return;
      onStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
    }, { passive: true });
    card.addEventListener("touchmove", (e) => {
      if (!e.touches || !e.touches[0]) return;
      onMove(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { passive: false });
    card.addEventListener("touchend", () => onEnd());

    box.querySelectorAll('[data-shuffle-action="skip"]').forEach((btn) => {
      btn.addEventListener("click", () => triggerLeft());
    });
    box.querySelectorAll('[data-shuffle-action="details"]').forEach((btn) => {
      btn.addEventListener("click", () => triggerRight("button_details"));
    });
    box.querySelectorAll('[data-shuffle-action="undo"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.index > 0) {
          state.index -= 1;
          renderDeckBox(box, state);
        }
      });
    });

    // In-card video playback, fullscreen expand & photo gallery (non-clashing with card swipe)
    const mediaEl = card.querySelector("[data-shuffle-media]");
    let galleryPhotos = state.kind === "property" ? extractPropertyPhotos(currentItem) : [];
    let photoIndex = 0;
    let videoPlaying = false;

    function updateCardPhotoDisplay() {
      if (!mediaEl || !galleryPhotos.length) return;
      const img = mediaEl.querySelector("[data-shuffle-main-img]");
      if (img && img.tagName === "IMG") {
        img.src = galleryPhotos[photoIndex];
      }
      mediaEl.querySelectorAll("[data-gallery-dot]").forEach((dot, idx) => {
        dot.classList.toggle("is-active", idx === Math.min(photoIndex, 7));
      });
      const counter = mediaEl.querySelector("[data-shuffle-photo-counter]");
      if (counter) counter.textContent = t("photoOf", { current: photoIndex + 1, total: galleryPhotos.length });
    }

    function stepPhoto(delta) {
      if (galleryPhotos.length <= 1) return false;
      const next = photoIndex + delta;
      if (next < 0 || next >= galleryPhotos.length) return false;
      photoIndex = next;
      updateCardPhotoDisplay();
      recordShufflePropertyEngagement(currentItem, "card_photo_browse", { photo_index: photoIndex, total_photos: galleryPhotos.length });
      return true;
    }

    function wireGalleryControls() {
      if (!mediaEl) return;
      const prevBtn = mediaEl.querySelector("[data-shuffle-photo-prev]");
      const nextBtn = mediaEl.querySelector("[data-shuffle-photo-next]");
      if (prevBtn && !prevBtn.dataset.bound) {
        prevBtn.dataset.bound = "1";
        prevBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!stepPhoto(-1) && galleryPhotos.length > 1) {
            photoIndex = galleryPhotos.length - 1;
            updateCardPhotoDisplay();
            recordShufflePropertyEngagement(currentItem, "card_photo_browse", { photo_index: photoIndex, total_photos: galleryPhotos.length });
          }
        });
      }
      if (nextBtn && !nextBtn.dataset.bound) {
        nextBtn.dataset.bound = "1";
        nextBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (!stepPhoto(1) && galleryPhotos.length > 1) {
            photoIndex = 0;
            updateCardPhotoDisplay();
            recordShufflePropertyEngagement(currentItem, "card_photo_browse", { photo_index: photoIndex, total_photos: galleryPhotos.length });
          }
        });
      }
    }
    wireGalleryControls();

    if (state.kind === "property") {
      hydratePropertyGallery(currentItem, card, (freshPhotos) => {
        galleryPhotos = freshPhotos;
        photoIndex = 0;
        if (!mediaEl || videoPlaying) return;
        const slot = mediaEl.querySelector("[data-shuffle-gallery-slot]");
        if (slot && freshPhotos.length > 1) {
          slot.outerHTML =
            '<div class="mk-shuffle-gallery-dots" data-shuffle-gallery-dots>' +
              freshPhotos.slice(0, 8).map((_, idx) => '<span class="mk-shuffle-gallery-dot' + (idx === 0 ? " is-active" : "") + '" data-gallery-dot="' + idx + '"></span>').join("") +
            "</div>" +
            '<button type="button" class="mk-shuffle-gallery-zone mk-shuffle-gallery-zone-prev" data-shuffle-photo-prev aria-label="Previous photo"><span class="mk-shuffle-gallery-arrow"><i class="fas fa-chevron-left"></i></span></button>' +
            '<button type="button" class="mk-shuffle-gallery-zone mk-shuffle-gallery-zone-next" data-shuffle-photo-next aria-label="Next photo"><span class="mk-shuffle-gallery-arrow"><i class="fas fa-chevron-right"></i></span></button>' +
            '<span class="mk-shuffle-photo-counter" data-shuffle-photo-counter>' + escapeHtml(t("photoOf", { current: 1, total: freshPhotos.length })) + "</span>";
          wireGalleryControls();
        }
      });
    }

    const playBtn = card.querySelector("[data-shuffle-video-play]");
    if (playBtn && mediaEl && state.kind === "property") {
      playBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const video = extractPropertyVideo(currentItem);
        if (!video) return;
        videoPlaying = true;
        mediaEl.classList.add("is-video-playing");
        playBtn.remove();
        let stage = mediaEl.querySelector(".mk-shuffle-video-stage");
        if (!stage) {
          stage = document.createElement("div");
          stage.className = "mk-shuffle-video-stage";
          mediaEl.appendChild(stage);
        }
        mountVideoIntoContainer(stage, video);
        recordShufflePropertyEngagement(currentItem, "card_video_play", { video_kind: video.kind });
      });
    }

    const expandBtn = card.querySelector("[data-shuffle-media-expand]");
    if (expandBtn && state.kind === "property") {
      expandBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const video = extractPropertyVideo(currentItem);
        openFullscreenMedia(currentItem, state, video ? "video" : "photo", photoIndex);
      });
    }

    card.querySelectorAll("[data-shuffle-open-trigger]").forEach((el) => {
      el.addEventListener("click", () => {
        if (lockedHorizontal) return;
        triggerRight("card_tap");
      });
    });
    card.querySelectorAll("[data-shuffle-save]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (state.kind === "property") {
          recordShufflePropertyEngagement(currentItem, "save_tap");
          if (typeof window.toggleSave === "function") {
            window.toggleSave(currentItem.id);
            const saved = typeof window.isPropertySaved === "function" ? window.isPropertySaved(currentItem.id) : false;
            btn.setAttribute("aria-pressed", saved ? "true" : "false");
            btn.innerHTML = '<i class="' + (saved ? "fas fa-heart text-red-500" : "far fa-heart") + '"></i>';
          }
        }
      });
    });
    card.querySelectorAll("[data-shuffle-agent-open]").forEach((strip) => {
      strip.addEventListener("click", (e) => {
        e.stopPropagation();
        const aid = strip.getAttribute("data-shuffle-agent-open");
        recordShufflePropertyEngagement(currentItem, "agent_strip_tap");
        saveShuffleSession({
          kind: "property",
          scope: state.scope,
          index: state.index,
          total: state.items.length,
          propertyId: String(currentItem.id),
          ids: state.items.map((x) => String(x.id)),
          returnUrl: currentReturnUrl(),
          savedAt: Date.now()
        });
        if (aid && canShowInlineAgentProfile() && typeof window.openBrokerProfile === "function") {
          Promise.resolve(window.openBrokerProfile(aid)).then(() => {
            const profile = document.getElementById("page-broker-profile");
            const opened = profile && profile.classList.contains("active");
            if (!opened) goToHref(agentProfileHref(aid));
            else mountBackToShuffleControls();
          }).catch(() => goToHref(agentProfileHref(aid)));
        } else if (aid) {
          goToHref(agentProfileHref(aid));
        } else {
          openPropertyFromShuffle(currentItem, state, "agent_strip_tap");
        }
      });
    });
  }

  // ---- Shuffle image guard (ported from Nyumba KE PRs #183-#185, #188) ----
  // Property Shuffle only shows cards with a picture that really loads:
  // cover, then the other photos, then a YouTube thumbnail. Cards whose
  // picture is missing, broken, a placeholder or YouTube's 120x90 grey box
  // are left out of the deck (they stay in the normal list). While a card's
  // picture is being checked, a light skeleton is shown instead of a dark box.
  const shuffleImageChecks = new Map();
  const shuffleDetailChecks = new Map();
  const SHUFFLE_IMAGE_TIMEOUT_MS = 8000;

  function shuffleMediaValue(entry) {
    if (typeof entry === "string") return entry;
    if (!entry || typeof entry !== "object") return "";
    if (entry.review_status && entry.review_status !== "approved") return "";
    if (entry.media_kind === "video" || entry.kind === "video" || entry.type === "video") return "";
    return entry.external_url || entry.url || entry.image_url || entry.src || "";
  }

  function shuffleSafeImage(value) {
    const s = String(value || "").trim();
    if (!s || s.startsWith("data:")) return "";
    if (/^(javascript|blob):/i.test(s)) return "";
    let pathname = s;
    try {
      const url = new URL(s, typeof window !== "undefined" ? window.location.origin : "https://makaug.com");
      if (url.protocol !== "https:" && url.protocol !== "http:") return "";
      pathname = url.pathname;
    } catch (_) {}
    if (/photo-1560518883-ce09059eeffa/i.test(s) || /(^|\/\/|\/)([a-z0-9-]+\.)*unsplash\.com\b/i.test(s) || /home-hero-640|\/assets\/house-ads-v3\/home-hero/i.test(s)) return "";
    if (/\.svgz?(?:$|[?#])/i.test(pathname)) return "";
    if (/\.(?:mp4|webm|mov|m4v|m3u8)(?:$|[?#])/i.test(pathname)) return "";
    if (/(^|[\/_-])(placeholder|no-image|no-photo|photo-coming-soon|photos-coming-soon)([._/?#-]|$)/i.test(pathname)) return "";
    return normalizePhotoUrl(s);
  }

  function shuffleYouTubeId(value) {
    const s = String(value || "").trim();
    if (!s) return "";
    const m = s.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|(?:i\.ytimg|img\.youtube)\.com\/vi(?:_webp)?\/)([A-Za-z0-9_-]{11})/i);
    return m ? m[1] : "";
  }

  function shuffleParseExtra(p) {
    let extra = p && p.extra_fields;
    if (typeof extra === "string") {
      try { extra = JSON.parse(extra); } catch (_) { extra = null; }
    }
    return extra && typeof extra === "object" && !Array.isArray(extra) ? extra : {};
  }

  // Order: cover / main picture, other photos (media), YouTube thumbnail, extra covers.
  function shuffleImageCandidates(p) {
    if (!p || typeof p !== "object") return [];
    const extra = shuffleParseExtra(p);
    const out = [];
    const add = (value) => {
      const url = shuffleSafeImage(shuffleMediaValue(value));
      if (url && !out.includes(url)) out.push(url);
    };
    const failed = p._shuffleGuardFailed;
    add(propertyPhotoSrc(p));
    [p.img, p.primary_image_url, p.image, p.cover_url, p.cover_image_url].forEach(add);
    const media = [];
    [p.images, p.photos, p.gallery, p.media, p.image_urls, extra.images, extra.photos, extra.gallery, extra.media].forEach((arr) => {
      if (Array.isArray(arr)) arr.forEach((entry) => media.push(entry));
    });
    media.forEach(add);
    const ytIds = [];
    [p.youtube_video_id, p.youtube_media_video_id, extra.youtube_video_id].forEach((id) => {
      if (typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id)) ytIds.push(id);
    });
    const video = extractPropertyVideo(p);
    if (video && video.kind === "youtube" && video.id) ytIds.push(video.id);
    [p.youtube_url, p.video_url, p.source_url, p.source_post_url, extra.youtube_url, extra.video_url, extra.source_url, extra.source_post_url]
      .concat(Array.isArray(extra.video_urls) ? extra.video_urls : [])
      .concat(media.map(shuffleMediaValue))
      .forEach((value) => {
        const id = shuffleYouTubeId(typeof value === "string" ? value : shuffleMediaValue(value));
        if (id) ytIds.push(id);
      });
    ytIds.forEach((id) => add("https://i.ytimg.com/vi/" + encodeURIComponent(id) + "/hqdefault.jpg"));
    [extra.cover_image_url, extra.thumbnail_url, extra.video_thumbnail_url, extra.tiktok_thumbnail_url, extra.source_thumbnail_url, extra.oembed_thumbnail_url,
      p.thumbnail_url, p.video_thumbnail_url].forEach(add);
    return failed && failed.size ? out.filter((url) => !failed.has(url)) : out;
  }

  function shuffleCheckImage(url, cors) {
    return new Promise((resolve) => {
      if (typeof Image === "undefined") { resolve(null); return; }
      const image = new Image();
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        image.onload = null;
        image.onerror = null;
        resolve(value);
      };
      const timer = setTimeout(() => finish("timeout"), SHUFFLE_IMAGE_TIMEOUT_MS);
      if (cors) image.crossOrigin = "anonymous";
      image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null);
      image.onerror = () => finish(null);
      image.src = url;
    });
  }

  function shuffleIsBlankImage(image) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, 32, 32);
      const data = ctx.getImageData(0, 0, 32, 32).data;
      let visible = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 20 && Math.max(data[i], data[i + 1], data[i + 2]) > 28) visible += 1;
      }
      return visible < 32 * 32 * 0.04;
    } catch (_) {
      return false;
    }
  }

  // Resolves "ok", "bad" or "unknown" (could not be checked, e.g. timed out).
  function shuffleLoadImage(url) {
    if (!url) return Promise.resolve("bad");
    if (shuffleImageChecks.has(url)) return shuffleImageChecks.get(url);
    const promise = (async () => {
      if (typeof window === "undefined" || typeof Image === "undefined") return "ok";
      let cors = url.startsWith("/");
      try {
        const parsed = new URL(url, window.location.origin);
        cors = cors || parsed.origin === window.location.origin || ["i.ytimg.com", "img.youtube.com"].includes(parsed.hostname);
      } catch (_) {}
      let image = cors ? await shuffleCheckImage(url, true) : null;
      const readable = Boolean(image);
      if (!image) image = await shuffleCheckImage(url, false);
      if (image === "timeout") return "unknown";
      if (!image) return "bad";
      if (/^https?:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\//.test(url) && image.naturalWidth <= 120 && image.naturalHeight <= 90) return "bad";
      if (readable && shuffleIsBlankImage(image)) return "bad";
      return "ok";
    })();
    shuffleImageChecks.set(url, promise);
    promise.then((result) => {
      // A timeout is not proof the picture is broken: check again next time.
      if (result !== "ok" && result !== "bad") shuffleImageChecks.delete(url);
    });
    return promise;
  }

  function shuffleFetchDetail(p) {
    const id = String((p && (p.backend_id || p.id)) || "");
    if (!id || typeof fetch !== "function" || (p && p._shuffleNoDetailFetch)) return Promise.resolve(null);
    if (shuffleDetailChecks.has(id)) return shuffleDetailChecks.get(id);
    const promise = fetch("/api/properties/" + encodeURIComponent(id), { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => (payload && (payload.data || payload)) || null)
      .catch(() => null);
    shuffleDetailChecks.set(id, promise);
    return promise;
  }

  // Picks the first picture that loads and keeps the working ones for the gallery.
  async function shuffleVerifyItem(p) {
    if (!p) return false;
    if (p._shuffleGuardOk && extractPropertyPhotos(p).length) return true;
    let candidates = shuffleImageCandidates(p);
    const working = [];
    const tryAll = async (list) => {
      for (const url of list) {
        if (working.includes(url)) continue;
        if ((await shuffleLoadImage(url)) === "ok") working.push(url);
      }
    };
    await tryAll(candidates);
    if (!working.length && !p._shuffleGuardDetailTried) {
      // The list payload can leave photos out; the property record has them all.
      p._shuffleGuardDetailTried = true;
      const detail = await shuffleFetchDetail(p);
      if (detail) {
        const merged = { ...p, images: detail.images || p.images, photos: detail.photos || p.photos, extra_fields: detail.extra_fields || p.extra_fields };
        candidates = shuffleImageCandidates(merged).concat(candidates.filter((u) => !shuffleImageCandidates(merged).includes(u)));
        const failed = p._shuffleGuardFailed;
        await tryAll(failed && failed.size ? candidates.filter((u) => !failed.has(u)) : candidates);
      }
    }
    if (!working.length && candidates.length && (await Promise.all(candidates.map(shuffleLoadImage))).includes("unknown")) {
      // Could not check (slow network): keep the card as it is today.
      p._shuffleGuardOk = true;
      return true;
    }
    if (!working.length) {
      p._shuffleGuardOk = false;
      return false;
    }
    p.img = working[0];
    p.primary_image_url = working[0];
    p.images = working;
    p._shuffleGuardOk = true;
    return true;
  }

  function shuffleGuardSkeletonHtml() {
    return '<div class="mk-shuffle-image-guard-loading mk-shuffle-priority-loading" role="status" aria-busy="true" style="min-height:320px;border-radius:20px;background:linear-gradient(180deg,#eef2f0,#f8faf9)"></div>';
  }

  // A card whose pictures cannot be shown stays when the page says every card
  // does (options.keepAll): with the picture the page gives it, else our name.
  function shuffleGuardKeep(state, item) {
    if (!state.options?.keepAll) return false;
    const instead = typeof state.options.pictureFor === "function" && !item._shufflePictureTried ? String(state.options.pictureFor(item) || "") : "";
    item._shufflePictureTried = true;
    item.img = instead;
    item.primary_image_url = instead;
    item.image = instead;
    item.images = instead ? [instead] : [];
    item.photos = [];
    item.gallery = [];
    const extra = shuffleParseExtra(item);
    item.extra_fields = { ...extra, images: [], photos: [], gallery: [], cover_image_url: "", thumbnail_url: "", video_thumbnail_url: "", tiktok_thumbnail_url: "", source_thumbnail_url: "", oembed_thumbnail_url: "" };
    item._shuffleGuardOk = true;
    item._shuffleNoDetailFetch = true;
    return true;
  }

  function shuffleGuardRemove(state, item) {
    if (shuffleGuardKeep(state, item)) return;
    state.guardDropped = state.guardDropped || new Set();
    state.guardDropped.add(item);
    const index = state.items.indexOf(item);
    if (index < 0) return;
    state.items.splice(index, 1);
    if (index < state.index) state.index -= 1;
    if (state.index > state.items.length) state.index = state.items.length;
  }

  function shuffleGuardPrepare(box, state, item) {
    box.classList.remove("hidden");
    box.innerHTML = shuffleGuardSkeletonHtml();
    const started = Date.now();
    shuffleVerifyItem(item).then((ok) => {
      if (state.items[state.index] !== item) return;
      if (!box.isConnected) return;
      if (!ok) shuffleGuardRemove(state, item);
      // Never loop forever on a card that keeps failing.
      if (Date.now() - started > 60000) item._shuffleGuardOk = true;
      renderDeckBox(box, state);
    }).catch(() => {
      item._shuffleGuardOk = true;
      if (state.items[state.index] === item) renderDeckBox(box, state);
    });
  }

  function shuffleGuardWatchImage(box, state, item) {
    const img = box.querySelector("img[data-shuffle-main-img]");
    if (!img || !item) return;
    const onFail = () => {
      if (!img.isConnected || state.items[state.index] !== item) return;
      const failed = img.getAttribute("src") || "";
      let failedAbs = failed;
      try { failedAbs = new URL(failed, window.location.origin).href; } catch (_) {}
      item._shuffleGuardFailed = item._shuffleGuardFailed || new Set();
      const photos = extractPropertyPhotos(item);
      const remaining = photos.filter((url) => {
        let abs = url;
        try { abs = new URL(url, window.location.origin).href; } catch (_) {}
        if (abs === failedAbs || url === failed) {
          item._shuffleGuardFailed.add(url);
          shuffleImageChecks.set(url, Promise.resolve("bad"));
          return false;
        }
        return true;
      });
      detailMediaCache.delete(String(item.backend_id || item.id));
      if (remaining.length) {
        item.img = remaining[0];
        item.primary_image_url = remaining[0];
        item.images = remaining;
      } else {
        item._shuffleGuardOk = false;
        shuffleGuardRemove(state, item);
      }
      renderDeckBox(box, state);
    };
    if (img.complete && img.naturalWidth === 0) { onFail(); return; }
    img.addEventListener("error", onFail);
    // Look ahead: check the next few cards so a bad one is gone before it is reached.
    let ahead = state.index + 1;
    let checked = 0;
    const step = () => {
      if (checked >= 3 || ahead >= state.items.length) return;
      const next = state.items[ahead++];
      checked += 1;
      if (!next || next._shuffleGuardOk) { step(); return; }
      shuffleVerifyItem(next).then((ok) => {
        if (!ok && state.items.includes(next) && state.items[state.index] !== next) shuffleGuardRemove(state, next);
        step();
      }).catch(() => {});
    };
    step();
  }

  function renderDeckBox(box, state) {
    if (!box) return;
    if (!state.items.length) {
      box.innerHTML = "";
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");

    if (state.index >= state.items.length) {
      box.innerHTML = buildEndOfDeckHtml(state);
      box.querySelectorAll("[data-shuffle-rec-area]").forEach((chip) => {
        chip.addEventListener("click", () => {
          applyRecommendedArea(state, chip.getAttribute("data-shuffle-rec-area"));
        });
      });
      box.querySelectorAll('[data-shuffle-end-action="restart"]').forEach((btn) => {
        btn.addEventListener("click", () => {
          state.index = 0;
          renderDeckBox(box, state);
        });
      });
      box.querySelectorAll('[data-shuffle-end-action="filters"]').forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetId = state.scope + "-location-f";
          const input = document.getElementById(targetId);
          if (input) {
            input.scrollIntoView({ behavior: "smooth", block: "center" });
            try { input.focus(); } catch (_) {}
          }
        });
      });
      box.querySelectorAll('[data-shuffle-end-action="list"]').forEach((btn) => {
        btn.addEventListener("click", () => {
          setViewMode(state.scope, "list");
          renderPropertyShuffleOrList(state.scope, state.items, state.options);
        });
      });
      return;
    }

    const currentItem = state.items[state.index];
    if (state.kind === "property" && currentItem && !currentItem._shuffleGuardOk && typeof Image !== "undefined") {
      shuffleGuardPrepare(box, state, currentItem);
      return;
    }
    box.innerHTML = buildPropertyCardHtml(currentItem, state);
    if (state.kind === "property") shuffleGuardWatchImage(box, state, currentItem);

    // Count this card coming into view as a real view!
    recordShufflePropertyView(currentItem, "mobile_shuffle_" + state.scope);

    wireSwipeGestures(box, state, currentItem);
  }

  function gridIdForCategory(category) {
    if (category === "students") return "student-grid";
    return category + "-grid";
  }

  function prioritizePropertyListings(list) {
    const direct = [];
    const foundOnline = [];
    (Array.isArray(list) ? list : []).forEach((item) => {
      if (item && isPropertyFoundOnline(item)) foundOnline.push(item);
      else direct.push(item);
    });
    return direct.concat(foundOnline);
  }

  function restorePriorityDeckIndex(state, savedSession) {
    if (!savedSession || savedSession.kind !== "property" || savedSession.scope !== state.scope) return false;
    const matchingIndex = state.items.findIndex((item) => String(item?.id || "") === String(savedSession.propertyId || ""));
    if (matchingIndex < 0) return false;
    state.index = matchingIndex;
    return true;
  }

  function renderPropertyShuffleOrList(category, list, options = {}) {
    if (typeof document === "undefined") return false;
    if (!PROPERTY_CATEGORIES.has(category) && !(options && options.gridEl)) return false;
    syncBodyVariantAndHelpLabel();
    const grid = (options && options.gridEl) || document.getElementById(gridIdForCategory(category));
    if (!grid || category === "brokers" || grid.id === "brokers-grid" || grid.id === "home-brokers") return false;

    const state = getDeckState(category);
    const internal = Array.isArray(list) && list === state.items && options === state.options && Array.isArray(state.sourceItems);
    const sourceItems = internal ? state.sourceItems : (Array.isArray(list) ? list.slice() : []);
    state.sourceItems = sourceItems;
    state.options = options || {};
    const wantsShuffle = isMobileViewport() && getViewMode(category) === "shuffle" && sourceItems.length > 0;
    let deckItems = sourceItems.slice();

    // The page's own order stays (options.keepOrder): the cards of a WhatsApp
    // search are numbered, and "the second one" is answered by that number.
    if (wantsShuffle && state.options.keepOrder) {
      state.priority = null;
    } else if (wantsShuffle) {
      deckItems = prioritizePropertyListings(sourceItems);
      const opts = state.options;
      if (typeof opts.shufflePriorityLocal === "function") {
        state.priority = null;
        deckItems = prioritizePropertyListings(opts.shufflePriorityLocal());
      } else if (typeof opts.loadShufflePriority === "function" && opts.shufflePriorityKey) {
        const key = opts.shufflePriorityKey;
        let entry = state.priority;
        const expired = entry && entry.key === key && entry.status !== "pending" && !internal
          && Date.now() - entry.at > (entry.status === "error" ? 15000 : 60000);
        if (!entry || entry.key !== key || expired) {
          const previous = expired && entry.status === "done" ? entry.items : null;
          entry = { key, status: "pending", items: previous, at: Date.now() };
          state.priority = entry;
          const pending = entry;
          Promise.resolve()
            .then(() => opts.loadShufflePriority())
            .then((rows) => {
              if (state.priority !== pending) return;
              if (!Array.isArray(rows) || !rows.length) throw new Error("Empty prioritized Shuffle response");
              pending.items = prioritizePropertyListings(rows);
              pending.status = "done";
              pending.at = Date.now();
            })
            .catch(() => {
              if (state.priority !== pending) return;
              pending.status = "error";
              pending.at = Date.now();
            })
            .then(() => {
              if (state.priority !== pending) return;
              if (state.options?.shufflePriorityKey !== key) return;
              if (!isMobileViewport() || getViewMode(category) !== "shuffle") return;
              renderPropertyShuffleOrList(category, state.items, state.options);
            });
        }
        if (entry.items) deckItems = prioritizePropertyListings(entry.items);
      } else {
        state.priority = null;
      }
    }

    const priorityLoading = Boolean(wantsShuffle && state.priority && state.priority.status === "pending"
      && !state.priority.items && state.options?.shufflePriorityKey === state.priority.key);
    if (wantsShuffle && state.guardDropped && state.guardDropped.size) {
      deckItems = deckItems.filter((item) => !state.guardDropped.has(item));
    }
    const nextIds = deckItems.map((x) => String(x?.id || "")).join(",");
    const prevIds = state.items.map((x) => String(x?.id || "")).join(",");
    state.items = deckItems;
    if (nextIds !== prevIds) {
      const savedSession = loadShuffleSession();
      if (savedSession && savedSession.kind === "property" && savedSession.scope === category && Number.isFinite(Number(savedSession.index))) {
        state.index = Math.min(Math.max(0, Number(savedSession.index)), Math.max(0, state.items.length - 1));
        if (isMobileViewport() && (wantsShuffle || ["ai-search", "discover", "saved", "featured", "short-term", "off-plan"].includes(category))) {
          restorePriorityDeckIndex(state, savedSession);
        }
      } else {
        state.index = 0;
      }
    }

    ensureToggleMounted(category, grid);
    const box = ensureShuffleContainer(category, grid);
    const useShuffle = isMobileViewport() && getViewMode(category) === "shuffle" && state.items.length > 0;
    state.active = useShuffle;

    if (useShuffle && box) {
      grid.classList.add("hidden");
      document.body.classList.add("mk-shuffle-active");
      if (priorityLoading) {
        box.classList.remove("hidden");
        box.innerHTML = '<div class="mk-shuffle-priority-loading" role="status" aria-busy="true" style="min-height:320px;border-radius:20px;background:linear-gradient(180deg,#eef2f0,#f8faf9)"></div>';
        return true;
      }
      renderDeckBox(box, state);
      const restoreSession = loadShuffleSession();
      if (restoreSession && restoreSession.restoreScroll) {
        restoreSession.restoreScroll = false;
        saveShuffleSession(restoreSession);
        setTimeout(() => {
          const host = document.getElementById("mk-shuffle-toggle-host-" + state.scope) || box;
          if (host) host.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
      }
      return true;
    }

    grid.classList.remove("hidden");
    if (!document.querySelector('[id^="mk-shuffle-deck-"]:not(.hidden)')) {
      document.body.classList.remove("mk-shuffle-active");
    }
    if (box) {
      box.innerHTML = "";
      box.classList.add("hidden");
    }
    return false;
  }

  // Switching Discover from properties to agents restores the plain agent list.
  function clearDiscoverShuffle(gridEl) {
    if (typeof document === "undefined") return;
    if (decks.discover) decks.discover.priority = null;
    delete decks.discover;
    const host = document.getElementById("mk-shuffle-toggle-host-discover");
    const box = document.getElementById("mk-shuffle-deck-discover");
    if (host) host.remove();
    if (box) box.remove();
    if (gridEl) gridEl.classList.remove("hidden");
    if (!document.querySelector('[id^="mk-shuffle-deck-"]:not(.hidden)')) {
      document.body.classList.remove("mk-shuffle-active");
    }
  }

  function removeBackToShuffleControls() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-back-to-shuffle-float], [data-back-to-shuffle-bottom]").forEach((el) => el.remove());
  }

  function returnBackToShuffle() {
    const session = loadShuffleSession();
    removeBackToShuffleControls();
    if (!session) {
      if (typeof window !== "undefined" && typeof window.returnToLastPageFromDetail === "function") {
        window.returnToLastPageFromDetail();
      }
      return false;
    }

    if (session.kind === "property" && session.propertyId) {
      postCardMetric({ id: session.propertyId, _shuffleHref: session.customDetailPath }, "engagement", {
        action: "back_to_shuffle",
        source: "detail_back_to_shuffle",
        surface: "mobile_shuffle",
        session_id: getShuffleSessionId()
      });
    }

    const targetScope = session.scope || "sale";
    setViewMode(targetScope, "shuffle");
    const state = getDeckState(targetScope);
    state.index = Math.max(0, Number(session.index || 0));

    const scopePage = typeof document !== "undefined" ? document.getElementById("page-" + targetScope) : null;
    const scopeRoutes = {
      sale: "/for-sale",
      rent: "/to-rent",
      "short-term": "/short-term",
      students: "/student-accommodation",
      commercial: "/commercial",
      land: "/land",
      "off-plan": "/off-plan",
      featured: "/featured"
    };
    const returnHref = session.returnUrl || scopeRoutes[targetScope] || "";
    if (isMobileViewport() && returnHref && (
      (targetScope === "ai-search" && session.aiSearch) ||
      (targetScope === "discover" && session.discover) ||
      isCustomShuffleDetail(session)
    )) {
      session.restoreScroll = true;
      if (session.aiSearch) session.restoreAiSearch = true;
      if (session.discover) session.restoreDiscover = true;
      saveReturnContextSession(session);
      window.location.assign(returnHref);
      return true;
    }
    if (!scopePage && returnHref) {
      session.restoreScroll = true;
      saveShuffleSession(session);
      window.location.assign(returnHref);
      return true;
    }

    if (typeof window !== "undefined" && typeof window.showPage === "function") {
      window.showPage(targetScope);
    }

    setTimeout(() => {
      renderPropertyShuffleOrList(targetScope, state.items, state.options);
      const box = document.getElementById("mk-shuffle-deck-" + targetScope);
      if (box) box.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);

    return true;
  }

  function mountBackToShuffleControls() {
    if (typeof document === "undefined") return;
    removeBackToShuffleControls();
    syncBodyVariantAndHelpLabel();

    const detailActive = document.getElementById("page-detail")?.classList.contains("active");
    const profileActive = document.getElementById("page-broker-profile")?.classList.contains("active");
    const customDetailActive = isCustomShuffleDetail(loadShuffleSession());
    if (detailActive || profileActive || customDetailActive) {
      document.body.classList.add("mk-detail-active");
    } else {
      document.body.classList.remove("mk-detail-active");
      return;
    }

    const session = loadShuffleSession();
    if (!session || !isMobileViewport()) return;
    const path = typeof window !== "undefined" && window.location ? String(window.location.pathname || "") : "";
    if (profileActive || /^\/(?:agents?|brokers?)\/[^/]+/.test(path)) return;

    const variant = getShuffleVariant();
    const currentNum = Math.min(Number(session.index || 0) + 1, Math.max(1, Number(session.total || 1)));
    const total = Math.max(1, Number(session.total || 1));
    const chipLabel = t("backChip", { current: currentNum, total });
    const arrowIcon = isRtlLang() ? "fa-arrow-right" : "fa-arrow-left";

    // Compact top back link
    const topBackBtn = document.getElementById("detail-back-results-btn");
    if (detailActive && topBackBtn) {
      topBackBtn.innerHTML = '<i class="fas ' + arrowIcon + ' mr-1" aria-hidden="true"></i> ' + escapeHtml(chipLabel);
      topBackBtn.setAttribute("data-back-to-shuffle-top", "1");
    }

    // Single compact Back to Shuffle tab (Option A: left-edge tab, B: top-left pill, C: vertical icon tab)
    const floatBtn = document.createElement("button");
    floatBtn.type = "button";
    floatBtn.className = "mk-back-to-shuffle-float mk-shuffle-mobile-only" + (variant === "b" ? " is-variant-b" : (variant === "c" ? " is-variant-c" : ""));
    floatBtn.setAttribute("data-back-to-shuffle-float", "1");
    floatBtn.setAttribute("dir", isRtlLang() ? "rtl" : "ltr");
    floatBtn.setAttribute("aria-label", t("backToShuffleProgress", { current: currentNum, total }));
    if (variant === "c") {
      floatBtn.innerHTML = '<i class="fas fa-layer-group text-xs" aria-hidden="true"></i><span>' + currentNum + "/" + total + "</span>";
    } else {
      floatBtn.innerHTML = '<i class="fas ' + arrowIcon + '" aria-hidden="true"></i><i class="fas fa-layer-group" aria-hidden="true"></i><span>' + currentNum + "/" + total + "</span>";
    }
    floatBtn.addEventListener("click", () => returnBackToShuffle());
    document.body.appendChild(floatBtn);
  }

  function handlePageChange(page) {
    if (page === "detail" || page === "broker-profile") {
      setTimeout(() => mountBackToShuffleControls(), 80);
    } else {
      if (typeof document !== "undefined") document.body.classList.remove("mk-detail-active");
      removeBackToShuffleControls();
      if (page === "short-term" || page === "off-plan") {
        setTimeout(() => {
          if (isCustomShuffleDetail(loadShuffleSession())) mountBackToShuffleControls();
        }, 80);
      }
    }
  }

  if (typeof window !== "undefined") {
    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        Object.keys(decks).forEach((scope) => {
          const state = decks[scope];
          if (!state || !state.items.length) return;
          renderPropertyShuffleOrList(scope, state.items, state.options);
        });
      }, 150);
    });
    const bootBackToShuffle = () => {
      const detail = document.getElementById("page-detail");
      const profile = document.getElementById("page-broker-profile");
      const onProperty = /^\/property\//.test(location.pathname);
      const onAgent = /^\/agents\//.test(location.pathname);
      if (detail && onProperty) detail.classList.add("active");
      if (profile && onAgent) profile.classList.add("active");
      if ((detail && detail.classList.contains("active")) || (profile && profile.classList.contains("active"))) {
        mountBackToShuffleControls();
      }
    };
    const bootCustomBackToShuffle = () => {
      if (typeof document !== "undefined" && document.body && isCustomShuffleDetail(loadShuffleSession())) mountBackToShuffleControls();
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootCustomBackToShuffle);
    else bootCustomBackToShuffle();
    window.addEventListener("pageshow", (event) => {
      bootCustomBackToShuffle();
      if (event && event.persisted) restoreAiSearchAfterStartup();
    });
    window.addEventListener("popstate", () => {
      const session = loadShuffleSession();
      if (!session || !session.customDetailPath || !isMobileViewport()) return;
      setTimeout(() => {
        if (isCustomShuffleDetail(loadShuffleSession())) mountBackToShuffleControls();
        else if (!document.getElementById("page-detail")?.classList.contains("active") && !document.getElementById("page-broker-profile")?.classList.contains("active")) {
          removeBackToShuffleControls();
          document.body.classList.remove("mk-detail-active");
        }
      }, 100);
    });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootBackToShuffle);
    else bootBackToShuffle();
    window.addEventListener("pageshow", bootBackToShuffle);

    window.addEventListener("makaug:site-i18n-ready", () => {
      Object.keys(decks).forEach((scope) => {
        const state = decks[scope];
        if (!state || !state.items.length) return;
        renderPropertyShuffleOrList(scope, state.items, state.options);
      });
      mountBackToShuffleControls();
    });
  }

  return {
    MOBILE_BREAKPOINT_PX,
    SWIPE_THRESHOLD_PX,
    SHUFFLE_I18N,
    t,
    isRtlLang,
    isMobileViewport,
    getShuffleVariant,
    extractPropertyVideo,
    extractPropertyPhotos,
    shuffleImageCandidates,
    shuffleVerifyItem,
    prioritizePropertyListings,
    getViewMode,
    setViewMode,
    loadShuffleSession,
    saveShuffleSession,
    clearShuffleSession,
    markCardSeen,
    resetSeenMemoryForTests,
    computeSwipeOutcome,
    computeRecommendedAreas,
    getDeckState,
    renderPropertyShuffleOrList,
    clearDiscoverShuffle,
    mountBackToShuffleControls,
    removeBackToShuffleControls,
    returnBackToShuffle,
    rememberAiSearch,
    rememberDiscover,
    restoreAiSearchAfterStartup,
    takeDiscoverRestore,
    handlePageChange,
    recordShufflePropertyView,
    recordShufflePropertyEngagement,
    formatViewsLabel,
    formatEngagementsLabel
  };
});
