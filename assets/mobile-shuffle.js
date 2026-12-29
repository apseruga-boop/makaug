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
      viewProfile: "View Agent",
      swipeHint: "Swipe left to skip · right for details",
      swipeHintAgent: "Swipe left to skip · right to hire",
      stampSkip: "SKIP",
      stampDetails: "DETAILS",
      stampProfile: "PROFILE",
      cardOf: "{current} of {total}",
      foundOnline: "Found Online",
      registeredAgent: "MakaUG Registered Agent",
      directOwner: "Direct Owner",
      verifiedAgent: "MakaUG Registered Agent",
      bookOrProfile: "Book / Profile",
      viewsOne: "1 view",
      viewsMany: "{n} views",
      engagementsOne: "1 interaction",
      engagementsMany: "{n} interactions",
      activeListingsOne: "1 active property",
      activeListingsMany: "{n} active properties",
      sellsIn: "Sells in",
      backToShuffle: "Back to Shuffle",
      backToShuffleProgress: "Back to Shuffle ({current}/{total})",
      backToShufflePrompt: "Done checking this listing? Jump right back into your Shuffle deck.",
      backToShuffleAgentPrompt: "Want to compare more agents? Return right where you left off.",
      endTitleProperties: "You've seen all {total} properties here",
      endSubtitleProperties: "Try a recommended area nearby, adjust your filters, or shuffle this list again.",
      endTitleAgents: "You've seen all {total} agents here",
      endSubtitleAgents: "Explore agents in another district, adjust filters, or shuffle again.",
      recommendedAreas: "Recommended areas to explore",
      recommendedDistricts: "Explore agents by district",
      shuffleAgain: "Shuffle again",
      adjustFilters: "Adjust filters",
      viewAsList: "View as list",
      undo: "Previous",
      openDetails: "View full details",
      hireAgent: "View profile & book",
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
      viewProfile: "Laba Agennti",
      swipeHint: "Sika ku kkono okubuuka · ku ddyo okulaba ebisingawo",
      swipeHintAgent: "Sika ku kkono okubuuka · ku ddyo okulaba agennti",
      stampSkip: "BUUKA",
      stampDetails: "EBISINGAWO",
      stampProfile: "AGENNT",
      cardOf: "{current} ku {total}",
      foundOnline: "Byazuulibwa ku Yintaneeti",
      registeredAgent: "Agennti Omuwandiise ku MakaUG",
      directOwner: "Nnannyini butereevu",
      verifiedAgent: "Agennti Omuwandiise ku MakaUG",
      bookOrProfile: "Bookinga / Ebimukwatako",
      viewsOne: "okulabibwa 1",
      viewsMany: "okulabibwa {n}",
      engagementsOne: "enkolagana 1",
      engagementsMany: "enkolagana {n}",
      activeListingsOne: "ekintu 1 ekiriwo",
      activeListingsMany: "ebintu {n} ebiriwo",
      sellsIn: "Atunda mu",
      backToShuffle: "Ddayo ku Shuffle",
      backToShuffleProgress: "Ddayo ku Shuffle ({current}/{total})",
      backToShufflePrompt: "Omaze okulaba ekintu kino? Ddayo butereevu ku Shuffle.",
      backToShuffleAgentPrompt: "Oyagala okulaba baagennti abalala? Ddayo we wakomye.",
      endTitleProperties: "Omaze okulaba ebintu byonna {total} wano",
      endSubtitleProperties: "Gezaako ekitundu ekirala ekiriraanye, kyusa obusengejja, oba ddamu okushuffle.",
      endTitleAgents: "Omaze okulaba baagennti bonna {total} wano",
      endSubtitleAgents: "Noonya baagennti mu disitulikiti endala, kyusa obusengejja, oba ddamu okushuffle.",
      recommendedAreas: "Ebitundu ebirala ebirungi okunoonya",
      recommendedDistricts: "Noonya baagennti okusinziira ku disitulikiti",
      shuffleAgain: "Ddamu okushuffle",
      adjustFilters: "Kyusa obusengejja",
      viewAsList: "Laba ng'olukalala",
      undo: "Ekyayise",
      openDetails: "Laba ebisingawo byonna",
      hireAgent: "Laba ebimukwatako & bookinga",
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
      viewProfile: "Tazama Wakala",
      swipeHint: "Telezesha kushoto kuruka · kulia kwa maelezo",
      swipeHintAgent: "Telezesha kushoto kuruka · kulia kuona wakala",
      stampSkip: "RUKA",
      stampDetails: "MAELEZO",
      stampProfile: "WAKALA",
      cardOf: "{current} kati ya {total}",
      foundOnline: "Imepatikana Mtandaoni",
      registeredAgent: "Wakala Aliyesajiliwa MakaUG",
      directOwner: "Mmiliki Moja kwa Moja",
      verifiedAgent: "Wakala Aliyesajiliwa MakaUG",
      bookOrProfile: "Weka Miadi / Wasifu",
      viewsOne: "mtazamo 1",
      viewsMany: "mitazamo {n}",
      engagementsOne: "mwingiliano 1",
      engagementsMany: "miingiliano {n}",
      activeListingsOne: "mali 1 inayopatikana",
      activeListingsMany: "mali {n} zinazopatikana",
      sellsIn: "Anauza katika",
      backToShuffle: "Rudi kwenye Shuffle",
      backToShuffleProgress: "Rudi kwenye Shuffle ({current}/{total})",
      backToShufflePrompt: "Umemaliza kutazama mali hii? Rudi moja kwa moja kwenye Shuffle.",
      backToShuffleAgentPrompt: "Unataka kuona mawakala zaidi? Rudi pale ulipoishia.",
      endTitleProperties: "Umetazama mali zote {total} hapa",
      endSubtitleProperties: "Jaribu eneo lingine la karibu, rekebisha vichujio, au anza Shuffle tena.",
      endTitleAgents: "Umetazama mawakala wote {total} hapa",
      endSubtitleAgents: "Tafuta mawakala katika wilaya nyingine, rekebisha vichujio, au anza Shuffle tena.",
      recommendedAreas: "Maeneo yanayopendekezwa",
      recommendedDistricts: "Tafuta mawakala kwa wilaya",
      shuffleAgain: "Anza Shuffle tena",
      adjustFilters: "Rekebisha vichujio",
      viewAsList: "Tazama kama orodha",
      undo: "Iliyopita",
      openDetails: "Tazama maelezo kamili",
      hireAgent: "Tazama wasifu na uweke miadi",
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
      viewProfile: "Nen Agent",
      swipeHint: "Ywayi tung cam me kalo · tung lacuc me neno lok matut",
      swipeHintAgent: "Ywayi tung cam me kalo · tung lacuc me neno agent",
      stampSkip: "KAL",
      stampDetails: "LOK MATUT",
      stampProfile: "AGENT",
      cardOf: "{current} i kin {total}",
      foundOnline: "Kinongo i Intanet",
      registeredAgent: "Agent ma Ocone i MakaUG",
      directOwner: "Won jami atir",
      verifiedAgent: "Agent ma Ocone i MakaUG",
      bookOrProfile: "Buk / Lok ikome",
      viewsOne: "neno 1",
      viewsMany: "neno {n}",
      engagementsOne: "tic 1",
      engagementsMany: "tic {n}",
      activeListingsOne: "jami 1 ma tye",
      activeListingsMany: "jami {n} ma tye",
      sellsIn: "Cato i",
      backToShuffle: "Dok cen i Shuffle",
      backToShuffleProgress: "Dok cen i Shuffle ({current}/{total})",
      backToShufflePrompt: "Ityeko neno jami man? Dok cen i Shuffle ka ma iweko iye.",
      backToShuffleAgentPrompt: "Imito neno lu-agent mukene? Dok cen ka ma iweko iye.",
      endTitleProperties: "Ineno jami ducu {total} kany",
      endSubtitleProperties: "Tem kabedo mukene ma cok, lok yero, onyo cak Shuffle odoco.",
      endTitleAgents: "Ineno lu-agent ducu {total} kany",
      endSubtitleAgents: "Yeny lu-agent i district mukene, lok yero, onyo cak Shuffle odoco.",
      recommendedAreas: "Kabedo mukene mabeco me yeny",
      recommendedDistricts: "Yeny lu-agent ki district",
      shuffleAgain: "Shuffle odoco",
      adjustFilters: "Lok yero",
      viewAsList: "Nen calo nying",
      undo: "Mukwongo",
      openDetails: "Nen lok matut ducu",
      hireAgent: "Nen lok ikome ki buk",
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
      viewProfile: "Reeba Agent",
      swipeHint: "Kurura bumosho okuraba · buryo okureeba ebirikukiraho",
      swipeHintAgent: "Kurura bumosho okuraba · buryo okureeba agent",
      stampSkip: "RABA",
      stampDetails: "EBIRIKUKIRAHO",
      stampProfile: "AGENT",
      cardOf: "{current} ahari {total}",
      foundOnline: "Byabonekirwe aha Intaneeti",
      registeredAgent: "Agent Owandiikire aha MakaUG",
      directOwner: "Mukama waabyo butereevu",
      verifiedAgent: "Agent Owandiikire aha MakaUG",
      bookOrProfile: "Bookinga / Ebirikumukwataho",
      viewsOne: "okureebwa 1",
      viewsMany: "okureebwa {n}",
      engagementsOne: "enkoragana 1",
      engagementsMany: "enkoragana {n}",
      activeListingsOne: "ekintu 1 ekiriho",
      activeListingsMany: "ebintu {n} ebiriho",
      sellsIn: "Atunda omuri",
      backToShuffle: "Garuka aha Shuffle",
      backToShuffleProgress: "Garuka aha Shuffle ({current}/{total})",
      backToShufflePrompt: "Oherize kureeba ekintu eki? Garuka aha Shuffle.",
      backToShuffleAgentPrompt: "Nooyenda kureeba ba-agent abandi? Garuka ahu watsigire.",
      endTitleProperties: "Oreebire ebintu byona {total} aha",
      endSubtitleProperties: "Gezaho ekicweka ekindi ekiri haihi, hindura obushunguzo, rundi garuka oshuffle.",
      endTitleAgents: "Oreebire ba-agent boona {total} aha",
      endSubtitleAgents: "Sherura ba-agent omu disiturikiti endiijo, hindura obushunguzo, rundi garuka oshuffle.",
      recommendedAreas: "Ebicweka ebindi ebirungi okusherura",
      recommendedDistricts: "Sherura ba-agent omu disiturikiti",
      shuffleAgain: "Garuka oshuffle",
      adjustFilters: "Hindura obushunguzo",
      viewAsList: "Reeba nk'orukarara",
      undo: "Ekyahweire",
      openDetails: "Reeba ebirikukiraho byona",
      hireAgent: "Reeba ebirikumukwataho & bookinga",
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
    rn: {
      shuffle: "Shuffle",
      list: "Urutonde",
      skip: "Simbuka",
      details: "Ibisobanuro",
      viewProfile: "Reba Umuhuza",
      swipeHint: "Kurura ibumoso usimbuke · iburyo urebe ibisobanuro",
      swipeHintAgent: "Kurura ibumoso usimbuke · iburyo urebe umuhuza",
      stampSkip: "SIMBUKA",
      stampDetails: "IBISOBANURO",
      stampProfile: "UMUHUZA",
      cardOf: "{current} muri {total}",
      foundOnline: "Byabonetse kuri Interineti",
      registeredAgent: "Umuhuza Wanditse kuri MakaUG",
      directOwner: "Nyir'umutungo",
      verifiedAgent: "Umuhuza Wanditse kuri MakaUG",
      bookOrProfile: "Gufata gahunda / Umwirondoro",
      viewsOne: "kurebwa 1",
      viewsMany: "kurebwa {n}",
      engagementsOne: "igikorwa 1",
      engagementsMany: "ibikorwa {n}",
      activeListingsOne: "umutungo 1 uhari",
      activeListingsMany: "imitungo {n} ihari",
      sellsIn: "Agurisha muri",
      backToShuffle: "Subira kuri Shuffle",
      backToShuffleProgress: "Subira kuri Shuffle ({current}/{total})",
      backToShufflePrompt: "Urangije kureba uyu mutungo? Subira kuri Shuffle aho ugeze.",
      backToShuffleAgentPrompt: "Ushaka kureba abandi bahuza? Subira aho wari ugeze.",
      endTitleProperties: "Warebye imitungo yose {total} hano",
      endSubtitleProperties: "Gerageza akandi gace kari hafi, hindura muyunguruzi, cyangwa usubire kuri Shuffle.",
      endTitleAgents: "Warebye abahuza bose {total} hano",
      endSubtitleAgents: "Shakisha abahuza mu kandi karere, hindura muyunguruzi, cyangwa usubire kuri Shuffle.",
      recommendedAreas: "Uduce twiza two gushakishamo",
      recommendedDistricts: "Shakisha abahuza mu turere",
      shuffleAgain: "Ongera ukore Shuffle",
      adjustFilters: "Hindura muyunguruzi",
      viewAsList: "Reba nk'urutonde",
      undo: "Ibanziriza",
      openDetails: "Reba ibisobanuro byose",
      hireAgent: "Reba umwirondoro & ufate gahunda",
      playVideo: "Reba videwo",
      fullscreen: "Ekrani yose",
      closeFullscreen: "Funga",
      photoOf: "{current} / {total}",
      makaugHelp: "Ubufasha bwa MakaUG",
      whatsappListing: "WhatsApp iyi nzu",
      swipeLeftShort: "Simbuka",
      swipeRightShort: "Ibisobanuro",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Ukeneye ubufasha bwa MakaUG? Andika kuri WhatsApp",
      videoBadge: "Videwo"
    },
    sm: {
      shuffle: "Shuffle",
      list: "Liiska",
      skip: "Ka bood",
      details: "Faahfaahin",
      viewProfile: "Eeg Wakiilka",
      swipeHint: "Bidix u jiid si aad uga booddo · midig si aad u aragto faahfaahin",
      swipeHintAgent: "Bidix u jiid si aad uga booddo · midig si aad u aragto wakiilka",
      stampSkip: "KA BOOD",
      stampDetails: "FAAHFAAHIN",
      stampProfile: "WAKIIL",
      cardOf: "{current} ka mid ah {total}",
      foundOnline: "Laga Helay Internetka",
      registeredAgent: "Wakiilka Diiwaangashan ee MakaUG",
      directOwner: "Milkiilaha Tooska ah",
      verifiedAgent: "Wakiilka Diiwaangashan ee MakaUG",
      bookOrProfile: "Ballanso / Xogta",
      viewsOne: "1 aragti",
      viewsMany: "{n} aragti",
      engagementsOne: "1 falcelin",
      engagementsMany: "{n} falcelin",
      activeListingsOne: "1 hanti firfircoon",
      activeListingsMany: "{n} hanti firfircoon",
      sellsIn: "Wuxuu ka iibiyaa",
      backToShuffle: "Ku noqo Shuffle",
      backToShuffleProgress: "Ku noqo Shuffle ({current}/{total})",
      backToShufflePrompt: "Ma dhammaysay eegista hantidan? Si toos ah ugu noqo Shuffle.",
      backToShuffleAgentPrompt: "Ma rabtaa inaad aragto wakiillo kale? Ku noqo halkii aad maraysay.",
      endTitleProperties: "Waxaad aragtay dhammaan {total} hanti ee halkan",
      endSubtitleProperties: "Isku day aag kale oo dhow, beddel shaandhaynta, ama dib u bilow Shuffle.",
      endTitleAgents: "Waxaad aragtay dhammaan {total} wakiil ee halkan",
      endSubtitleAgents: "Ka raadi wakiillo degmo kale, beddel shaandhaynta, ama dib u bilow Shuffle.",
      recommendedAreas: "Aagagga lagu taliyay",
      recommendedDistricts: "Ka raadi wakiillo degmo ahaan",
      shuffleAgain: "Dib u bilow Shuffle",
      adjustFilters: "Beddel shaandhaynta",
      viewAsList: "U arag liis ahaan",
      undo: "Kii hore",
      openDetails: "Arag faahfaahinta buuxda",
      hireAgent: "Arag xogta & ballanso",
      playVideo: "Daawo muuqaal",
      fullscreen: "Shaashad buuxda",
      closeFullscreen: "Xir",
      photoOf: "{current} / {total}",
      makaugHelp: "Caawimaadda MakaUG",
      whatsappListing: "WhatsApp gurigan",
      swipeLeftShort: "Ka bood",
      swipeRightShort: "Faahfaahin",
      backChip: "Shuffle {current}/{total}",
      needMakaugHelp: "Ma u baahan tahay caawimaadda MakaUG? WhatsApp",
      videoBadge: "Muuqaal"
    },
    am: {
      shuffle: "Shuffle",
      list: "ዝርዝር",
      skip: "ዝለል",
      details: "ዝርዝር መረጃ",
      viewProfile: "ወኪል ይመልከቱ",
      swipeHint: "ለመዝለል ወደ ግራ ያንሸራትቱ · ለዝርዝር ወደ ቀኝ",
      swipeHintAgent: "ለመዝለል ወደ ግራ ያንሸራትቱ · ወኪል ለማየት ወደ ቀኝ",
      stampSkip: "ዝለል",
      stampDetails: "ዝርዝር",
      stampProfile: "ወኪል",
      cardOf: "{current} ከ {total}",
      foundOnline: "በመስመር ላይ ተገኝቷል",
      registeredAgent: "የMakaUG የተመዘገበ ወኪል",
      directOwner: "ቀጥታ ባለቤት",
      verifiedAgent: "የMakaUG የተመዘገበ ወኪል",
      bookOrProfile: "ቀጠሮ / መገለጫ",
      viewsOne: "1 እይታ",
      viewsMany: "{n} እይታዎች",
      engagementsOne: "1 መስተጋብር",
      engagementsMany: "{n} መስተጋብሮች",
      activeListingsOne: "1 ንቁ ንብረት",
      activeListingsMany: "{n} ንቁ ንብረቶች",
      sellsIn: "የሚሸጥባቸው አካባቢዎች",
      backToShuffle: "ወደ Shuffle ተመለስ",
      backToShuffleProgress: "ወደ Shuffle ተመለስ ({current}/{total})",
      backToShufflePrompt: "ይህን ንብረት አይተው ጨርሰዋል? ወደ Shuffle ይመለሱ።",
      backToShuffleAgentPrompt: "ተጨማሪ ወኪሎችን ማየት ይፈልጋሉ? ካቆሙበት ይቀጥሉ።",
      endTitleProperties: "እዚህ ያሉትን ሁሉንም {total} ንብረቶች አይተዋል",
      endSubtitleProperties: "በአቅራቢያ ያለ ሌላ አካባቢ ይሞክሩ፣ ማጣሪያዎችን ያስተካክሉ ወይም እንደገና Shuffle ያድርጉ።",
      endTitleAgents: "እዚህ ያሉትን ሁሉንም {total} ወኪሎች አይተዋል",
      endSubtitleAgents: "በሌላ ወረዳ ውስጥ ወኪሎችን ይፈልጉ፣ ማጣሪያዎችን ያስተካክሉ ወይም እንደገና Shuffle ያድርጉ።",
      recommendedAreas: "የሚመከሩ አካባቢዎች",
      recommendedDistricts: "ወኪሎችን በወረዳ ይፈልጉ",
      shuffleAgain: "እንደገና Shuffle",
      adjustFilters: "ማጣሪያዎችን ያስተካክሉ",
      viewAsList: "እንደ ዝርዝር ይመልከቱ",
      undo: "ቀዳሚ",
      openDetails: "ሙሉ ዝርዝር ይመልከቱ",
      hireAgent: "መገለጫ ይመልከቱ እና ቀጠሮ ይያዙ",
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
      viewProfile: "عرض الوكيل",
      swipeHint: "اسحب يساراً للتخطّي · ويميناً للتفاصيل",
      swipeHintAgent: "اسحب يساراً للتخطّي · ويميناً لعرض الوكيل",
      stampSkip: "تخطّي",
      stampDetails: "التفاصيل",
      stampProfile: "الوكيل",
      cardOf: "{current} من {total}",
      foundOnline: "وُجد عبر الإنترنت",
      registeredAgent: "وكيل مسجّل في MakaUG",
      directOwner: "المالك مباشرة",
      verifiedAgent: "وكيل مسجّل في MakaUG",
      bookOrProfile: "حجز / الملف",
      viewsOne: "مشاهدة واحدة",
      viewsMany: "{n} مشاهدة",
      engagementsOne: "تفاعل واحد",
      engagementsMany: "{n} تفاعل",
      activeListingsOne: "عقار واحد نشط",
      activeListingsMany: "{n} عقاراً نشطاً",
      sellsIn: "يعمل في",
      backToShuffle: "العودة إلى التصفّح السريع",
      backToShuffleProgress: "العودة إلى التصفّح السريع ({current}/{total})",
      backToShufflePrompt: "انتهيت من معاينة هذا العقار؟ ارجع مباشرة إلى بطاقات التصفّح.",
      backToShuffleAgentPrompt: "تريد مقارنة المزيد من الوكلاء؟ ارجع من حيث توقفت.",
      endTitleProperties: "شاهدت جميع العقارات ({total}) هنا",
      endSubtitleProperties: "جرّب منطقة مقترحة قريبة، أو عدّل الفلاتر، أو ابدأ التصفّح السريع مجدداً.",
      endTitleAgents: "شاهدت جميع الوكلاء ({total}) هنا",
      endSubtitleAgents: "استكشف وكلاء في منطقة أخرى، أو عدّل الفلاتر، أو ابدأ مجدداً.",
      recommendedAreas: "مناطق مقترحة للاستكشاف",
      recommendedDistricts: "استكشف الوكلاء حسب المنطقة",
      shuffleAgain: "تصفّح مجدداً",
      adjustFilters: "تعديل الفلاتر",
      viewAsList: "عرض كقائمة",
      undo: "السابق",
      openDetails: "عرض كل التفاصيل",
      hireAgent: "عرض الملف والحجز",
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

  function computeRecommendedAgentDistricts(allAgents, { excludeDistrict, limit = 6 } = {}) {
    const norm = (s) => String(s || "").trim().toLowerCase();
    const ex = norm(excludeDistrict);
    const counts = new Map();
    const names = new Map();

    (Array.isArray(allAgents) ? allAgents : []).forEach((agent) => {
      if (!agent) return;
      const list = []
        .concat(Array.isArray(agent.service_districts) ? agent.service_districts : [])
        .concat(Array.isArray(agent.districts_covered) ? agent.districts_covered : [])
        .concat(Array.isArray(agent.listing_districts) ? agent.listing_districts : []);
      const unique = new Set(list.map((d) => String(d || "").trim()).filter(Boolean));
      unique.forEach((d) => {
        const key = norm(d);
        if (!key || (ex && key === ex)) return;
        counts.set(key, (counts.get(key) || 0) + 1);
        if (!names.has(key)) names.set(key, d);
      });
    });

    const ranked = Array.from(counts.entries())
      .map(([key, count]) => ({ name: names.get(key), count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, limit);

    if (ranked.length >= 3) return ranked;
    for (const d of ["Kampala", "Wakiso", "Entebbe", "Mukono", "Jinja", "Mbarara"]) {
      if (ranked.length >= limit) break;
      if (norm(d) === ex || ranked.some((r) => norm(r.name) === norm(d))) continue;
      ranked.push({ name: d, count: 0 });
    }
    return ranked;
  }

  // In-memory deck state per category/scope
  const decks = Object.create(null);

  function getDeckState(scope) {
    if (!decks[scope]) {
      decks[scope] = {
        scope,
        kind: scope === "brokers" ? "agent" : "property",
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

  function formatActiveListingsLabel(n) {
    const num = Math.max(0, Number(n) || 0);
    return num === 1 ? t("activeListingsOne") : t("activeListingsMany", { n: num.toLocaleString() });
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

  function getAgentViewsTotal(agent) {
    if (!agent) return 0;
    const serverViews = Math.max(0, Number(agent.profile_views_count || 0) || 0);
    const localViews = typeof window !== "undefined" && typeof window.getBrokerProfileViewCount === "function"
      ? Math.max(0, Number(window.getBrokerProfileViewCount(agent.id) || 0) || 0)
      : 0;
    return Math.max(serverViews, localViews);
  }

  function getAgentEngagementTotal(agent) {
    if (!agent) return 0;
    return Math.max(0, Number(agent.engagement_count || 0) || 0);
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

  function syncAgentMetricDom(agentId, viewsCount, engagementCount) {
    if (typeof document === "undefined" || !agentId) return;
    const aid = String(agentId);
    if (Number.isFinite(Number(viewsCount))) {
      document.querySelectorAll('[data-agent-views-count="' + aid + '"]').forEach((el) => {
        el.textContent = formatViewsLabel(viewsCount);
      });
      document.querySelectorAll('[data-agent-views-num="' + aid + '"]').forEach((el) => {
        el.textContent = Number(viewsCount).toLocaleString();
      });
    }
    if (Number.isFinite(Number(engagementCount))) {
      document.querySelectorAll('[data-agent-engagements-count="' + aid + '"]').forEach((el) => {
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

  function recordShuffleAgentView(agent, source = "mobile_shuffle_agent_card") {
    if (!agent || !agent.id) return false;
    const isNew = markCardSeen("agent", agent.id);
    if (!isNew) return false;

    const nextLocal = getAgentViewsTotal(agent) + 1;
    agent.profile_views_count = nextLocal;
    if (typeof window !== "undefined" && typeof window.recordBrokerProfileView === "function") {
      try { window.recordBrokerProfileView(agent.id); } catch (_) {}
    }
    syncAgentMetricDom(agent.id, nextLocal, agent.engagement_count);

    if (typeof window !== "undefined" && typeof window.trackEvent === "function") {
      try {
        window.trackEvent("broker_profile_view", {
          agent_id: String(agent.id),
          broker_id: String(agent.id),
          source,
          surface: "mobile_shuffle"
        });
      } catch (_) {}
    }

    postMetric("/api/agents/" + encodeURIComponent(agent.id) + "/view", {
      source,
      surface: "mobile_shuffle",
      session_id: getShuffleSessionId(),
      page_path: typeof window !== "undefined" ? window.location.pathname : "/brokers"
    }).then((res) => {
      const serverViews = res?.data?.profile_views_count;
      const serverEng = res?.data?.engagement_count;
      if (Number.isFinite(Number(serverViews))) {
        agent.profile_views_count = Math.max(Number(agent.profile_views_count || 0), Number(serverViews));
      }
      if (Number.isFinite(Number(serverEng))) {
        agent.engagement_count = Math.max(Number(agent.engagement_count || 0), Number(serverEng));
      }
      syncAgentMetricDom(agent.id, agent.profile_views_count, agent.engagement_count);
    });
    return true;
  }

  function recordShuffleAgentEngagement(agent, action, extra = {}) {
    if (!agent || !agent.id) return;
    agent.engagement_count = getAgentEngagementTotal(agent) + 1;
    syncAgentMetricDom(agent.id, getAgentViewsTotal(agent), agent.engagement_count);

    if (typeof window !== "undefined" && typeof window.trackEvent === "function") {
      try {
        window.trackEvent("broker_engagement", {
          agent_id: String(agent.id),
          broker_id: String(agent.id),
          action,
          surface: "mobile_shuffle",
          ...extra
        });
      } catch (_) {}
    }

    postMetric("/api/agents/" + encodeURIComponent(agent.id) + "/engagement", {
      action,
      direction: extra.direction || "",
      source: extra.source || "mobile_shuffle_agents",
      surface: "mobile_shuffle",
      session_id: getShuffleSessionId(),
      page_path: typeof window !== "undefined" ? window.location.pathname : "/brokers"
    }).then((res) => {
      const serverViews = res?.data?.profile_views_count;
      const serverEng = res?.data?.engagement_count;
      if (Number.isFinite(Number(serverViews))) {
        agent.profile_views_count = Math.max(Number(agent.profile_views_count || 0), Number(serverViews));
      }
      if (Number.isFinite(Number(serverEng))) {
        agent.engagement_count = Math.max(Number(agent.engagement_count || 0), Number(serverEng));
      }
      syncAgentMetricDom(agent.id, agent.profile_views_count, agent.engagement_count);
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
        if (scope === "brokers") {
          renderAgentShuffleOrList(state.items);
        } else {
          renderPropertyShuffleOrList(scope, state.items, state.options);
        }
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

  function buildAgentCardHtml(agent, state) {
    const dir = isRtlLang() ? "rtl" : "ltr";
    const total = state.items.length;
    const currentNum = Math.min(state.index + 1, total);
    const pct = total > 0 ? Math.round((currentNum / total) * 100) : 100;
    const hasNext = state.index + 1 < total;

    const name = String(agent.name || agent.full_name || agent.display_name || "MakaUG Agent");
    const rawCompany = String(agent.company || agent.company_name || "").trim();
    const company = rawCompany.toLowerCase() === name.toLowerCase() ? "" : rawCompany;
    const rawPhoto = agent.photo || agent.profile_photo_url || "";
    const photo = rawPhoto && typeof window !== "undefined" && typeof window.publicImageSrc === "function"
      ? window.publicImageSrc(rawPhoto)
      : (rawPhoto || ("https://ui-avatars.com/api/?name=" + encodeURIComponent(name) + "&background=dcfce7&color=166534&size=400"));
    const isLogo = agent.profile_photo_kind === "logo";
    const areas = []
      .concat(Array.isArray(agent.service_districts) ? agent.service_districts : [])
      .concat(Array.isArray(agent.districts_covered) ? agent.districts_covered : [])
      .concat(Array.isArray(agent.listing_districts) ? agent.listing_districts : [])
      .map((a) => String(a || "").trim())
      .filter(Boolean);
    const uniqueAreas = Array.from(new Set(areas)).slice(0, 5);
    const activeListings = Math.max(0, Number(agent.listings ?? agent.listings_count ?? 0) || 0);
    const bio = typeof window !== "undefined" && typeof window.publicBrokerBio === "function"
      ? window.publicBrokerBio(agent)
      : String(agent.bio_display || agent.bio || "").trim();
    const views = getAgentViewsTotal(agent);
    const engagements = getAgentEngagementTotal(agent);

    return (
      '<div dir="' + dir + '" data-shuffle-active-deck="brokers" data-shuffle-variant="' + escapeHtml(getShuffleVariant()) + '">' +
        '<div class="mk-shuffle-topbar">' +
          '<span class="mk-shuffle-progress-pill" data-shuffle-progress>' +
            '<i class="fas fa-user-tie" aria-hidden="true"></i> ' +
            escapeHtml(t("cardOf", { current: currentNum, total })) +
          "</span>" +
          '<span class="mk-shuffle-hint-text">' + escapeHtml(t("swipeHintAgent")) + "</span>" +
        "</div>" +
        '<div class="mk-shuffle-progress-bar"><div class="mk-shuffle-progress-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="mk-shuffle-stack">' +
          (hasNext ? '<div class="mk-shuffle-peek-card" aria-hidden="true"></div>' : "") +
          '<article class="mk-shuffle-card" data-shuffle-card="agent" data-agent-id="' + escapeHtml(agent.id) + '">' +
            '<div class="mk-shuffle-media mk-shuffle-media-agent" data-shuffle-open-trigger="1">' +
              '<img src="' + escapeHtml(photo) + '" alt="' + escapeHtml(name) + '" class="' + (isLogo ? "is-logo" : "") + '" decoding="async">' +
              '<div class="mk-shuffle-media-scrim"></div>' +
              '<div class="mk-shuffle-stamp mk-shuffle-stamp-skip" data-stamp-skip>' + escapeHtml(t("stampSkip")) + "</div>" +
              '<div class="mk-shuffle-stamp mk-shuffle-stamp-details" data-stamp-details>' + escapeHtml(t("stampProfile")) + "</div>" +
              '<div class="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 z-[4]">' +
                '<span class="mk-shuffle-origin-badge is-registered" data-shuffle-sticker="verified_agent"><i class="fas fa-shield-halved" aria-hidden="true"></i> ' + escapeHtml(t("verifiedAgent")) + "</span>" +
                '<span class="mk-shuffle-views-pill"><i class="fas fa-eye" aria-hidden="true"></i> <span data-agent-views-count="' + escapeHtml(agent.id) + '">' + escapeHtml(formatViewsLabel(views)) + "</span></span>" +
              "</div>" +
              '<div class="absolute bottom-3 left-3 right-3 z-[4] text-white">' +
                '<h3 class="text-xl font-black leading-tight drop-shadow">' + escapeHtml(name) + "</h3>" +
                (company ? '<p class="text-xs font-semibold text-green-100 mt-0.5 truncate">' + escapeHtml(company) + "</p>" : "") +
              "</div>" +
            "</div>" +
            '<div class="mk-shuffle-body">' +
              '<div class="flex flex-wrap items-center gap-2">' +
                '<span class="inline-flex items-center gap-1.5 rounded-full bg-green-50 border border-green-200 px-3 py-1 text-xs font-extrabold text-green-800"><i class="fas fa-house text-green-700"></i> ' + escapeHtml(formatActiveListingsLabel(activeListings)) + "</span>" +
                '<span class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-bold text-amber-800"><i class="fas fa-bolt text-amber-600"></i> <span data-agent-engagements-count="' + escapeHtml(agent.id) + '">' + escapeHtml(formatEngagementsLabel(engagements)) + "</span></span>" +
              "</div>" +
              (uniqueAreas.length
                ? '<div class="mt-3"><div class="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1.5">' + escapeHtml(t("sellsIn")) + '</div><div class="flex flex-wrap gap-1.5">' +
                    uniqueAreas.map((a) => '<span class="rounded-full bg-gray-100 text-gray-800 px-2.5 py-1 text-xs font-semibold">' + escapeHtml(a) + "</span>").join("") +
                  "</div></div>"
                : "") +
              (bio ? '<p class="mt-3 text-xs text-gray-600 leading-relaxed line-clamp-3">' + escapeHtml(bio) + "</p>" : "") +
            "</div>" +
          "</article>" +
        "</div>" +
        '<div class="mk-shuffle-actions">' +
          '<button type="button" class="mk-shuffle-btn mk-shuffle-btn-undo" data-shuffle-action="undo" ' + (state.index <= 0 ? "disabled" : "") + ' title="' + escapeHtml(t("undo")) + '" aria-label="' + escapeHtml(t("undo")) + '">' +
            '<i class="fas fa-rotate-left" aria-hidden="true"></i>' +
          "</button>" +
          '<button type="button" class="mk-shuffle-btn mk-shuffle-btn-skip" data-shuffle-action="skip">' +
            '<i class="fas fa-xmark" aria-hidden="true"></i> <span>' + escapeHtml(t("skip")) + "</span>" +
          "</button>" +
          '<button type="button" class="mk-shuffle-btn mk-shuffle-btn-details" data-shuffle-action="details">' +
            '<span>' + escapeHtml(t("viewProfile")) + '</span> <i class="fas fa-arrow-right" aria-hidden="true"></i>' +
          "</button>" +
        "</div>" +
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

  function buildEndOfDeckHtml(state) {
    const dir = isRtlLang() ? "rtl" : "ltr";
    const total = state.items.length;
    const isAgent = state.kind === "agent";
    const title = isAgent ? t("endTitleAgents", { total }) : t("endTitleProperties", { total });
    const subtitle = isAgent ? t("endSubtitleAgents") : t("endSubtitleProperties");

    let chips = [];
    if (isAgent) {
      const allAgents = typeof window !== "undefined" && typeof window.getBrokerDirectory === "function" ? window.getBrokerDirectory() : state.items;
      const distSelect = typeof document !== "undefined" ? document.getElementById("broker-district-f") : null;
      chips = computeRecommendedAgentDistricts(allAgents, { excludeDistrict: distSelect?.value || "", limit: 6 });
    } else {
      const allListings = typeof window !== "undefined" && typeof window.getPublicListings === "function" ? window.getPublicListings() : state.items;
      chips = computeRecommendedAreas(allListings, {
        category: state.scope,
        excludeArea: currentAreaQueryForCategory(state.scope),
        limit: 6
      });
    }

    return (
      '<div class="mk-shuffle-end-card" dir="' + dir + '" data-shuffle-end-of-deck="' + escapeHtml(state.scope) + '">' +
        '<div class="w-12 h-12 mx-auto rounded-full bg-green-100 text-green-700 flex items-center justify-center text-xl mb-3"><i class="fas fa-check"></i></div>' +
        '<h3 class="text-lg font-black text-gray-900">' + escapeHtml(title) + "</h3>" +
        '<p class="text-sm text-gray-600 mt-1.5">' + escapeHtml(subtitle) + "</p>" +
        '<div class="mt-5 text-left">' +
          '<div class="text-xs font-extrabold uppercase tracking-wide text-gray-500 mb-2 text-center">' + escapeHtml(isAgent ? t("recommendedDistricts") : t("recommendedAreas")) + "</div>" +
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
    if (state.kind === "agent") {
      const distSelect = document.getElementById("broker-district-f");
      const qInput = document.getElementById("broker-q-f");
      if (distSelect) {
        const opt = Array.from(distSelect.options || []).find((o) => String(o.value || "").toLowerCase() === areaName.toLowerCase());
        if (opt) {
          distSelect.value = opt.value;
          if (typeof window.applyBrokerFilters === "function") window.applyBrokerFilters();
        } else if (qInput) {
          qInput.value = areaName;
          if (typeof window.filterBrokers === "function") window.filterBrokers(areaName);
        }
      }
      state.index = 0;
      return;
    }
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
    return /^\/(?:short-term\/|off-plan\/|agents?\/)/.test(current);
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

  function openAgentFromShuffle(agent, state, actionName = "swipe_right") {
    if (!agent || !agent.id) return;
    recordShuffleAgentEngagement(agent, actionName, {
      direction: actionName === "swipe_right" ? "right" : "tap",
      source: "mobile_shuffle_brokers"
    });
    saveShuffleSession({
      kind: "agent",
      scope: "brokers",
      index: state.index,
      total: state.items.length,
      agentId: String(agent.id),
      ids: state.items.map((x) => String(x.id)),
      returnUrl: currentReturnUrl(),
      savedAt: Date.now()
    });
    const href = agentProfileHref(agent);
    if (!canShowInlineAgentProfile()) {
      goToHref(href);
      return;
    }
    if (typeof window !== "undefined" && typeof window.openBrokerProfile === "function") {
      Promise.resolve(window.openBrokerProfile(agent.id)).then(() => {
        const profile = document.getElementById("page-broker-profile");
        const opened = profile && profile.classList.contains("active");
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
      if (state.kind === "agent") {
        recordShuffleAgentEngagement(currentItem, "swipe_left", { direction: "left" });
      } else {
        recordShufflePropertyEngagement(currentItem, "swipe_left", { direction: "left" });
      }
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
        if (state.kind === "agent") {
          openAgentFromShuffle(currentItem, state, actionName);
        } else {
          openPropertyFromShuffle(currentItem, state, actionName);
        }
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
          const targetId = state.kind === "agent" ? "broker-q-f" : (state.scope + "-location-f");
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
          if (state.kind === "agent") {
            renderAgentShuffleOrList(state.items);
          } else {
            renderPropertyShuffleOrList(state.scope, state.items, state.options);
          }
        });
      });
      return;
    }

    const currentItem = state.items[state.index];
    box.innerHTML = state.kind === "agent"
      ? buildAgentCardHtml(currentItem, state)
      : buildPropertyCardHtml(currentItem, state);

    // Count this card coming into view as a real view!
    if (state.kind === "agent") {
      recordShuffleAgentView(currentItem, "mobile_shuffle_agent_card");
    } else {
      recordShufflePropertyView(currentItem, "mobile_shuffle_" + state.scope);
    }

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
    if (!grid) return false;

    const state = getDeckState(category);
    const internal = Array.isArray(list) && list === state.items && options === state.options && Array.isArray(state.sourceItems);
    const sourceItems = internal ? state.sourceItems : (Array.isArray(list) ? list.slice() : []);
    state.sourceItems = sourceItems;
    state.options = options || {};
    const wantsShuffle = isMobileViewport() && getViewMode(category) === "shuffle" && sourceItems.length > 0;
    let deckItems = sourceItems.slice();

    if (wantsShuffle) {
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

  function renderAgentShuffleOrList(list) {
    if (typeof document === "undefined") return false;
    syncBodyVariantAndHelpLabel();
    const grid = document.getElementById("brokers-grid");
    if (!grid) return false;

    const state = getDeckState("brokers");
    const nextIds = (Array.isArray(list) ? list : []).map((x) => String(x?.id || "")).join(",");
    const prevIds = state.items.map((x) => String(x?.id || "")).join(",");
    state.items = Array.isArray(list) ? list.slice() : [];
    if (nextIds !== prevIds) {
      const savedSession = loadShuffleSession();
      if (savedSession && savedSession.kind === "agent" && Number.isFinite(Number(savedSession.index))) {
        state.index = Math.min(Math.max(0, Number(savedSession.index)), Math.max(0, state.items.length - 1));
      } else {
        state.index = 0;
      }
    }

    ensureToggleMounted("brokers", grid);
    const box = ensureShuffleContainer("brokers", grid);
    const useShuffle = isMobileViewport() && getViewMode("brokers") === "shuffle" && state.items.length > 0;
    state.active = useShuffle;

    if (useShuffle && box) {
      grid.classList.add("hidden");
      document.body.classList.add("mk-shuffle-active");
      renderDeckBox(box, state);
      const restoreSession = loadShuffleSession();
      if (restoreSession && restoreSession.restoreScroll) {
        restoreSession.restoreScroll = false;
        saveShuffleSession(restoreSession);
        setTimeout(() => {
          const host = document.getElementById("mk-shuffle-toggle-host-brokers") || box;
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
    } else if (session.kind === "agent" && session.agentId) {
      postMetric("/api/agents/" + encodeURIComponent(session.agentId) + "/engagement", {
        action: "back_to_shuffle",
        source: "profile_back_to_shuffle",
        surface: "mobile_shuffle",
        session_id: getShuffleSessionId()
      });
    }

    const targetScope = session.scope || (session.kind === "agent" ? "brokers" : "sale");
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
      brokers: "/brokers",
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
      if (targetScope === "brokers") {
        renderAgentShuffleOrList(state.items);
      } else {
        renderPropertyShuffleOrList(targetScope, state.items, state.options);
      }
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
          if (scope === "brokers") renderAgentShuffleOrList(state.items);
          else renderPropertyShuffleOrList(scope, state.items, state.options);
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
        if (scope === "brokers") renderAgentShuffleOrList(state.items);
        else renderPropertyShuffleOrList(scope, state.items, state.options);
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
    computeRecommendedAgentDistricts,
    getDeckState,
    renderPropertyShuffleOrList,
    renderAgentShuffleOrList,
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
    recordShuffleAgentView,
    recordShuffleAgentEngagement,
    formatViewsLabel,
    formatEngagementsLabel
  };
});
