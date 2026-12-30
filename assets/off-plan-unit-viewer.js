(function () {
  'use strict';

  /* Savanna Rise Apartments (30 Dec 2026): pictures on the amenity tiles, and one
   * viewer per home where the floor plan and the walk-around are joined.
   * The viewer has three layouts for review: ?viewer=a (default), b or c. */

  var SLUG = 'savanna-rise';
  var IMG = '/assets/off-plan/savanna-rise/amenities/';
  var TOUR = '/off-plan/savanna-rise/tour';
  var LANGS = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];

  function lang() {
    var code = String(document.documentElement.lang || 'en').toLowerCase().split('-')[0];
    return LANGS.indexOf(code) >= 0 ? code : 'en';
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ── words ─────────────────────────────────────────────────────────────── */
  var T = {
    en: { artist: "Artist's impression", floorPlan: 'Floor plan', walk: 'Walk around', walkIt: 'Walk around it yourself', planAndWalk: 'Floor plan & walk-around', tapRoom: 'Tap a room on the plan to walk into it.', youAreHere: 'You are here', lower: 'Lower floor', top: 'Top floor', enquire: 'Enquire about this home', close: 'Close', rooms: 'Rooms', backToPlan: 'Back to the floor plan', walkFromHere: 'Walk around from here', hintWalk: 'Walk to any room, or tap a room on the plan.', concept: "From makaug's concept model of the developer's plan. Finishes and exact dimensions follow the signed agreement." },
    lg: { artist: "Ekifaananyi ky'omukubi", floorPlan: 'Pulaani y’ennyumba', walk: 'Tambulatambula munda', walkIt: 'Tambulatambula munda wekka', planAndWalk: 'Pulaani n’okutambulatambula munda', tapRoom: 'Nyiga ekisenge ku pulaani okuyingira omwo.', youAreHere: 'Oli wano', lower: 'Mwaliiro ogwa wansi', top: 'Mwaliiro ogwa waggulu', enquire: 'Buuza ku nnyumba eno', close: 'Ggalawo', rooms: 'Ebisenge', backToPlan: 'Ddayo ku pulaani', walkFromHere: 'Tambulatambula okuva wano', hintWalk: 'Tambula mu kisenge kyonna, oba nyiga ekisenge ku pulaani.', concept: 'Kiva mu kifaananyi kya makaug ekya pulaani y’omuzimbi. Ebintu ebirimu n’ebipimo ebituufu bigoberera endagaano eriko omukono.' },
    sw: { artist: 'Mchoro wa msanii', floorPlan: 'Mpango wa nyumba', walk: 'Tembea ndani', walkIt: 'Tembea ndani mwenyewe', planAndWalk: 'Mpango wa nyumba na matembezi', tapRoom: 'Gusa chumba kwenye mpango ili kuingia humo.', youAreHere: 'Uko hapa', lower: 'Ghorofa ya chini', top: 'Ghorofa ya juu', enquire: 'Ulizia kuhusu nyumba hii', close: 'Funga', rooms: 'Vyumba', backToPlan: 'Rudi kwenye mpango', walkFromHere: 'Tembea ndani kuanzia hapa', hintWalk: 'Tembea hadi chumba chochote, au gusa chumba kwenye mpango.', concept: 'Kutoka kwenye modeli ya dhana ya makaug ya mpango wa msanidi. Mapambo na vipimo halisi hufuata mkataba uliotiwa saini.' },
    ac: { artist: 'Cal ma lacoc oguro', floorPlan: 'Plan me ot', walk: 'Wot i ot', walkIt: 'Wot i ot keni', planAndWalk: 'Plan me ot ki wot iye', tapRoom: 'Gudu kicika i plan me donyo iye.', youAreHere: 'Itye kany', lower: 'Gorofa me piny', top: 'Gorofa me malo', enquire: 'Peny pi ot man', close: 'Lor', rooms: 'Kicika', backToPlan: 'Dok i plan me ot', walkFromHere: 'Wot i ot nia ki kany', hintWalk: 'Wot i kicika mo keken, onyo gudu kicika i plan.', concept: 'Oa ki i model me makaug me plan pa lagedo. Jami ma iye ki pimo kikome lubo cik ma kiketo cing iye.' },
    ny: { artist: "Ekisisani ky'omushori", floorPlan: 'Puraani y’enju', walk: 'Tamburatambura omu nju', walkIt: 'Tamburatambura omu nju iwe wenka', planAndWalk: 'Puraani n’okutamburatambura omu nju', tapRoom: 'Koona aha kishengye aha puraani kutaaha omurikyo.', youAreHere: 'Ori aha', lower: 'Gorofa y’ahansi', top: 'Gorofa y’ahaiguru', enquire: 'Buuza aha nju egi', close: 'Kingaho', rooms: 'Ebishengye', backToPlan: 'Garuka aha puraani', walkFromHere: 'Tamburatambura kuruga aha', hintWalk: 'Tambura oze omu kishengye kyona, nari okoone aha kishengye aha puraani.', concept: 'Nikuruga omu kisisani kya makaug ekya puraani y’omwombeki. Ebirimu n’ebipimo eby’amazima nibigyendera aha ndagaano eshozirweho.' },
    rn: { artist: "Igishushanyo c'umuhanzi", floorPlan: 'Igishushanyo c’inzu', walk: 'Gutembera mu nzu', walkIt: 'Tembera mu nzu wewe nyene', planAndWalk: 'Igishushanyo n’ugutembera mu nzu', tapRoom: 'Kora ku cumba kiri ku gishushanyo kwinjira muri co.', youAreHere: 'Uri hano', lower: 'Igorofa yo hepfo', top: 'Igorofa yo hejuru', enquire: 'Baza kuri iyi nzu', close: 'Funga', rooms: 'Ivyumba', backToPlan: 'Subira ku gishushanyo', walkFromHere: 'Tembera mu nzu uhereye hano', hintWalk: 'Genda mu cumba ico ari co cose, canke ukore ku cumba kiri ku gishushanyo.', concept: 'Bivuye mu kigereranyo ca makaug c’igishushanyo c’umwubatsi. Ibirimwo n’ingero nyazo bikurikiza amasezerano yashizweko umukono.' },
    sm: { artist: "Ekifaananyi ky'omukubi", floorPlan: 'Pulaani y’enyumba', walk: 'Tambulatambula munda', walkIt: 'Tambulatambula munda wemwene', planAndWalk: 'Pulaani n’okutambulatambula munda', tapRoom: 'Nyiga ekisenge ku pulaani okwingira omwo.', youAreHere: 'Oli wano', lower: 'Mwaliiro ogwa wansi', top: 'Mwaliiro ogwa waggulu', enquire: 'Buuza ku nyumba eno', close: 'Ggalawo', rooms: 'Ebisenge', backToPlan: 'Ddayo ku pulaani', walkFromHere: 'Tambulatambula okuva wano', hintWalk: 'Tambula mu kisenge kyonna, oba nyiga ekisenge ku pulaani.', concept: 'Kiva mu kifaananyi kya makaug ekya pulaani y’omwombeki. Ebiri munda n’ebipimo ebituufu bigoberera endagaano eriko omukono.' },
    am: { artist: 'የአርቲስት ሥዕላዊ መግለጫ', floorPlan: 'የወለል ንድፍ', walk: 'በውስጥ ይዘዋወሩ', walkIt: 'በራስዎ በውስጥ ይዘዋወሩ', planAndWalk: 'የወለል ንድፍ እና በውስጥ መዘዋወር', tapRoom: 'ወደ ክፍሉ ለመግባት በንድፉ ላይ ክፍሉን ይንኩ።', youAreHere: 'እርስዎ እዚህ ነዎት', lower: 'የታችኛው ፎቅ', top: 'የላይኛው ፎቅ', enquire: 'ስለዚህ ቤት ይጠይቁ', close: 'ዝጋ', rooms: 'ክፍሎች', backToPlan: 'ወደ ወለል ንድፉ ተመለስ', walkFromHere: 'ከዚህ ጀምሮ በውስጥ ይዘዋወሩ', hintWalk: 'ወደ ማንኛውም ክፍል ይሂዱ፣ ወይም በንድፉ ላይ ክፍል ይንኩ።', concept: 'ከገንቢው ንድፍ የተሰራ የማካዩግ ጽንሰ-ሞዴል። ማጠናቀቂያዎች እና ትክክለኛ ልኬቶች የተፈረመውን ውል ይከተላሉ።' },
    ar: { artist: 'تصور فني', floorPlan: 'مخطط الطابق', walk: 'تجوّل في الداخل', walkIt: 'تجوّل بنفسك', planAndWalk: 'المخطط والتجول في الداخل', tapRoom: 'انقر على غرفة في المخطط لتدخل إليها.', youAreHere: 'أنت هنا', lower: 'الطابق السفلي', top: 'الطابق العلوي', enquire: 'استفسر عن هذا المنزل', close: 'إغلاق', rooms: 'الغرف', backToPlan: 'العودة إلى المخطط', walkFromHere: 'تجوّل في الداخل من هنا', hintWalk: 'انتقل إلى أي غرفة، أو انقر على غرفة في المخطط.', concept: 'من نموذج makaug التصوري لمخطط المطوّر. التشطيبات والأبعاد الدقيقة تخضع لعقد البيع الموقّع.' }
  };
  function t(key) { return (T[lang()] && T[lang()][key]) || T.en[key] || key; }

  /* Amenity pictures, in the order the developer lists the amenities. */
  var AMENITY_IMAGES = ['pool', 'gym', 'play', 'conference', 'lifts', 'card-access', 'generator', 'security', 'parking', 'kitchen', 'balcony', 'staff-room'];
  var AMENITY_LABELS = {
    lg: ['Ekidiba ky’okuwugira mu luggya olulongoose', 'Ekifo ky’okukolera dduyiro ekirimu byonna', 'Ekifo abaana we bazannyira', 'Ebisenge eby’enkungaana', 'Amadaala agatambuza amangu', 'Kaadi emu eggulawo omulyango, amadaala n’ebisenge eby’awamu', 'Jenereta ey’obuyambi', 'Obukuumi n’obutambi bwa CCTV essaawa 24', 'Paakingi enkuume', 'Effumbiro eririmu ebintu byonna', 'Bbalikoni', 'Ekisenge ky’omukozi n’ekinaabiro kyakyo mu buli nnyumba'],
    sw: ['Bwawa la kuogelea katika ua uliopambwa', 'Gym yenye vifaa vyote', 'Eneo la kuchezea watoto', 'Vyumba vya mikutano', 'Lifti za kasi', 'Kadi moja kufungua lango, lifti na vyumba vya pamoja', 'Jenereta ya akiba', 'Ulinzi na CCTV saa 24', 'Maegesho salama', 'Jikoni zilizowekwa vifaa', 'Balkoni', 'Chumba cha mfanyakazi chenye choo chake katika kila nyumba'],
    ac: ['Dago me kwang i dyekal ma kiyubo maber', 'Kabedo me tuku kom ma tye ki jami ducu', 'Kabedo pa lutino me tuku', 'Kicika me cokke', 'Lift ma woto oyotoyot', 'Kaadi acel me yabo dog gaŋ, lift ki kicika ma kipoko', 'Jenereta me kony', 'Gwoko ki CCTV cawa 24', 'Kabedo pa motoka ma ogwoke', 'Ot tedo ma kiketo iye jami ducu', 'Baraza', 'Kicika pa latic ma tye ki coron peke i ot acel acel'],
    ny: ['Ekiziba ky’okuzihamu omu rutoma orutungiibwe', 'Gym eine ebintu byona', 'Omwanya gw’abaana gw’okuzaaniramu', 'Ebishengye by’embaga n’enteerane', 'Amadaara g’amashanyarazi agarikwiruka', 'Kaada emwe kwigura irembo, amadaara n’ebishengye eby’abantu boona', 'Jenereta y’obuyambi', 'Oburinzi na CCTV eshaaha 24', 'Paakingi erikurinzirwe', 'Ekikoni ekirimu ebintu byona', 'Barikoni', 'Ekishengye ky’omukozi ekine echolo yaakyo omuri buri nju'],
    rn: ['Ikidengeri co kwoga mu kigo gitunganijwe', 'Gym ifise ibikoresho vyose', 'Ikibanza c’abana co gukiniramwo', 'Ivyumba vy’inama', 'Amashanyarazi y’uguduga yihuta (lift)', 'Ikarata imwe yo kwugurura irembo, lift n’ivyumba rusangi', 'Jenereta y’ubufasha', 'Umutekano na CCTV amasaha 24', 'Ubuhagararo bw’imodoka butekanye', 'Igikoni gifise ibikoresho vyose', 'Bariko', 'Icumba c’umukozi gifise ubwiherero bwaco mu nzu yose'],
    sm: ['Ekidiba ky’okuwugira mu luggya olulongoose', 'Ekifo ky’okukolera dduyiro ekirimu byonna', 'Ekifo abaana we badhannyira', 'Ebisenge eby’enkungaana', 'Amadaala agatambuza amangu', 'Kaadi emu eggulawo omulyango, amadaala n’ebisenge eby’awamu', 'Jenereta ey’obuyambi', 'Obukuumi n’obutambi bwa CCTV essaawa 24', 'Paakingi enkuume', 'Effumbiro eririmu ebintu byonna', 'Bbalikoni', 'Ekisenge ky’omukozi n’ekinaabiro kyakyo mu buli nyumba'],
    am: ['በተስተካከለ ግቢ ውስጥ የመዋኛ ገንዳ', 'ሙሉ በሙሉ የተሟላ ጂም', 'የልጆች መጫወቻ ቦታ', 'የስብሰባ ክፍሎች', 'ፈጣን ሊፍቶች', 'በር፣ ሊፍት እና የጋራ ክፍሎችን የሚከፍት አንድ ካርድ', 'ተጠባባቂ ጀነሬተር', 'የ24 ሰዓት ጥበቃ እና CCTV', 'ደህንነቱ የተጠበቀ የመኪና ማቆሚያ', 'የተሟሉ ወጥ ቤቶች', 'በረንዳዎች', 'በእያንዳንዱ ቤት የራሱ መጸዳጃ ቤት ያለው የሰራተኛ ክፍል'],
    ar: ['مسبح في فناء منسّق', 'صالة رياضية مجهّزة بالكامل', 'منطقة لعب للأطفال', 'غرف اجتماعات', 'مصاعد عالية السرعة', 'بطاقة واحدة للبوابة والمصاعد والغرف المشتركة', 'مولّد احتياطي', 'حراسة وكاميرات مراقبة على مدار 24 ساعة', 'مواقف سيارات آمنة', 'مطابخ مجهّزة', 'شرفات', 'غرفة خادمة مع حمّام خاص بها في كل منزل']
  };

  var ROOM_NAMES = {
    lg: { 'Living, dining and kitchen': 'Ekifo ky’okutuulamu, okulya n’effumbiro', 'Laundry balcony': 'Bbalikoni y’okwozesa', 'Staff room (+1)': 'Ekisenge ky’omukozi (+1)', 'Staff toilet': 'Ekinaabiro ky’omukozi', 'Main bedroom bathroom': 'Ekinaabiro ky’ekisenge ekikulu', 'Main bedroom': 'Ekisenge ekikulu', 'Bedroom 2': 'Ekisenge 2', 'Bedroom 3': 'Ekisenge 3', 'Bedroom 4': 'Ekisenge 4', 'Bathroom': 'Ekinaabiro', 'Balcony': 'Bbalikoni', 'Bedroom 3 bathroom': 'Ekinaabiro ky’ekisenge 3', 'Main bedroom sunroom': 'Ekifo ky’omusana eky’ekisenge ekikulu', 'Dressing room': 'Ekisenge ky’okwambala', 'Main bathroom': 'Ekinaabiro ekikulu', 'Bedroom 2 bathroom': 'Ekinaabiro ky’ekisenge 2', 'Main bedroom balcony': 'Bbalikoni y’ekisenge ekikulu', 'Stairs to the top floor': 'Amadaala agagenda ku mwaliiro ogwa waggulu', 'Upper hall': 'Ekifo ky’okuyitamu ekya waggulu', 'Roof terrace': 'Oluggya olw’oku kasolya', 'Dining deck': 'Ekifo ky’okuliira eky’ebweru', 'Bedroom balcony': 'Bbalikoni y’ekisenge' },
    sw: { 'Living, dining and kitchen': 'Sebule, chumba cha kulia na jikoni', 'Laundry balcony': 'Balkoni ya kufulia', 'Staff room (+1)': 'Chumba cha mfanyakazi (+1)', 'Staff toilet': 'Choo cha mfanyakazi', 'Main bedroom bathroom': 'Bafu ya chumba kikuu', 'Main bedroom': 'Chumba kikuu', 'Bedroom 2': 'Chumba 2', 'Bedroom 3': 'Chumba 3', 'Bedroom 4': 'Chumba 4', 'Bathroom': 'Bafu', 'Balcony': 'Balkoni', 'Bedroom 3 bathroom': 'Bafu ya chumba 3', 'Main bedroom sunroom': 'Chumba cha jua cha chumba kikuu', 'Dressing room': 'Chumba cha kubadilishia nguo', 'Main bathroom': 'Bafu kuu', 'Bedroom 2 bathroom': 'Bafu ya chumba 2', 'Main bedroom balcony': 'Balkoni ya chumba kikuu', 'Stairs to the top floor': 'Ngazi za kwenda ghorofa ya juu', 'Upper hall': 'Ukumbi wa juu', 'Roof terrace': 'Ua la paa', 'Dining deck': 'Sehemu ya kulia ya nje', 'Bedroom balcony': 'Balkoni ya chumba' },
    ac: { 'Living, dining and kitchen': 'Kicika me bedo, cam ki tedo', 'Laundry balcony': 'Baraza me lwoko bongo', 'Staff room (+1)': 'Kicika pa latic (+1)', 'Staff toilet': 'Coron peke pa latic', 'Main bedroom bathroom': 'Kabedo me lwokke me kicika madit', 'Main bedroom': 'Kicika madit', 'Bedroom 2': 'Kicika 2', 'Bedroom 3': 'Kicika 3', 'Bedroom 4': 'Kicika 4', 'Bathroom': 'Kabedo me lwokke', 'Balcony': 'Baraza', 'Bedroom 3 bathroom': 'Kabedo me lwokke me kicika 3', 'Main bedroom sunroom': 'Kicika me ceng me kicika madit', 'Dressing room': 'Kicika me ruko bongo', 'Main bathroom': 'Kabedo me lwokke madit', 'Bedroom 2 bathroom': 'Kabedo me lwokke me kicika 2', 'Main bedroom balcony': 'Baraza me kicika madit', 'Stairs to the top floor': 'Rwom me ito i gorofa me malo', 'Upper hall': 'Kabedo me wok ki malo', 'Roof terrace': 'Kabedo me woko i wi ot', 'Dining deck': 'Kabedo me cam me woko', 'Bedroom balcony': 'Baraza me kicika' },
    ny: { 'Living, dining and kitchen': 'Ekishengye ky’okushutama, okuriira n’ekikoni', 'Laundry balcony': 'Barikoni y’okuozereza', 'Staff room (+1)': 'Ekishengye ky’omukozi (+1)', 'Staff toilet': 'Echolo y’omukozi', 'Main bedroom bathroom': 'Eky’okunaabiramu ky’ekishengye ekikuru', 'Main bedroom': 'Ekishengye ekikuru', 'Bedroom 2': 'Ekishengye 2', 'Bedroom 3': 'Ekishengye 3', 'Bedroom 4': 'Ekishengye 4', 'Bathroom': 'Eky’okunaabiramu', 'Balcony': 'Barikoni', 'Bedroom 3 bathroom': 'Eky’okunaabiramu ky’ekishengye 3', 'Main bedroom sunroom': 'Ekishengye ky’eizooba ky’ekishengye ekikuru', 'Dressing room': 'Ekishengye ky’okujwara', 'Main bathroom': 'Eky’okunaabiramu ekikuru', 'Bedroom 2 bathroom': 'Eky’okunaabiramu ky’ekishengye 2', 'Main bedroom balcony': 'Barikoni y’ekishengye ekikuru', 'Stairs to the top floor': 'Amadaara g’okuza aha gorofa y’ahaiguru', 'Upper hall': 'Ahakutaahirwa ahaiguru', 'Roof terrace': 'Orutoma rw’aha kasolya', 'Dining deck': 'Ah’okuriira aheeru', 'Bedroom balcony': 'Barikoni y’ekishengye' },
    rn: { 'Living, dining and kitchen': 'Icumba co kwicaramwo, co kuriramwo n’igikoni', 'Laundry balcony': 'Bariko yo kumeseramwo', 'Staff room (+1)': 'Icumba c’umukozi (+1)', 'Staff toilet': 'Ubwiherero bw’umukozi', 'Main bedroom bathroom': 'Ubwiherero bw’icumba nyamukuru', 'Main bedroom': 'Icumba nyamukuru', 'Bedroom 2': 'Icumba 2', 'Bedroom 3': 'Icumba 3', 'Bedroom 4': 'Icumba 4', 'Bathroom': 'Ubwiherero', 'Balcony': 'Bariko', 'Bedroom 3 bathroom': 'Ubwiherero bw’icumba 3', 'Main bedroom sunroom': 'Icumba c’izuba c’icumba nyamukuru', 'Dressing room': 'Icumba co kwambaramwo', 'Main bathroom': 'Ubwiherero nyamukuru', 'Bedroom 2 bathroom': 'Ubwiherero bw’icumba 2', 'Main bedroom balcony': 'Bariko y’icumba nyamukuru', 'Stairs to the top floor': 'Ingazi zija kw’igorofa yo hejuru', 'Upper hall': 'Aho kwinjirira ho hejuru', 'Roof terrace': 'Ikibanza co hejuru ku gisenge', 'Dining deck': 'Aho kurira hanze', 'Bedroom balcony': 'Bariko y’icumba' },
    am: { 'Living, dining and kitchen': 'ሳሎን፣ መመገቢያ እና ወጥ ቤት', 'Laundry balcony': 'የልብስ ማጠቢያ በረንዳ', 'Staff room (+1)': 'የሰራተኛ ክፍል (+1)', 'Staff toilet': 'የሰራተኛ መጸዳጃ', 'Main bedroom bathroom': 'የዋና መኝታ ክፍል መታጠቢያ', 'Main bedroom': 'ዋና መኝታ ክፍል', 'Bedroom 2': 'መኝታ ክፍል 2', 'Bedroom 3': 'መኝታ ክፍል 3', 'Bedroom 4': 'መኝታ ክፍል 4', 'Bathroom': 'መታጠቢያ', 'Balcony': 'በረንዳ', 'Bedroom 3 bathroom': 'የመኝታ ክፍል 3 መታጠቢያ', 'Main bedroom sunroom': 'የዋና መኝታ ክፍል የፀሐይ ክፍል', 'Dressing room': 'የልብስ መቀየሪያ ክፍል', 'Main bathroom': 'ዋና መታጠቢያ', 'Bedroom 2 bathroom': 'የመኝታ ክፍል 2 መታጠቢያ', 'Main bedroom balcony': 'የዋና መኝታ ክፍል በረንዳ', 'Stairs to the top floor': 'ወደ ላይኛው ፎቅ የሚወስድ ደረጃ', 'Upper hall': 'የላይኛው መተላለፊያ', 'Roof terrace': 'የጣሪያ ላይ መዝናኛ', 'Dining deck': 'የውጭ መመገቢያ', 'Bedroom balcony': 'የመኝታ ክፍል በረንዳ' },
    ar: { 'Living, dining and kitchen': 'غرفة المعيشة والطعام والمطبخ', 'Laundry balcony': 'شرفة الغسيل', 'Staff room (+1)': 'غرفة الخادمة (+1)', 'Staff toilet': 'حمّام الخادمة', 'Main bedroom bathroom': 'حمّام غرفة النوم الرئيسية', 'Main bedroom': 'غرفة النوم الرئيسية', 'Bedroom 2': 'غرفة النوم 2', 'Bedroom 3': 'غرفة النوم 3', 'Bedroom 4': 'غرفة النوم 4', 'Bathroom': 'حمّام', 'Balcony': 'شرفة', 'Bedroom 3 bathroom': 'حمّام غرفة النوم 3', 'Main bedroom sunroom': 'غرفة شمسية لغرفة النوم الرئيسية', 'Dressing room': 'غرفة الملابس', 'Main bathroom': 'الحمّام الرئيسي', 'Bedroom 2 bathroom': 'حمّام غرفة النوم 2', 'Main bedroom balcony': 'شرفة غرفة النوم الرئيسية', 'Stairs to the top floor': 'درج إلى الطابق العلوي', 'Upper hall': 'البهو العلوي', 'Roof terrace': 'تراس السطح', 'Dining deck': 'سطح الطعام', 'Bedroom balcony': 'شرفة غرفة النوم' }
  };
  ROOM_NAMES.sm = ROOM_NAMES.lg;
  function roomName(name) { var bag = ROOM_NAMES[lang()]; return (bag && bag[name]) || name; }

  /* ── the homes: floor plans, and where each room sits on its plan picture ──
   * x and y are percentages of the plan picture (1600 × 900). "home" is the
   * home key the 3D tour uses; the penthouse has two floors. */
  var P = '/assets/off-plan/savanna-rise/';
  var UNITS = {
    '2bed': { plans: [{ home: '2bed', img: P + 'plan-2bed.jpg', rooms: [
      ['yard', 'Laundry balcony', 32.5, 33.0], ['dsq', 'Staff room (+1)', 39.4, 30.8], ['bath', 'Main bedroom bathroom', 48.1, 33.0], ['master', 'Main bedroom', 57.5, 33.0],
      ['dsqwc', 'Staff toilet', 38.8, 39.9], ['bath2', 'Bathroom', 69.4, 47.7], ['living', 'Living, dining and kitchen', 41.9, 58.6], ['bed2', 'Bedroom 2', 65.9, 63.6], ['balcony', 'Balcony', 46.9, 75.2]
    ] }] },
    '3bedc': { plans: [{ home: '3bedc', img: P + 'plan-3bedc.jpg', rooms: [
      ['bath1', 'Main bedroom bathroom', 38.1, 28.1], ['bath2', 'Bathroom', 46.6, 28.1], ['bedA', 'Bedroom 2', 58.1, 26.4], ['sunroom', 'Main bedroom sunroom', 30.5, 33.2],
      ['master', 'Main bedroom', 40.8, 35.7], ['bath3', 'Bedroom 3 bathroom', 56.9, 38.8], ['bedB', 'Bedroom 3', 56.8, 46.2], ['balcony', 'Balcony', 33.1, 58.6],
      ['living', 'Living, dining and kitchen', 43.8, 59.1], ['yard', 'Laundry balcony', 69.4, 61.4], ['dsqwc', 'Staff toilet', 63.9, 73.0], ['dsq', 'Staff room (+1)', 69.5, 73.0]
    ] }] },
    '3bedl': { plans: [{ home: '3bedl', img: P + 'plan-3bedl.jpg', rooms: [
      ['balcony', 'Balcony', 32.9, 36.3], ['living', 'Living, dining and kitchen', 43.1, 35.4], ['dsqwc', 'Staff toilet', 61.9, 35.4], ['dsq', 'Staff room (+1)', 68.1, 35.4],
      ['yard', 'Laundry balcony', 66.3, 44.3], ['mbath', 'Main bathroom', 34.8, 56.6], ['dressing', 'Dressing room', 43.3, 57.0], ['bath2', 'Bathroom', 52.3, 53.7],
      ['bath3', 'Bedroom 3 bathroom', 60.4, 53.7], ['bed3', 'Bedroom 3', 62.4, 62.6], ['mbalc', 'Main bedroom balcony', 30.8, 74.8], ['master', 'Main bedroom', 40.6, 74.1],
      ['bed2', 'Bedroom 2', 51.9, 74.1], ['bath4', 'Bedroom 2 bathroom', 60.5, 78.8]
    ] }] },
    'penthouse': { plans: [
      { home: 'penthouse', img: P + 'plan-penthouse.jpg', rooms: [
        ['balcony', 'Balcony', 32.9, 36.3], ['living', 'Living, dining and kitchen', 43.1, 35.4], ['dsqwc', 'Staff toilet', 61.9, 35.4], ['dsq', 'Staff room (+1)', 68.1, 35.4],
        ['yard', 'Laundry balcony', 66.3, 44.3], ['stair', 'Stairs to the top floor', 43.1, 51.4], ['mbath', 'Main bathroom', 34.8, 56.6], ['dressing', 'Dressing room', 43.1, 58.6],
        ['bath2', 'Bathroom', 52.3, 53.7], ['bath3', 'Bedroom 3 bathroom', 60.4, 53.7], ['bed3', 'Bedroom 3', 62.4, 62.6], ['mbalc', 'Main bedroom balcony', 30.8, 74.8],
        ['master', 'Main bedroom', 40.6, 74.1], ['bed2', 'Bedroom 2', 51.9, 74.1], ['bath4', 'Bedroom 2 bathroom', 60.5, 78.8]
      ] },
      { home: 'penthouseup', img: P + 'plan-penthouse-top.jpg', rooms: [
        ['terrace', 'Roof terrace', 40.6, 35.4], ['deck', 'Dining deck', 59.9, 38.8], ['landing', 'Upper hall', 40.6, 57.7], ['bath5', 'Bathroom', 49.4, 58.1],
        ['ebalc', 'Bedroom balcony', 66.9, 58.8], ['bed4', 'Bedroom 4', 59.9, 64.8], ['dressing', 'Dressing room', 49.4, 75.2]
      ] }
    ] }
  };

  function viewerOption() {
    var v = '';
    try { v = String(new URLSearchParams(location.search).get('viewer') || '').toLowerCase(); } catch (e) { v = ''; }
    return v === 'b' || v === 'c' ? v : 'a';
  }

  /* ── amenity pictures ──────────────────────────────────────────────────── */
  function enhanceAmenities(project) {
    if (!project || project.slug !== SLUG) return;
    var grid = document.querySelector('.off-plan-amenity-grid');
    if (!grid || grid.classList.contains('has-pictures')) return;
    var items = grid.querySelectorAll('li');
    var amenities = Array.isArray(project.amenities) ? project.amenities : [];
    items.forEach(function (li, index) {
      var key = AMENITY_IMAGES[index];
      if (!key) return;
      var labelEl = li.querySelector('span');
      var translated = AMENITY_LABELS[lang()];
      var label = (translated && translated[index]) || (labelEl ? labelEl.textContent : '') || (amenities[index] && amenities[index].label) || '';
      if (labelEl) labelEl.textContent = label;
      var pic = document.createElement('div');
      pic.className = 'off-plan-amenity-pic';
      pic.innerHTML = '<img src="' + IMG + key + '.webp" alt="' + esc(label) + ' — ' + esc(t('artist')) + '" loading="lazy" decoding="async" width="720" height="540"><span class="off-plan-artist-label">' + esc(t('artist')) + '</span>';
      li.insertBefore(pic, li.firstChild);
    });
    grid.classList.add('has-pictures');
  }

  /* ── joining the unit cards and the floor plans ────────────────────────── */
  var currentProject = null;

  function unitLabel(unitKey) {
    var article = document.querySelector('.off-plan-walk-card[data-unit-viewer="' + unitKey + '"]');
    var h = article && article.querySelector('h3');
    return h ? h.textContent : '';
  }

  function enhanceUnits(project) {
    if (!project || project.slug !== SLUG) return;
    currentProject = project;
    // The separate "Floor plans" section moves into the unit cards.
    document.querySelectorAll('.off-plan-floor-plan-grid').forEach(function (grid) {
      var section = grid.closest('section');
      if (section) section.classList.add('off-plan-plans-merged');
    });
    document.querySelectorAll('.off-plan-walk-card').forEach(function (card) {
      if (card.dataset.unitViewer) return;
      var tourLink = card.querySelector('[data-off-plan-tour]');
      var unitKey = tourLink ? tourLink.getAttribute('data-off-plan-tour') : '';
      if (!UNITS[unitKey]) return;
      card.dataset.unitViewer = unitKey;
      var plan = UNITS[unitKey].plans[0];
      var thumb = document.createElement('button');
      thumb.type = 'button';
      thumb.className = 'off-plan-unit-plan';
      thumb.setAttribute('aria-label', t('planAndWalk'));
      thumb.innerHTML = '<img src="' + plan.img + '" alt="' + esc(t('floorPlan')) + '" loading="lazy" decoding="async" width="1600" height="900"><span><i class="fas fa-ruler-combined" aria-hidden="true"></i>' + esc(t('planAndWalk')) + '</span>';
      thumb.addEventListener('click', function () { openViewer(unitKey, 'plan'); });
      var video = card.querySelector('.off-plan-walk-video');
      if (video) video.insertAdjacentElement('afterend', thumb); else card.appendChild(thumb);

      // "Walk around it yourself" opens the joined viewer on the walk-around.
      var walk = document.createElement('button');
      walk.type = 'button';
      walk.className = tourLink.className;
      walk.innerHTML = tourLink.innerHTML;
      walk.addEventListener('click', function () { openViewer(unitKey, 'walk'); });
      tourLink.replaceWith(walk);

      // "Floor plan" opens the same viewer on the plan.
      var planLink = card.querySelector('.off-plan-walk-actions a[href*="plan-"]');
      if (planLink) {
        var planBtn = document.createElement('button');
        planBtn.type = 'button';
        planBtn.className = planLink.className;
        planBtn.innerHTML = planLink.innerHTML;
        planBtn.addEventListener('click', function () { openViewer(unitKey, 'plan'); });
        planLink.replaceWith(planBtn);
      }
    });
  }

  /* ── the viewer ────────────────────────────────────────────────────────── */
  var viewer = null;
  var vs = null; // viewer state

  function buildViewer() {
    if (viewer) return viewer;
    viewer = document.createElement('div');
    viewer.className = 'off-plan-uv';
    viewer.hidden = true;
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    document.body.appendChild(viewer);
    viewer.addEventListener('click', function (event) {
      var el = event.target.closest('[data-uv]');
      if (!el) { if (event.target === viewer) closeViewer(); return; }
      var action = el.getAttribute('data-uv');
      if (action === 'close') closeViewer();
      else if (action === 'tab') setTab(el.getAttribute('data-tab'));
      else if (action === 'floor') setFloor(Number(el.getAttribute('data-floor')));
      else if (action === 'room') goToRoom(el.getAttribute('data-home'), el.getAttribute('data-room'));
      else if (action === 'walk-here') setTab('walk');
      else if (action === 'enquire') enquire();
    });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape' && viewer && !viewer.hidden) closeViewer(); });
    window.addEventListener('message', onTourMessage);
    return viewer;
  }

  function enquire() {
    if (currentProject && typeof window.openOffPlanContactModal === 'function') {
      window.openOffPlanContactModal(currentProject.id, 'project_interest');
    }
  }

  function openViewer(unitKey, tab) {
    buildViewer();
    var unit = UNITS[unitKey];
    vs = { unitKey: unitKey, unit: unit, option: viewerOption(), tab: tab === 'walk' ? 'walk' : 'plan', floor: 0, room: null, roomHome: null, tourReady: false, pending: null, walkOpen: tab === 'walk', label: unitLabel(unitKey) };
    viewer.dataset.option = vs.option;
    viewer.innerHTML = viewerMarkup();
    viewer.hidden = false;
    document.body.classList.add('off-plan-uv-open');
    loadTour(unit.plans[0].home);
    updateViewer();
    var close = viewer.querySelector('[data-uv="close"]');
    if (close) close.focus();
  }

  function closeViewer() {
    if (!viewer) return;
    viewer.hidden = true;
    viewer.innerHTML = '';
    document.body.classList.remove('off-plan-uv-open');
    vs = null;
  }

  function tourFrame() { return viewer && viewer.querySelector('iframe'); }

  function loadTour(home) {
    var frame = tourFrame();
    if (!frame) return;
    frame.src = TOUR + '?home=' + encodeURIComponent(home) + '&embed=1&mode=walk&lang=' + encodeURIComponent(lang());
  }

  function onTourMessage(event) {
    if (event.origin !== location.origin || !vs || !event.data || typeof event.data !== 'object') return;
    var msg = event.data;
    if (msg.type === 'makaug-tour-ready') {
      vs.tourReady = true;
      if (vs.pending) { sendGoto(vs.pending.home, vs.pending.room); vs.pending = null; }
    } else if (msg.type === 'makaug-tour-room') {
      if (msg.room && (msg.room !== vs.room || msg.home !== vs.roomHome)) {
        vs.room = msg.room; vs.roomHome = msg.home;
        var floorIndex = vs.unit.plans.findIndex(function (p) { return p.home === msg.home; });
        if (floorIndex >= 0 && (vs.option !== 'a' || vs.tab === 'walk')) vs.floor = floorIndex;
        updateViewer();
      }
    } else if (msg.type === 'makaug-tour-close') {
      closeViewer();
    }
  }

  function sendGoto(home, room) {
    var frame = tourFrame();
    if (!frame || !frame.contentWindow) return;
    frame.contentWindow.postMessage({ type: 'makaug-tour-goto-room', home: home, room: room }, location.origin);
  }

  function goToRoom(home, room) {
    if (!vs) return;
    vs.room = room; vs.roomHome = home;
    var floorIndex = vs.unit.plans.findIndex(function (p) { return p.home === home; });
    if (floorIndex >= 0) vs.floor = floorIndex;
    if (vs.tourReady) sendGoto(home, room); else vs.pending = { home: home, room: room };
    if (vs.option === 'a') vs.tab = 'walk';
    if (vs.option === 'b') vs.walkOpen = true;
    updateViewer();
  }

  function setTab(tab) { if (!vs) return; vs.tab = tab === 'walk' ? 'walk' : 'plan'; vs.walkOpen = vs.tab === 'walk'; updateViewer(); }
  function setFloor(index) { if (!vs) return; vs.floor = index; updateViewer(); }

  function planMarkup() {
    var plan = vs.unit.plans[vs.floor];
    var pins = plan.rooms.map(function (r) {
      var here = vs.room === r[0] && vs.roomHome === plan.home;
      var chosen = here;
      return '<button type="button" class="off-plan-uv-pin' + (chosen ? ' is-here' : '') + '" style="left:' + r[2] + '%;top:' + r[3] + '%" data-uv="room" data-home="' + esc(plan.home) + '" data-room="' + esc(r[0]) + '" aria-label="' + esc(roomName(r[1])) + (here ? ' — ' + esc(t('youAreHere')) : '') + '"><span class="off-plan-uv-dot"></span><span class="off-plan-uv-pin-label">' + esc(here ? t('youAreHere') : roomName(r[1])) + '</span></button>';
    }).join('');
    var floors = vs.unit.plans.length > 1 ? '<div class="off-plan-uv-floors" role="tablist">' + vs.unit.plans.map(function (p, i) {
      return '<button type="button" role="tab" aria-selected="' + (i === vs.floor) + '" class="' + (i === vs.floor ? 'is-active' : '') + '" data-uv="floor" data-floor="' + i + '">' + esc(i === 0 ? t('lower') : t('top')) + '</button>';
    }).join('') + '</div>' : '';
    var chips = '<div class="off-plan-uv-chips" aria-label="' + esc(t('rooms')) + '">' + plan.rooms.map(function (r) {
      var here = vs.room === r[0] && vs.roomHome === plan.home;
      return '<button type="button" class="off-plan-uv-chip' + (here ? ' is-here' : '') + '" data-uv="room" data-home="' + esc(plan.home) + '" data-room="' + esc(r[0]) + '">' + esc(roomName(r[1])) + (here ? ' · ' + esc(t('youAreHere')) : '') + '</button>';
    }).join('') + '</div>';
    return '<div class="off-plan-uv-plan">' + floors + '<div class="off-plan-uv-plan-img"><img src="' + plan.img + '" alt="' + esc(t('floorPlan')) + '" width="1600" height="900">' + pins + '</div><p class="off-plan-uv-tip"><i class="fas fa-hand-pointer" aria-hidden="true"></i> ' + esc(t('tapRoom')) + '</p>' + chips + '<p class="off-plan-uv-concept">' + esc(t('concept')) + '</p></div>';
  }

  function hereText() {
    if (!vs.room) return '';
    var plan = vs.unit.plans.find(function (p) { return p.home === vs.roomHome; });
    var r = plan && plan.rooms.find(function (x) { return x[0] === vs.room; });
    return r ? t('youAreHere') + ': ' + roomName(r[1]) : '';
  }

  function viewerMarkup() {
    var o = vs.option;
    var tabs = o === 'a' ? '<div class="off-plan-uv-tabs" role="tablist"><button type="button" role="tab" data-uv="tab" data-tab="plan"><i class="fas fa-ruler-combined" aria-hidden="true"></i>' + esc(t('floorPlan')) + '</button><button type="button" role="tab" data-uv="tab" data-tab="walk"><i class="fas fa-person-walking" aria-hidden="true"></i>' + esc(t('walk')) + '</button></div>' : '';
    return '<div class="off-plan-uv-panel" data-option="' + o + '">' +
      '<header class="off-plan-uv-head"><div><p class="off-plan-uv-kicker">Savanna Rise Apartments</p><h2>' + esc(vs.label) + '</h2></div>' + tabs +
      '<button type="button" class="off-plan-uv-close" data-uv="close" aria-label="' + esc(t('close')) + '"><i class="fas fa-xmark" aria-hidden="true"></i></button></header>' +
      '<div class="off-plan-uv-body"><div class="off-plan-uv-plan-slot"></div>' +
      '<div class="off-plan-uv-walk"><iframe title="' + esc(t('walk')) + '" allow="fullscreen; xr-spatial-tracking" allowfullscreen></iframe><span class="off-plan-uv-here" hidden></span>' +
      (o === 'b' ? '<button type="button" class="off-plan-uv-back" data-uv="tab" data-tab="plan"><i class="fas fa-ruler-combined" aria-hidden="true"></i>' + esc(t('backToPlan')) + '</button>' : '') + '</div></div>' +
      '<footer class="off-plan-uv-foot"><span class="off-plan-uv-foot-here"></span><a class="off-plan-uv-full" href="' + TOUR + '?home=' + encodeURIComponent(vs.unitKey) + '&lang=' + encodeURIComponent(lang()) + '&back=1" data-no-spa="true"><i class="fas fa-expand" aria-hidden="true"></i>' + esc(t('walkIt')) + '</a>' +
      '<button type="button" class="off-plan-uv-enquire" data-uv="enquire"><i class="fab fa-whatsapp" aria-hidden="true"></i>' + esc(t('enquire')) + '</button></footer>' +
      '</div>';
  }

  function updateViewer() {
    if (!vs || !viewer) return;
    var slot = viewer.querySelector('.off-plan-uv-plan-slot');
    slot.innerHTML = planMarkup();
    var panel = viewer.querySelector('.off-plan-uv-panel');
    var tab = vs.option === 'b' ? (vs.walkOpen ? 'walk' : 'plan') : vs.tab;
    panel.dataset.tab = tab;
    viewer.querySelectorAll('.off-plan-uv-tabs button').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    });
    var here = hereText();
    var badge = viewer.querySelector('.off-plan-uv-here');
    badge.hidden = !here; badge.textContent = here;
    viewer.querySelector('.off-plan-uv-foot-here').textContent = here;
  }

  /* ── start: after the project page draws itself ────────────────────────── */
  function project() {
    try { return window.__offPlanActiveProject || null; } catch (e) { return null; }
  }
  var scheduled = false;
  function refresh() {
    scheduled = false;
    if (!/^\/off-plan\/savanna-rise\/?$/.test(location.pathname)) return;
    var p = project();
    if (!p || p.slug !== SLUG) {
      // The page data is also in the page itself only after the fetch; try the live payload once.
      return;
    }
    enhanceAmenities(p);
    enhanceUnits(p);
  }
  function schedule() { if (!scheduled) { scheduled = true; setTimeout(refresh, 30); } }

  function boot() {
    if (!/^\/off-plan\//.test(location.pathname)) return;
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    schedule();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.MakaugOffPlanUnitViewer = { open: openViewer, close: closeViewer, option: viewerOption };
}());
