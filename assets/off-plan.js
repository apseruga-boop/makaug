(function initializeOffPlanFeature() {
  'use strict';

  const state = {
    loaded: false,
    loading: false,
    pendingReload: false,
    projects: [],
    activeProject: null,
    contactMode: 'listing_request',
    contactDevelopmentId: null,
    selectedLocation: null,
    locationSuggestions: [],
    locationTimer: null,
    map: null,
    detailMap: null,
    mapMarkers: [],
    mortgageProviders: [],
    mortgageLoaded: false,
    agentProfile: null,
    mapVisible: true,
    routeMode: 'uganda',
    countryCode: 'UG',
    countrySlug: '',
    markets: [],
    marketsLoaded: false,
    activeMarket: null,
    managementLoaded: { staff: false, admin: false }
  };

  const OFF_PLAN_I18N = {
    en: {
      heroEyebrow: 'New developments in Uganda', heroTitle: 'Find your future home, before it is built', heroSubtitle: 'Explore verified off-plan projects, compare unit types, understand construction and sales progress, and model payment options in Uganda shillings.', projectSearch: 'Project, area or developer', location: 'Location', allLocations: 'All locations', bedrooms: 'Bedrooms', anyBedrooms: 'Any bedrooms', oneBedroom: '1 bedroom', twoBedrooms: '2 bedrooms', threeBedrooms: '3 bedrooms', fourBedrooms: '4+ bedrooms', maximumPrice: 'Maximum price', anyPrice: 'Any price', upTo250: 'Up to USh 250M', upTo500: 'Up to USh 500M', upTo1B: 'Up to USh 1B', upTo2B: 'Up to USh 2B', search: 'Search', sectionEyebrow: 'Off plan Uganda', newProjects: 'New projects', loadingProjects: 'Loading verified projects...', listProject: 'List an off-plan project', reviewTitle: 'Review before release', reviewBody: 'Projects appear here only after the makaug team checks the developer, location, pricing, progress and availability evidence.', paymentsTitle: 'Plan the payments', paymentsBody: 'Choose a unit and create a dated, illustrative UGX instalment schedule. Then compare mortgage options.', backToProjects: 'Back to off-plan projects', partner: 'Partner with makaug', contactQuestion: 'How would you like the team to contact you?', close: 'Close', continueChat: 'Continue in chat', email: 'Email', replyEmail: 'Reply by email', callMe: 'Call me', chooseTime: 'Choose a time', yourName: 'Your name', fullName: 'Full name', phone: 'WhatsApp / phone', preferredCallTime: 'Preferred call time', contactNote: 'We will ask for the project name, location, completion date, brochure, images, construction progress and current sales. Every project stays in staff review until verified.', submitWhatsApp: 'Continue with WhatsApp', submitEmail: 'Ask the team to email me', submitCall: 'Request a call', noProjectsTitle: 'No verified projects match this search yet', noProjectsBody: 'New developments stay out of public results until the makaug team verifies the facts. Try another location or ask us to review a project.', noProjectsSummary: 'No verified projects found', projectsFound: '{count} verified project(s) found', pageTitle: 'Off Plan Property in Uganda | makaug.com', enquireProject: 'Enquire about {name}'
    },
    lg: {
      heroEyebrow: 'Enkulaakulana empya mu Uganda', heroTitle: "Noonya amaka go ag'omu maaso nga tegannazimbibwa", heroSubtitle: "Kebera pulojekiti za ebitannaba kuzimbibwa ezikakasiddwa, gerageranya ebika by'amayumba, manya enkulaakulana y'okuzimba n'okutunda, era teekateeka okusasula mu ssiringi za Uganda.", projectSearch: 'Pulojekiti, ekitundu oba omuzimbi', location: 'Ekifo', allLocations: 'Ebifo byonna', bedrooms: 'Ebisenge', anyBedrooms: 'Ebisenge byonna', oneBedroom: 'Ekisenge 1', twoBedrooms: 'Ebisenge 2', threeBedrooms: 'Ebisenge 3', fourBedrooms: 'Ebisenge 4+', maximumPrice: 'Omuwendo ogusembayo', anyPrice: 'Omuwendo gwonna', search: 'Noonya', sectionEyebrow: 'Ebitannaba kuzimbibwa Uganda', newProjects: 'Pulojekiti empya', loadingProjects: 'Pulojekiti ezikakasiddwa zitikkibwa...', listProject: 'Teeka pulojekiti ya ebitannaba kuzimbibwa', reviewTitle: 'Ekeberwe nga tennfulumizibwa', reviewBody: "Pulojekiti erabika wano oluvannyuma lwa ttiimu ya makaug okukakasa omuzimbi, ekifo, emiwendo, enkulaakulana n'amayumba agakyaliwo.", paymentsTitle: 'Teekateeka okusasula', paymentsBody: 'Londa ennyumba okole enteekateeka y’okusasula mu UGX eraga ennaku, oluvannyuma ogigerageranye n’omusingo.', backToProjects: 'Ddayo ku pulojekiti za ebitannaba kuzimbibwa', partner: 'Koleragana ne makaug', contactQuestion: 'Oyagala ttiimu ekutuukirire etya?', close: 'Ggalawo', continueChat: 'Weyongereyo mu chat', email: 'Email', replyEmail: 'Ddamu ku email', callMe: 'Nkubira essimu', chooseTime: 'Londa obudde', yourName: 'Erinnya lyo', fullName: 'Erinnya lyonna', phone: 'WhatsApp / essimu', preferredCallTime: "Obudde bw'oyagala okukubirwamu", contactNote: "Tujja kubuuza erinnya lya pulojekiti, ekifo, olunaku lw'okuggwa, brochure, ebifaananyi, enkulaakulana y'okuzimba n'ebyatundiddwa. Buli pulojekiti esigala mu kwekenneenya kwa bakozi okutuusa ng'ekakasiddwa.", submitWhatsApp: 'Weyongereyo ku WhatsApp', submitEmail: 'Saba ttiimu ekuddemu ku email', submitCall: 'Saba okukubirwa essimu', noProjectsTitle: 'Tewali pulojekiti nkakafu ekwatagana n’okunoonya kuno', noProjectsBody: 'Pulojekiti empya tezifuluma mu lukale okutuusa ttiimu ya makaug ng’ekakasizza ebikwata ku zo. Gezaako ekifo ekirala oba tusabe tugikebere.', noProjectsSummary: 'Tewali pulojekiti nkakafu ezuuliddwa', projectsFound: 'Pulojekiti nkakafu {count} ezuuliddwa', enquireProject: 'Buuza ku {name}'
    },
    sw: {
      heroEyebrow: 'Miradi mipya nchini Uganda', heroTitle: 'Pata nyumba yako ya baadaye kabla haijajengwa', heroSubtitle: 'Chunguza miradi ya kabla ya kukamilika iliyothibitishwa, linganisha aina za nyumba, fuatilia ujenzi na mauzo, na upange malipo kwa shilingi za Uganda.', projectSearch: 'Mradi, eneo au msanidi', location: 'Eneo', allLocations: 'Maeneo yote', bedrooms: 'Vyumba vya kulala', anyBedrooms: 'Vyumba vyovyote', oneBedroom: 'Chumba 1', twoBedrooms: 'Vyumba 2', threeBedrooms: 'Vyumba 3', fourBedrooms: 'Vyumba 4+', maximumPrice: 'Bei ya juu', anyPrice: 'Bei yoyote', search: 'Tafuta', sectionEyebrow: 'Kabla ya kukamilika Uganda', newProjects: 'Miradi mipya', loadingProjects: 'Inapakia miradi iliyothibitishwa...', listProject: 'Orodhesha mradi wa kabla ya kukamilika', reviewTitle: 'Ukaguzi kabla ya kuchapishwa', reviewBody: 'Miradi huonekana hapa baada ya timu ya makaug kukagua msanidi, eneo, bei, maendeleo na ushahidi wa upatikanaji.', paymentsTitle: 'Panga malipo', paymentsBody: 'Chagua nyumba na utengeneze ratiba ya mfano ya malipo ya UGX yenye tarehe. Kisha linganisha chaguo za mkopo wa nyumba.', backToProjects: 'Rudi kwenye miradi ya kabla ya kukamilika', partner: 'Shirikiana na makaug', contactQuestion: 'Ungependa timu iwasiliane nawe vipi?', close: 'Funga', continueChat: 'Endelea kwenye gumzo', email: 'Barua pepe', replyEmail: 'Jibu kwa barua pepe', callMe: 'Nipigie simu', chooseTime: 'Chagua muda', yourName: 'Jina lako', fullName: 'Jina kamili', phone: 'WhatsApp / simu', preferredCallTime: 'Muda unaopendelea kupigiwa', contactNote: 'Tutauliza jina la mradi, eneo, tarehe ya kukamilika, brosha, picha, maendeleo ya ujenzi na mauzo ya sasa. Kila mradi hubaki kwenye ukaguzi wa wafanyakazi hadi uthibitishwe.', submitWhatsApp: 'Endelea na WhatsApp', submitEmail: 'Omba timu initumie barua pepe', submitCall: 'Omba kupigiwa simu', noProjectsTitle: 'Hakuna mradi uliothibitishwa unaolingana na utafutaji huu', noProjectsBody: 'Miradi mipya haionekani hadharani hadi timu ya makaug ithibitishe taarifa. Jaribu eneo lingine au utuombe tukague mradi.', noProjectsSummary: 'Hakuna miradi iliyothibitishwa', projectsFound: 'Miradi iliyothibitishwa {count} imepatikana', enquireProject: 'Ulizia kuhusu {name}'
    },
    ac: {
      heroEyebrow: 'Purujekti manyen i Uganda', heroTitle: 'Nong ot mamegi me anyim mapwod pe oger', heroSubtitle: 'Nen purujekti me ot ma pud pe kigedo ma kimoko, por kit odi, nge kit gedo ki cato, ki yub cul i shilling me Uganda.', projectSearch: 'Purujekti, kabedo onyo lagwedo', location: 'Kabedo', allLocations: 'Kabedo ducu', bedrooms: 'Otino nino', anyBedrooms: 'Otino nino mo keken', oneBedroom: 'Ot nino 1', twoBedrooms: 'Ot nino 2', threeBedrooms: 'Ot nino 3', fourBedrooms: 'Ot nino 4+', maximumPrice: 'Wel mamalo', anyPrice: 'Wel mo keken', search: 'Yeny', sectionEyebrow: 'Ot ma pud pe kigedo Uganda', newProjects: 'Purujekti manyen', loadingProjects: 'Tye ka cano purujekti ma kimoko...', listProject: 'Ket purujekti me ot ma pud pe kigedo', reviewTitle: 'Nen mapwod pe gikelo bot lwak', reviewBody: 'Purujekti bino nen kany inge kare ma dul pa makaug omoko lagwedo, kabedo, wel, kit gedo ki odi ma pud tye.', paymentsTitle: 'Yub cul', paymentsBody: 'Yer ot ci yub kit cul me anyim i UGX, ka ipor ki mortgage.', backToProjects: 'Dok cen bot purujekti me ot ma pud pe kigedo', partner: 'Tic kacel ki makaug', contactQuestion: 'Imito dul okube kwedi nining?', close: 'Lor', continueChat: 'Mede i chat', email: 'Email', replyEmail: 'Dwok ki email', callMe: 'Lwonga', chooseTime: 'Yer cawa', yourName: 'Nyingi', fullName: 'Nying ducu', phone: 'WhatsApp / cim', preferredCallTime: 'Cawa ma imito kilwongi', contactNote: 'Dul bipenyo nying purujekti, kabedo, nino me tyeko, brochure, cal, kit gedo ki kit cato. Purujekti bedo i neno pa lutic naka kimoke.', submitWhatsApp: 'Mede ki WhatsApp', submitEmail: 'Kwa dul odwoki ki email', submitCall: 'Kwa lwongo', noProjectsTitle: 'Purujekti ma kimoko pe rwate ki yeny man', noProjectsBody: 'Purujekti manyen pe bino bot lwak naka dul pa makaug omoko lok ada. Tem kabedo mukene onyo kwa wa wanen purujekti.', noProjectsSummary: 'Purujekti ma kimoko pe ononge', projectsFound: 'Purujekti ma kimoko {count} ononge', enquireProject: 'Peny pi {name}'
    },
    ny: {
      heroEyebrow: 'Entunguuka ensya omu Uganda', heroTitle: 'Ronda eka yaawe y’omumaisho etakazimbirwe', heroSubtitle: 'Reeba pulojekiti za ebitakombekirwe ezihamiibwe, geragyeranisa amaka, orondore okuzimba n’okutunda, kandi otebeekanise okusasura omu shiringi za Uganda.', projectSearch: 'Pulojekiti, omwanya nari omwombeki', location: 'Omwanya', allLocations: 'Emyanya yoona', bedrooms: 'Ebishenge', anyBedrooms: 'Ebishenge byona', oneBedroom: 'Ekishenge 1', twoBedrooms: 'Ebishenge 2', threeBedrooms: 'Ebishenge 3', fourBedrooms: 'Ebishenge 4+', maximumPrice: 'Omuhendo gw’ahaiguru', anyPrice: 'Omuhendo gwona', search: 'Ronda', sectionEyebrow: 'Ebitakombekirwe Uganda', newProjects: 'Pulojekiti ensya', loadingProjects: 'Pulojekiti ezihamiibwe nizitwarwa...', listProject: 'Taho pulojekiti ya ebitakombekirwe', reviewTitle: 'Kushwijuma etakashohorwe', reviewBody: 'Pulojekiti nizireebwa hanu bwanyima ya tiimu ya makaug kuhamya omwombeki, omwanya, emihendo, entunguuka n’amaka agarikwija kubaho.', paymentsTitle: 'Teekateeka okusasura', paymentsBody: 'Toorana eka kandi okore enteekateeka y’okusasura omu UGX erimu ebiro. Bwanyima geragyeranisa mortgage.', backToProjects: 'Garuka aha pulojekiti za ebitakombekirwe', partner: 'Kora na makaug', contactQuestion: 'Nooyenda tiimu ekukwateho eta?', close: 'Gara', continueChat: 'Gumizamu omu chat', email: 'Email', replyEmail: 'Garukamu na email', callMe: 'Nyeta', chooseTime: 'Toorana obwire', yourName: 'Eiziina ryawe', fullName: 'Eiziina ryona', phone: 'WhatsApp / esimu', preferredCallTime: 'Obwire bw’okukwetera', contactNote: 'Nitwija kubuuza eiziina rya pulojekiti, omwanya, ebiro by’okuhendera, brochure, ebishushani, entunguuka y’okuzimba n’ebyatundwa. Buri pulojekiti neeguma omu kushwijuma kuhisya yaahamiibwe.', submitWhatsApp: 'Gumizamu na WhatsApp', submitEmail: 'Shaba tiimu ekugarukemu na email', submitCall: 'Shaba okukwetwa', noProjectsTitle: 'Tihariho pulojekiti ehamiibwe erikuhika aha kuronda oku', noProjectsBody: 'Pulojekiti ensya tizireebwa abantu kuhisya tiimu ya makaug yaahamya amakuru. Teeraho omwanya ogundi nari otushabe kushwijuma pulojekiti.', noProjectsSummary: 'Tihariho pulojekiti ehamiibwe eboine', projectsFound: 'Pulojekiti ezihamiibwe {count} ziboine', enquireProject: 'Buuza aha {name}'
    },
    rn: {
      heroEyebrow: 'Entunguuka nsya omuri Uganda', heroTitle: 'Shaka eka yawe y’omumaisho etakazimbirwe', heroSubtitle: 'Reeba pulojekiti za ebitakombekirwe ezihamiibwe, geragyeranisa amaka, omanye okuhika kw’okuzimba n’okutunda, kandi oteekateeke okusasura omu shiringi za Uganda.', projectSearch: 'Pulojekiti, ekicweka nari omwombeki', location: 'Ekicweka', allLocations: 'Ebicweka byona', bedrooms: 'Ebishenge', anyBedrooms: 'Ebishenge byona', oneBedroom: 'Ekishenge 1', twoBedrooms: 'Ebishenge 2', threeBedrooms: 'Ebishenge 3', fourBedrooms: 'Ebishenge 4+', maximumPrice: 'Omuhendo gw’ahaiguru', anyPrice: 'Omuhendo gwona', search: 'Shaka', sectionEyebrow: 'Ebitakombekirwe Uganda', newProjects: 'Pulojekiti nsya', loadingProjects: 'Pulojekiti ezihamiibwe nizitwarwa...', listProject: 'Taho pulojekiti ya ebitakombekirwe', reviewTitle: 'Shwijuma etakashohorwe', reviewBody: 'Pulojekiti nizireebwa hanu tiimu ya makaug yaaheza kuhamya omwombeki, ekicweka, emihendo, okuhika n’amaka agarikwija kubaho.', paymentsTitle: 'Teekateeka okusasura', paymentsBody: 'Toorana eka okore enteekateeka y’okusasura omu UGX erimu ebiro, reero ogeragyeranise mortgage.', backToProjects: 'Garuka aha pulojekiti za ebitakombekirwe', partner: 'Kora na makaug', contactQuestion: 'Nooyenda tiimu ekukwateho eta?', close: 'Gara', continueChat: 'Gumizamu omu chat', email: 'Email', replyEmail: 'Garukamu na email', callMe: 'Nyeta', chooseTime: 'Toorana obwire', yourName: 'Eiziina ryawe', fullName: 'Eiziina ryona', phone: 'WhatsApp / esimu', preferredCallTime: 'Obwire bw’okukwetera', contactNote: 'Nitwija kubuuza eiziina rya pulojekiti, ekicweka, ebiro by’okuhendera, brochure, ebishushani, okuhika kw’okuzimba n’ebyatundwa. Buri pulojekiti neeguma omu kushwijuma kuhisya yaahamiibwe.', submitWhatsApp: 'Gumizamu na WhatsApp', submitEmail: 'Shaba tiimu ekugarukemu na email', submitCall: 'Shaba okukwetwa', noProjectsTitle: 'Tihariho pulojekiti ehamiibwe erikuhika aha kushaka oku', noProjectsBody: 'Pulojekiti nsya tizireebwa abantu kuhisya tiimu ya makaug yaahamya amakuru. Teeraho ekicweka ekindi nari otushabe kushwijuma pulojekiti.', noProjectsSummary: 'Tihariho pulojekiti ehamiibwe eboine', projectsFound: 'Pulojekiti ezihamiibwe {count} ziboine', enquireProject: 'Buuza aha {name}'
    },
    sm: {
      heroEyebrow: 'Enkulaakulana empyaka mu Uganda', heroTitle: 'Noonia amaka go ag’omu maiso nga gakaali kuzimbibwa', heroSubtitle: 'Kebera pulojekiti dha ebitannazimbibwa edhikakasiddwa, gerageranya ebika by’amaka, omanye okuzimba n’okutunda bwe biri, era otegekere okusasula mu shiringi dha Uganda.', projectSearch: 'Pulojekiti, ekifo oba omuzimbi', location: 'Ekifo', allLocations: 'Ebifo byonabyona', bedrooms: 'Ebisenge', anyBedrooms: 'Ebisenge byonabyona', oneBedroom: 'Ekisenge 1', twoBedrooms: 'Ebisenge 2', threeBedrooms: 'Ebisenge 3', fourBedrooms: 'Ebisenge 4+', maximumPrice: 'Omuwendo ogusembayo', anyPrice: 'Omuwendo gwonagwona', search: 'Noonia', sectionEyebrow: 'Ebitannazimbibwa Uganda', newProjects: 'Pulojekiti empyaka', loadingProjects: 'Pulojekiti edhikakasiddwa dhitikkibwa...', listProject: 'Teeka pulojekiti ya ebitannazimbibwa', reviewTitle: 'Kebera nga ekaali kufulumizibwa', reviewBody: 'Pulojekiti eboneka ano oluvainhuma lwa tiimu ya makaug okukakasa omuzimbi, ekifo, emiwendo, okuzimba n’amaka agakaaliwo.', paymentsTitle: 'Teekateeka okusasula', paymentsBody: 'Londa eka era okole enteekateeka y’okusasula mu UGX eraga ennaku, oluvainhuma gerageranya mortgage.', backToProjects: 'Irayo ku pulojekiti dha ebitannazimbibwa', partner: 'Koleragana ne makaug', contactQuestion: 'Oyenda tiimu ekutuukirire etya?', close: 'Gala', continueChat: 'Weeyongereyo mu chat', email: 'Email', replyEmail: 'Ddamu ku email', callMe: 'Nkubira', chooseTime: 'Londa obwire', yourName: 'Eriina lyo', fullName: 'Eriina lyonalyona', phone: 'WhatsApp / esimu', preferredCallTime: 'Obwire bw’oyenda okukubirwamu', contactNote: 'Tuja kubuuza eriina lya pulojekiti, ekifo, olunaku lw’okumaliriza, brochure, ebifaananyi, okuzimba n’ebyatundibwa. Buli pulojekiti esigala mu kwekenneenya okutuusa ng’ekakasiddwa.', submitWhatsApp: 'Weeyongereyo ku WhatsApp', submitEmail: 'Saba tiimu ekuddemu ku email', submitCall: 'Saba okukubirwa', noProjectsTitle: 'Ezira pulojekiti nkakafu ekwatagana n’okunoonia kuno', noProjectsBody: 'Pulojekiti empyaka tedhiboneka bantu okutuusa tiimu ya makaug ng’ekakasizza amakuru. Gezaaku ekifo ekindi oba tusabe tugikebere.', noProjectsSummary: 'Ezira pulojekiti nkakafu ezuuliddwa', projectsFound: 'Pulojekiti nkakafu {count} ezuuliddwa', enquireProject: 'Buuza ku {name}'
    },
    am: {
      heroEyebrow: 'በዩጋንዳ አዳዲስ የልማት ፕሮጀክቶች', heroTitle: 'የወደፊት ቤትዎን ከመገንባቱ በፊት ያግኙ', heroSubtitle: 'የተረጋገጡ የቅድመ-ግንባታ ፕሮጀክቶችን ይመልከቱ፣ የቤት ዓይነቶችን ያወዳድሩ፣ የግንባታና የሽያጭ ሂደትን ይከታተሉ፣ ክፍያንም በዩጋንዳ ሺሊንግ ያቅዱ።', projectSearch: 'ፕሮጀክት፣ አካባቢ ወይም አልሚ', location: 'አካባቢ', allLocations: 'ሁሉም አካባቢዎች', bedrooms: 'መኝታ ቤቶች', anyBedrooms: 'ማንኛውም መኝታ ቤት', oneBedroom: '1 መኝታ ቤት', twoBedrooms: '2 መኝታ ቤቶች', threeBedrooms: '3 መኝታ ቤቶች', fourBedrooms: '4+ መኝታ ቤቶች', maximumPrice: 'ከፍተኛ ዋጋ', anyPrice: 'ማንኛውም ዋጋ', search: 'ፈልግ', sectionEyebrow: 'Off plan Uganda', newProjects: 'አዳዲስ ፕሮጀክቶች', loadingProjects: 'የተረጋገጡ ፕሮጀክቶች በመጫን ላይ...', listProject: 'የቅድመ-ግንባታ ፕሮጀክት ያስገቡ', reviewTitle: 'ከመለቀቁ በፊት ምርመራ', reviewBody: 'ፕሮጀክቶች አልሚው፣ አካባቢው፣ ዋጋው፣ የግንባታ ሂደቱና ተገኝነቱ በmakaug ቡድን ከተረጋገጠ በኋላ ብቻ እዚህ ይታያሉ።', paymentsTitle: 'ክፍያዎችን ያቅዱ', paymentsBody: 'ቤት ይምረጡና ቀን ያለው የUGX የክፍያ እቅድ ይፍጠሩ። ከዚያ የብድር አማራጮችን ያወዳድሩ።', backToProjects: 'ወደ ቅድመ-ግንባታ ፕሮጀክቶች ተመለስ', partner: 'ከmakaug ጋር ይስሩ', contactQuestion: 'ቡድኑ እንዴት እንዲያገኝዎት ይፈልጋሉ?', close: 'ዝጋ', continueChat: 'በውይይት ቀጥል', email: 'ኢሜይል', replyEmail: 'በኢሜይል መልስ', callMe: 'ይደውሉልኝ', chooseTime: 'ጊዜ ይምረጡ', yourName: 'ስምዎ', fullName: 'ሙሉ ስም', phone: 'WhatsApp / ስልክ', preferredCallTime: 'የሚመች የጥሪ ጊዜ', contactNote: 'የፕሮጀክቱን ስም፣ አካባቢ፣ የማጠናቀቂያ ቀን፣ ብሮሹር፣ ምስሎች፣ የግንባታ ሂደትና ወቅታዊ ሽያጭ እንጠይቃለን። ሁሉም ፕሮጀክት እስኪረጋገጥ ድረስ በሰራተኞች ምርመራ ውስጥ ይቆያል።', submitWhatsApp: 'በWhatsApp ቀጥል', submitEmail: 'ቡድኑ ኢሜይል እንዲልክልኝ ጠይቅ', submitCall: 'ጥሪ ጠይቅ', noProjectsTitle: 'ከዚህ ፍለጋ ጋር የሚዛመድ የተረጋገጠ ፕሮጀክት የለም', noProjectsBody: 'አዳዲስ ፕሮጀክቶች መረጃቸው በmakaug ቡድን እስኪረጋገጥ ድረስ በይፋ አይታዩም። ሌላ አካባቢ ይሞክሩ ወይም ፕሮጀክት እንድንመረምር ይጠይቁ።', noProjectsSummary: 'የተረጋገጠ ፕሮጀክት አልተገኘም', projectsFound: '{count} የተረጋገጡ ፕሮጀክቶች ተገኝተዋል', enquireProject: 'ስለ {name} ይጠይቁ'
    },
    ar: {
      heroEyebrow: 'مشروعات جديدة في أوغندا', heroTitle: 'اعثر على منزلك المستقبلي قبل اكتمال بنائه', heroSubtitle: 'استكشف مشروعات البيع على المخطط التي تم التحقق منها، وقارن أنواع الوحدات، وتابع تقدم البناء والمبيعات، وخطط للدفعات بالشلن الأوغندي.', projectSearch: 'المشروع أو المنطقة أو المطور', location: 'الموقع', allLocations: 'كل المواقع', bedrooms: 'غرف النوم', anyBedrooms: 'أي عدد من الغرف', oneBedroom: 'غرفة نوم واحدة', twoBedrooms: 'غرفتا نوم', threeBedrooms: '3 غرف نوم', fourBedrooms: '4+ غرف نوم', maximumPrice: 'السعر الأقصى', anyPrice: 'أي سعر', search: 'بحث', sectionEyebrow: 'مشروعات أوغندا على المخطط', newProjects: 'مشروعات جديدة', loadingProjects: 'جارٍ تحميل المشروعات التي تم التحقق منها...', listProject: 'أدرج مشروعاً على المخطط', reviewTitle: 'مراجعة قبل النشر', reviewBody: 'لا تظهر المشروعات هنا إلا بعد أن يتحقق فريق makaug من المطور والموقع والأسعار والتقدم ودليل التوفر.', paymentsTitle: 'خطط للدفعات', paymentsBody: 'اختر وحدة وأنشئ جدولاً توضيحياً مؤرخاً للأقساط بالشلن الأوغندي، ثم قارن خيارات الرهن العقاري.', backToProjects: 'العودة إلى مشروعات البيع على المخطط', partner: 'تعاون مع makaug', contactQuestion: 'كيف تفضل أن يتواصل معك الفريق؟', close: 'إغلاق', continueChat: 'المتابعة في المحادثة', email: 'البريد الإلكتروني', replyEmail: 'الرد بالبريد الإلكتروني', callMe: 'اتصلوا بي', chooseTime: 'اختر وقتاً', yourName: 'اسمك', fullName: 'الاسم الكامل', phone: 'WhatsApp / الهاتف', preferredCallTime: 'وقت الاتصال المفضل', contactNote: 'سنطلب اسم المشروع وموقعه وتاريخ اكتماله والكتيب والصور وتقدم البناء والمبيعات الحالية. يبقى كل مشروع قيد مراجعة الموظفين حتى يتم التحقق منه.', submitWhatsApp: 'المتابعة عبر WhatsApp', submitEmail: 'اطلب من الفريق مراسلتي', submitCall: 'اطلب مكالمة', noProjectsTitle: 'لا توجد مشروعات موثقة تطابق هذا البحث بعد', noProjectsBody: 'لا تظهر المشروعات الجديدة في النتائج العامة حتى يتحقق فريق makaug من المعلومات. جرّب موقعاً آخر أو اطلب منا مراجعة مشروع.', noProjectsSummary: 'لم يتم العثور على مشروعات موثقة', projectsFound: 'تم العثور على {count} مشروع موثق', enquireProject: 'استفسر عن {name}'
    }
  };

  const OFF_PLAN_COMPACT_I18N = {
    en: { heroTitle: 'New off-plan projects', heroSubtitle: 'Explore developments, compare homes and plan your payments.', projectSearch: 'Location, project or developer', propertyType: 'Property type', paymentPlan: 'Payment plan', filters: 'Filters', map: 'Map', projects: 'Projects', askAi: 'Ask AI', aiTitle: 'Ask AI about off-plan', aiSubtitle: 'Describe the project, location or payment plan you need.', mapNote: 'Area markers are shown until an exact project pin is confirmed.', loadingProjects: 'Loading projects...', projectsFound: '{count} project(s) found', noProjectsSummary: 'No projects found' },
    lg: { heroTitle: 'Pulojekiti za ebitannaba kuzimbibwa empya', heroSubtitle: 'Kebera pulojekiti, gerageranya amaka era oteekateeke okusasula.', projectSearch: 'Ekifo, pulojekiti oba omuzimbi', propertyType: 'Ekika ky’ennyumba', paymentPlan: 'Enteekateeka y’okusasula', filters: 'Sengeka', map: 'Maapu', projects: 'Pulojekiti', askAi: 'Buuza AI', aiTitle: 'Buuza AI ku ebitannaba kuzimbibwa', aiSubtitle: 'Nyonyola pulojekiti, ekifo oba enteekateeka y’okusasula gy’onooya.', mapNote: 'Maapu eraga ekitundu okutuusa ekifo kya pulojekiti kikakasiddwa.', loadingProjects: 'Pulojekiti zitikkibwa...', projectsFound: 'Pulojekiti {count} ezuuliddwa', noProjectsSummary: 'Tewali pulojekiti ezuuliddwa' },
    sw: { heroTitle: 'Miradi mipya ya kabla ya kukamilika', heroSubtitle: 'Chunguza miradi, linganisha nyumba na upange malipo.', projectSearch: 'Eneo, mradi au msanidi', propertyType: 'Aina ya nyumba', paymentPlan: 'Mpango wa malipo', filters: 'Vichujio', map: 'Ramani', projects: 'Miradi', askAi: 'Uliza AI', aiTitle: 'Uliza AI kuhusu kabla ya kukamilika', aiSubtitle: 'Eleza mradi, eneo au mpango wa malipo unaohitaji.', mapNote: 'Alama zinaonyesha eneo hadi mahali halisi pa mradi lithibitishwe.', loadingProjects: 'Inapakia miradi...', projectsFound: 'Miradi {count} imepatikana', noProjectsSummary: 'Hakuna miradi iliyopatikana' },
    ac: { heroTitle: 'Purujekti manyen me ot ma pud pe kigedo', heroSubtitle: 'Nen purujekti, por odi ki yub cul.', projectSearch: 'Kabedo, purujekti onyo lagwedo', propertyType: 'Kit ot', paymentPlan: 'Yub me cul', filters: 'Yek', map: 'Map', projects: 'Purujekti', askAi: 'Peny AI', aiTitle: 'Peny AI pi ot ma pud pe kigedo', aiSubtitle: 'Tit purujekti, kabedo onyo yub cul ma imito.', mapNote: 'Map nyutu kabedo naka kimoko kabedo kikome me purujekti.', loadingProjects: 'Tye ka cano purujekti...', projectsFound: 'Purujekti {count} ononge', noProjectsSummary: 'Purujekti pe ononge' },
    ny: { heroTitle: 'Pulojekiti ensya za ebitakombekirwe', heroSubtitle: 'Reeba pulojekiti, geragyeranisa amaka kandi oteekateeke okusasura.', projectSearch: 'Omwanya, pulojekiti nari omwombeki', propertyType: 'Ekika ky’eka', paymentPlan: 'Enteekateeka y’okusasura', filters: 'Shwijuma', map: 'Maapu', projects: 'Pulojekiti', askAi: 'Buuza AI', aiTitle: 'Buuza AI aha ebitakombekirwe', aiSubtitle: 'Shoboorora pulojekiti, omwanya nari enteekateeka y’okusasura.', mapNote: 'Maapu neeyoreka omwanya okuhitsya ahari pulojekiti hahamiibwe.', loadingProjects: 'Pulojekiti nizitwarwa...', projectsFound: 'Pulojekiti {count} ziboine', noProjectsSummary: 'Tihariho pulojekiti eboine' },
    rn: { heroTitle: 'Pulojekiti nsya za ebitakombekirwe', heroSubtitle: 'Reeba pulojekiti, geragyeranisa amaka kandi oteekateeke okusasura.', projectSearch: 'Ekicweka, pulojekiti nari omwombeki', propertyType: 'Ekika ky’eka', paymentPlan: 'Enteekateeka y’okusasura', filters: 'Shwijuma', map: 'Maapu', projects: 'Pulojekiti', askAi: 'Buuza AI', aiTitle: 'Buuza AI aha ebitakombekirwe', aiSubtitle: 'Shoboorora pulojekiti, ekicweka nari enteekateeka y’okusasura.', mapNote: 'Maapu neeyoreka ekicweka okuhitsya ahari pulojekiti hahamiibwe.', loadingProjects: 'Pulojekiti nizitwarwa...', projectsFound: 'Pulojekiti {count} ziboine', noProjectsSummary: 'Tihariho pulojekiti eboine' },
    sm: { heroTitle: 'Pulojekiti empyaka dha ebitannazimbibwa', heroSubtitle: 'Kebera pulojekiti, gerageranya amaka era otegeke okusasula.', projectSearch: 'Ekifo, pulojekiti oba omuzimbi', propertyType: 'Ekika ky’enhumba', paymentPlan: 'Enteekateeka y’okusasula', filters: 'Sengeka', map: 'Maapu', projects: 'Pulojekiti', askAi: 'Buuza AI', aiTitle: 'Buuza AI ku ebitannazimbibwa', aiSubtitle: 'Nyonyola pulojekiti, ekifo oba enteekateeka y’okusasula gy’onoina.', mapNote: 'Maapu eraga ekitundu okutuusa ekifo kya pulojekiti kikakasiddwa.', loadingProjects: 'Pulojekiti dhitikkibwa...', projectsFound: 'Pulojekiti {count} dhizuuliddwa', noProjectsSummary: 'Ezira pulojekiti ezuuliddwa' },
    am: { heroTitle: 'አዳዲስ የቅድመ-ግንባታ ፕሮጀክቶች', heroSubtitle: 'ፕሮጀክቶችን ይመልከቱ፣ ቤቶችን ያወዳድሩ እና ክፍያዎን ያቅዱ።', projectSearch: 'አካባቢ፣ ፕሮጀክት ወይም አልሚ', propertyType: 'የንብረት ዓይነት', paymentPlan: 'የክፍያ ዕቅድ', filters: 'ማጣሪያዎች', map: 'ካርታ', projects: 'ፕሮጀክቶች', askAi: 'AIን ይጠይቁ', aiTitle: 'ስለ ቅድመ-ግንባታ AIን ይጠይቁ', aiSubtitle: 'የሚፈልጉትን ፕሮጀክት፣ አካባቢ ወይም የክፍያ ዕቅድ ይግለጹ።', mapNote: 'ትክክለኛው የፕሮጀክት ቦታ እስኪረጋገጥ ድረስ የአካባቢ ምልክቶች ይታያሉ።', loadingProjects: 'ፕሮጀክቶችን በመጫን ላይ...', projectsFound: '{count} ፕሮጀክቶች ተገኝተዋል', noProjectsSummary: 'ምንም ፕሮጀክት አልተገኘም' },
    ar: { heroTitle: 'مشروعات جديدة على المخطط', heroSubtitle: 'استكشف المشروعات وقارن المنازل وخطط لدفعاتك.', projectSearch: 'الموقع أو المشروع أو المطور', propertyType: 'نوع العقار', paymentPlan: 'خطة الدفع', filters: 'التصفية', map: 'الخريطة', projects: 'المشروعات', askAi: 'اسأل الذكاء الاصطناعي', aiTitle: 'اسأل عن مشروعات البيع على المخطط', aiSubtitle: 'صف المشروع أو الموقع أو خطة الدفع التي تحتاجها.', mapNote: 'تظهر علامات المنطقة إلى أن يتم تأكيد الموقع الدقيق للمشروع.', loadingProjects: 'جارٍ تحميل المشروعات...', projectsFound: 'تم العثور على {count} مشروع', noProjectsSummary: 'لم يتم العثور على مشروعات' }
  };

  const OFF_PLAN_DETAIL_I18N = {
    en: {
      verifiedProject: 'Verified project', sourceDetails: 'Source details supplied', delivery: 'Delivery', toConfirm: 'To be confirmed', homes: 'Homes', launchPrice: 'Launch price', monthPlan: '{count}-month payment plan', viewBroker: 'View broker', projectTeam: 'Project team', development: 'Development', projectImage: 'Project image', viewPhotos: 'View all {count} photos', projectGallery: 'Project gallery', expectedCompletion: 'Expected completion', construction: 'Construction', percentComplete: '{count}% complete', homesSold: 'Homes sold', homesRemaining: 'Homes remaining', aboutDevelopment: 'About the development', projectContact: 'Project contact', linkedProfile: 'Linked makaug broker profile', viewProfile: 'View profile', chooseHome: 'Choose a home', unitTypesPrices: 'Unit types and prices', guidePrices: 'UGX guide · source prices in USD', homeType: 'Home type', size: 'Size', guidePrice: 'Guide price', calculate: 'Calculate', unitVerifying: 'Unit details are being verified.', priceRequest: 'Price on request', projectProgress: 'Project progress', constructionCompleted: 'Construction completed', paymentPlan: 'Payment plan', milestonesVerifying: 'The payment milestones are being verified.', step: 'Step {count}', paymentMilestone: 'Payment milestone', monthlyInstalments: '{count} monthly instalments', termsVerify: 'Terms to verify', buildYourOwn: 'Build your own', buildSchedule: 'Build your illustrative schedule', homePrice: 'Home price', currency: 'Currency', upfrontDeposit: 'Upfront deposit %', reservationFee: 'Reservation fee', paymentMonths: 'Payment months', calculateDates: 'Calculate payment dates', mortgageOptions: 'Mortgage options without leaving this page', mortgageIntro: 'Compare current public lender information. Eligibility, rates and approval remain lender decisions.', showMortgage: 'Show mortgage providers', hideMortgage: 'Hide mortgage providers', rate: 'Indicative rate', quoteRequired: 'Current quote required', minDeposit: 'Minimum deposit', term: 'Maximum term', years: '{count} years', officialDetails: 'Official details', locationArea: 'Location and area', widerArea: 'The map shows the wider area; the exact development pin is being confirmed.', confirmTravel: 'Confirm travel times and the exact site before making a commitment.', nearbyEssentials: 'Nearby essentials', nearbyLive: 'Live Google Maps results around the area point. Confirm distances from the exact development site.', projectVideo: 'Project video', disclaimerTitle: 'Off-plan information can change.', disclaimerBody: 'Fraud, false documents and misleading project information are not accepted. Verify approvals, title, developer identity, the sale agreement, payment destination, specifications, dates and current availability. Artist impressions may differ from the finished project. Obtain independent legal and financial advice.', pricesFrom: 'Prices from', confirmPrice: 'Confirm the current price and availability before payment.', enquireThis: 'Enquire with {name}', downloadBrochure: 'Download brochure', shareProject: 'Share this project', upfront: 'Upfront', monthlyFrom: 'Monthly from', finalDate: 'Final payment date', viewPayments: 'View all {count} payment dates', calcDisclaimer: 'Illustration only. Confirm the signed payment plan, fees, taxes and exchange-rate effects with the developer and your adviser.', calculating: 'Calculating...', mapUnavailable: 'Google Maps is temporarily unavailable.', openMaps: 'Open in Google Maps', areaOverviewFallback: 'Confirm schools, healthcare, transport links and travel times after the exact site pin is verified.', previewDescription: 'Townhouse project in Entebbe with 2, 3 and 4 bedroom homes. Kazi Honest supplied project images, investor-offer prices, a 15-month payment period and a USD 1,500 reservation figure. The developer, completion date, exact site pin, construction progress and current availability are still being confirmed.', requiredInfoTitle: 'Have this project information ready', requiredInfo: 'Project name|Developer or owner|Exact location and map pin|Expected completion date|Brochure and approvals|Project and construction images|Unit types and current prices|Payment plan and reservation fee|Construction progress|Homes sold and remaining', fraudWarning: 'Fraud and false information are not accepted. makaug verifies submissions and keeps every new project in staff review until the evidence is checked.', projectDetails: 'Project details you already have (optional)', projectDetailsPlaceholder: 'Project name, developer, location, completion date, prices, payment plan and links to supporting material', contactKaziNote: 'Your enquiry is recorded by makaug and WhatsApp opens directly with {name}, the listed project contact.'
    },
    lg: {
      verifiedProject: 'Pulojekiti ekakasiddwa', sourceDetails: 'Ebiva ku nsibuko biweereddwa', delivery: 'Okuggwa', toConfirm: 'Kyakukakasibwa', homes: 'Amaka', launchPrice: 'Omuwendo ogusooka', monthPlan: 'Enteekateeka ya myezi {count}', viewBroker: 'Laba broker', projectTeam: 'Ttiimu ya pulojekiti', development: 'Enkulaakulana', projectImage: 'Ekifaananyi kya pulojekiti', viewPhotos: 'Laba ebifaananyi {count}', projectGallery: 'Ebifaananyi bya pulojekiti', expectedCompletion: 'Okuggwa okusuubirwa', construction: 'Okuzimba', percentComplete: '{count}% ewedde', homesSold: 'Amaka agatundiddwa', homesRemaining: 'Amaka agasigadde', aboutDevelopment: 'Ebikwata ku nkulaakulana', projectContact: 'Omuntu wa pulojekiti', linkedProfile: 'Profile ya broker ku makaug', viewProfile: 'Laba profile', chooseHome: 'Londa amaka', unitTypesPrices: 'Ebika by’amaka n’emiwendo', guidePrices: 'Emiwendo gya UGX · ensibuko mu USD', homeType: 'Ekika ky’amaka', size: 'Obunene', guidePrice: 'Omuwendo ogulaga', calculate: 'Bala', unitVerifying: 'Ebikwata ku nnyumba bikyakeberwa.', priceRequest: 'Buuza omuwendo', projectProgress: 'Enkulaakulana ya pulojekiti', constructionCompleted: 'Okuzimba okuwedde', paymentPlan: 'Enteekateeka y’okusasula', milestonesVerifying: 'Emitendera gy’okusasula gikyaweebwa obukakafu.', step: 'Omutendera {count}', paymentMilestone: 'Omutendera gw’okusasula', monthlyInstalments: 'Emisolo gya mwezi {count}', termsVerify: 'Amateeka gakukeberwa', buildYourOwn: 'Kola eyiyo', buildSchedule: 'Kola enteekateeka yo ey’okugeza', homePrice: 'Omuwendo gw’amaka', currency: 'Ssente', upfrontDeposit: 'Deposit esooka %', reservationFee: 'Ssente z’okukwata', paymentMonths: 'Emyezi gy’okusasula', calculateDates: 'Bala ennaku z’okusasula', mortgageOptions: 'Laba mortgage nga tofulumye ku lupapula', mortgageIntro: 'Gerageranya ebiva ku ba lender. Okukkiriza n’emiwendo bisalibwawo lender.', showMortgage: 'Laga abawa mortgage', hideMortgage: 'Kweka abawa mortgage', rate: 'Rate elagiddwa', quoteRequired: 'Buuza omuwendo gwa kati', minDeposit: 'Deposit entono', term: 'Ekiseera ekisinga', years: 'Emyaka {count}', officialDetails: 'Ebikwata ku nsibuko', locationArea: 'Ekifo n’ekitundu', widerArea: 'Maapu eraga ekitundu; pin entuufu ekyakeberwa.', confirmTravel: 'Kakasa obudde bw’olugendo n’ekifo entuufu nga tonnasalawo.', nearbyEssentials: 'Ebyetaagisa ebiri okumpi', nearbyLive: 'Ebiva ku Google Maps ebya kati okwetooloola ekitundu. Kakasa amabanga okuva ku kifo entuufu.', projectVideo: 'Vidiyo ya pulojekiti', disclaimerTitle: 'Ebikwata ku ebitannaba kuzimbibwa biyinza okukyuka.', disclaimerBody: 'Obufere, ebiwandiiko eby’obulimba n’amawulire agabuzaabuza tebikkirizibwa. Kakasa olukusa, title, omuzimbi, endagaano, gy’osasula, specs, ennaku n’amaka agaliwo. Funa amagezi ga looya n’ebyensimbi.', pricesFrom: 'Emiwendo gitandikira ku', confirmPrice: 'Kakasa omuwendo n’amaka agaliwo nga tonnasasula.', enquireThis: 'Buuza {name}', downloadBrochure: 'Wanula brochure', shareProject: 'Gabana pulojekiti', upfront: 'Esooka', monthlyFrom: 'Buli mwezi okuva ku', finalDate: 'Olunaku olusembayo', viewPayments: 'Laba ennaku zonna {count}', calcDisclaimer: 'Kya kulaga kyokka. Kakasa endagaano, fees, omusolo n’enkyukakyuka ya ssente n’omuzimbi n’omuwabuzi.', calculating: 'Kibalibwa...', mapUnavailable: 'Google Maps teriwo kati.', openMaps: 'Ggulawo Google Maps', areaOverviewFallback: 'Kakasa amasomero, amalwaliro n’entambula oluvannyuma lwa pin entuufu okukakasibwa.', previewDescription: 'Pulojekiti ya townhouses mu Entebbe erimu amaka ag’ebisenge 2, 3 ne 4. Kazi Honest yawa ebifaananyi, emiwendo gya investor, enteekateeka ya myezi 15 ne USD 1,500 ez’okukwata. Omuzimbi, olunaku lw’okuggwa, pin entuufu, okuzimba n’amaka agaliwo bikyakeberwa.', requiredInfoTitle: 'Teekateeka ebikwata ku pulojekiti bino', requiredInfo: 'Erinnya lya pulojekiti|Omuzimbi oba nnannyini|Ekifo entuufu ne pin|Olunaku lw’okuggwa|Brochure n’obukakafu|Ebifaananyi bya pulojekiti n’okuzimba|Ebika by’amaka n’emiwendo|Enteekateeka y’okusasula ne reservation|Okuzimba kwe kutuuse|Amaka agatundiddwa n’agasigadde', fraudWarning: 'Obufere n’amawulire ag’obulimba tebikkirizibwa. makaug ekebera buli kusaba era pulojekiti empya esigala mu review okutuusa obukakafu nga bukebereddwa.', projectDetails: 'Ebikwata ku pulojekiti by’olina (si kya tteeka)', projectDetailsPlaceholder: 'Erinnya, omuzimbi, ekifo, olunaku, emiwendo, ensasula ne links z’obukakafu', contactKaziNote: 'Okubuuza kwo kuterekebwa ku makaug era WhatsApp egguka butereevu eri {name}, omuntu wa pulojekiti.'
    },
    sw: {
      verifiedProject: 'Mradi uliothibitishwa', sourceDetails: 'Taarifa za chanzo zimetolewa', delivery: 'Kukamilika', toConfirm: 'Inathibitishwa', homes: 'Nyumba', launchPrice: 'Bei ya kuanzia', monthPlan: 'Mpango wa miezi {count}', viewBroker: 'Tazama wakala', projectTeam: 'Timu ya mradi', development: 'Mradi', projectImage: 'Picha ya mradi', viewPhotos: 'Tazama picha zote {count}', projectGallery: 'Picha za mradi', expectedCompletion: 'Tarehe ya kukamilika', construction: 'Ujenzi', percentComplete: '{count}% imekamilika', homesSold: 'Nyumba zilizouzwa', homesRemaining: 'Nyumba zilizobaki', aboutDevelopment: 'Kuhusu mradi', projectContact: 'Mawasiliano ya mradi', linkedProfile: 'Wasifu wa wakala wa makaug', viewProfile: 'Tazama wasifu', chooseHome: 'Chagua nyumba', unitTypesPrices: 'Aina za nyumba na bei', guidePrices: 'Mwongozo wa UGX · bei za chanzo ni USD', homeType: 'Aina ya nyumba', size: 'Ukubwa', guidePrice: 'Bei ya mwongozo', calculate: 'Kokotoa', unitVerifying: 'Taarifa za nyumba zinathibitishwa.', priceRequest: 'Omba bei', projectProgress: 'Maendeleo ya mradi', constructionCompleted: 'Ujenzi uliokamilika', paymentPlan: 'Mpango wa malipo', milestonesVerifying: 'Hatua za malipo zinathibitishwa.', step: 'Hatua {count}', paymentMilestone: 'Hatua ya malipo', monthlyInstalments: 'Malipo {count} ya kila mwezi', termsVerify: 'Masharti yanathibitishwa', buildYourOwn: 'Tengeneza wako', buildSchedule: 'Tengeneza ratiba yako ya mfano', homePrice: 'Bei ya nyumba', currency: 'Sarafu', upfrontDeposit: 'Amana ya awali %', reservationFee: 'Ada ya kuhifadhi', paymentMonths: 'Miezi ya malipo', calculateDates: 'Kokotoa tarehe za malipo', mortgageOptions: 'Linganisha mikopo bila kuondoka hapa', mortgageIntro: 'Linganisha taarifa za umma za wakopeshaji. Ustahiki, riba na idhini huamuliwa na mkopeshaji.', showMortgage: 'Onyesha wakopeshaji', hideMortgage: 'Ficha wakopeshaji', rate: 'Riba elekezi', quoteRequired: 'Omba bei ya sasa', minDeposit: 'Amana ya chini', term: 'Muda wa juu', years: 'Miaka {count}', officialDetails: 'Taarifa rasmi', locationArea: 'Eneo na mazingira', widerArea: 'Ramani inaonyesha eneo pana; mahali halisi pa mradi bado panathibitishwa.', confirmTravel: 'Thibitisha muda wa safari na eneo halisi kabla ya kuamua.', nearbyEssentials: 'Huduma za karibu', nearbyLive: 'Matokeo ya sasa ya Google Maps karibu na eneo. Thibitisha umbali kutoka mahali halisi pa mradi.', projectVideo: 'Video ya mradi', disclaimerTitle: 'Taarifa za kabla ya kukamilika zinaweza kubadilika.', disclaimerBody: 'Udanganyifu, nyaraka bandia na taarifa za kupotosha hazikubaliki. Thibitisha vibali, hati, msanidi, mkataba, malipo, vipimo, tarehe na upatikanaji. Pata ushauri huru wa sheria na fedha.', pricesFrom: 'Bei kuanzia', confirmPrice: 'Thibitisha bei na upatikanaji kabla ya kulipa.', enquireThis: 'Wasiliana na {name}', downloadBrochure: 'Pakua brosha', shareProject: 'Shiriki mradi', upfront: 'Malipo ya awali', monthlyFrom: 'Kwa mwezi kuanzia', finalDate: 'Tarehe ya mwisho', viewPayments: 'Tazama tarehe zote {count}', calcDisclaimer: 'Mfano tu. Thibitisha mpango uliosainiwa, ada, kodi na athari za sarafu na msanidi pamoja na mshauri wako.', calculating: 'Inakokotoa...', mapUnavailable: 'Google Maps haipatikani kwa sasa.', openMaps: 'Fungua Google Maps', areaOverviewFallback: 'Thibitisha shule, hospitali, usafiri na muda wa safari baada ya pini halisi kuthibitishwa.', previewDescription: 'Mradi wa nyumba za mjini Entebbe wenye nyumba za vyumba 2, 3 na 4. Kazi Honest alitoa picha, bei za wawekezaji, kipindi cha malipo cha miezi 15 na ada ya kuhifadhi ya USD 1,500. Msanidi, tarehe ya kukamilika, pini halisi, maendeleo ya ujenzi na upatikanaji bado vinathibitishwa.', requiredInfoTitle: 'Andaa taarifa hizi za mradi', requiredInfo: 'Jina la mradi|Msanidi au mmiliki|Eneo halisi na pini|Tarehe ya kukamilika|Brosha na vibali|Picha za mradi na ujenzi|Aina za nyumba na bei|Mpango wa malipo na ada ya kuhifadhi|Maendeleo ya ujenzi|Nyumba zilizouzwa na zilizobaki', fraudWarning: 'Udanganyifu na taarifa za uongo hazikubaliki. makaug hukagua kila uwasilishaji na mradi mpya hubaki kwenye ukaguzi hadi ushahidi uthibitishwe.', projectDetails: 'Taarifa ulizonazo tayari (si lazima)', projectDetailsPlaceholder: 'Jina, msanidi, eneo, tarehe, bei, mpango wa malipo na viungo vya ushahidi', contactKaziNote: 'Swali lako linarekodiwa na makaug na WhatsApp itafunguka moja kwa moja kwa {name}, mawasiliano ya mradi.'
    },
    ac: {}, ny: {}, rn: {}, sm: {}, am: {}, ar: {}
  };

  Object.assign(OFF_PLAN_DETAIL_I18N.ac, OFF_PLAN_DETAIL_I18N.en, { aboutDevelopment: 'Lok i kom purujekti', projectContact: 'Dano me purujekti', viewProfile: 'Nen profile', chooseHome: 'Yer ot', unitTypesPrices: 'Kit odi ki wel', projectProgress: 'Kit purujekti odonyo kwede', paymentPlan: 'Yub me cul', buildYourOwn: 'Yub meri', calculateDates: 'Kwan nino me cul', locationArea: 'Kabedo ki alokaloka', nearbyEssentials: 'Jami ma tye cok', pricesFrom: 'Wel cake ki', shareProject: 'Nywak purujekti', toConfirm: 'Pud kimoko', previewDescription: 'Purujekti me townhouses i Entebbe ki otino nino 2, 3 ki 4. Kazi Honest omiyo cal, wel pa investor, kare me cul dwe 15 ki USD 1,500 me mako ot. Lagwedo, nino me tyeko, pin kikome, kit gedo ki odi ma tye pud kimoko.', fraudWarning: 'Tim bwola ki ngec goba pe kiye. makaug neno cwal acel acel dok purujekti bedo i review naka kimoko caden.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.ny, OFF_PLAN_DETAIL_I18N.en, { aboutDevelopment: 'Aha pulojekiti', projectContact: 'Omuntu wa pulojekiti', viewProfile: 'Reeba profile', chooseHome: 'Toorana eka', unitTypesPrices: 'Ebika by’amaka n’emihendo', projectProgress: 'Entunguuka ya pulojekiti', paymentPlan: 'Enteekateeka y’okusasula', buildYourOwn: 'Kora eyaawe', calculateDates: 'Bara ebiro by’okusasula', locationArea: 'Omwanya n’ekicweka', nearbyEssentials: 'Ebirikukyetengyesa haihi', pricesFrom: 'Emihendo etandikira', shareProject: 'Gabana pulojekiti', toConfirm: 'Nikihamibwa', previewDescription: 'Pulojekiti ya townhouses omuri Entebbe erimu amaka g’ebishenge 2, 3 na 4. Kazi Honest akahayo ebishushani, emihendo ya investor, emyezi 15 y’okusasula na USD 1,500 y’okukwata. Omwombeki, ebiro by’okuhendera, pin, okuzimba n’amaka agariho nibihamibwa.', fraudWarning: 'Oburyarya n’amakuru g’ebishuba tibyikirizibwa. makaug neeshwijuma buri kusaba kandi pulojekiti neeguma omu review okuhitsya obuhame bwaahamibwa.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.rn, OFF_PLAN_DETAIL_I18N.ny, { locationArea: 'Ekicweka n’omwanya', chooseHome: 'Toorana eka yawe' });
  Object.assign(OFF_PLAN_DETAIL_I18N.sm, OFF_PLAN_DETAIL_I18N.lg, { aboutDevelopment: 'Ebikwata ku pulojekiti', chooseHome: 'Londa ennyumba', previewDescription: 'Pulojekiti ya townhouses mu Entebbe erimu amaka ag’ebisenge 2, 3 ne 4. Kazi Honest yawa ebifaananyi, emiwendo gya investor, emyezi 15 egy’okusasula ne USD 1,500 ez’okukwata. Omuzimbi, olunaku, pin, okuzimba n’amaka agaliwo bikyakeberwa.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.am, OFF_PLAN_DETAIL_I18N.en, { verifiedProject: 'የተረጋገጠ ፕሮጀክት', sourceDetails: 'የምንጭ መረጃ ቀርቧል', toConfirm: 'በማረጋገጥ ላይ', aboutDevelopment: 'ስለ ፕሮጀክቱ', projectContact: 'የፕሮጀክት አድራሻ', viewProfile: 'መገለጫ ይመልከቱ', chooseHome: 'ቤት ይምረጡ', unitTypesPrices: 'የቤት ዓይነቶችና ዋጋዎች', projectProgress: 'የፕሮጀክት ሂደት', paymentPlan: 'የክፍያ ዕቅድ', buildYourOwn: 'የራስዎን ይስሩ', calculateDates: 'የክፍያ ቀናትን አስሉ', mortgageOptions: 'ከገጹ ሳይወጡ የብድር አማራጮች', locationArea: 'አካባቢ እና ካርታ', nearbyEssentials: 'በአቅራቢያ ያሉ አገልግሎቶች', pricesFrom: 'ዋጋ ከ', shareProject: 'ፕሮጀክቱን ያጋሩ', previewDescription: 'በኢንቴቤ ያለ 2፣ 3 እና 4 መኝታ ቤቶች ያሉት የታውንሃውስ ፕሮጀክት። Kazi Honest ምስሎችን፣ የባለሀብት ዋጋዎችን፣ የ15 ወር ክፍያ እና USD 1,500 የቦታ ማስያዣ አቀረበች። አልሚው፣ የመጨረሻ ቀን፣ ትክክለኛው ቦታ፣ ግንባታውና ተገኝነቱ ገና በማረጋገጥ ላይ ናቸው።', fraudWarning: 'ማጭበርበር እና ሐሰተኛ መረጃ አይፈቀድም። makaug ማስረጃው እስኪረጋገጥ ድረስ እያንዳንዱን ፕሮጀክት በሰራተኞች ግምገማ ውስጥ ያቆያል።' });
  Object.assign(OFF_PLAN_DETAIL_I18N.ar, OFF_PLAN_DETAIL_I18N.en, { verifiedProject: 'مشروع موثق', sourceDetails: 'تم توفير معلومات المصدر', delivery: 'موعد التسليم', toConfirm: 'قيد التأكيد', homes: 'المنازل', launchPrice: 'سعر الإطلاق', viewBroker: 'عرض الوسيط', projectTeam: 'فريق المشروع', projectImage: 'صورة المشروع', viewPhotos: 'عرض كل الصور ({count})', projectGallery: 'معرض المشروع', expectedCompletion: 'الاكتمال المتوقع', construction: 'البناء', homesSold: 'المنازل المباعة', homesRemaining: 'المنازل المتبقية', aboutDevelopment: 'نبذة عن المشروع', projectContact: 'جهة اتصال المشروع', linkedProfile: 'ملف وسيط makaug', viewProfile: 'عرض الملف', chooseHome: 'اختر منزلاً', unitTypesPrices: 'أنواع الوحدات والأسعار', homeType: 'نوع المنزل', size: 'المساحة', guidePrice: 'السعر الإرشادي', calculate: 'احسب', projectProgress: 'تقدم المشروع', constructionCompleted: 'البناء المكتمل', paymentPlan: 'خطة الدفع', step: 'الخطوة {count}', buildYourOwn: 'أنشئ خطتك', buildSchedule: 'أنشئ جدولك التوضيحي', homePrice: 'سعر المنزل', currency: 'العملة', upfrontDeposit: 'الدفعة الأولى %', reservationFee: 'رسوم الحجز', paymentMonths: 'أشهر الدفع', calculateDates: 'احسب مواعيد الدفع', mortgageOptions: 'قارن الرهون دون مغادرة الصفحة', showMortgage: 'عرض مزودي الرهن', hideMortgage: 'إخفاء مزودي الرهن', locationArea: 'الموقع والمنطقة', nearbyEssentials: 'الخدمات القريبة', projectVideo: 'فيديو المشروع', disclaimerTitle: 'قد تتغير معلومات البيع على المخطط.', disclaimerBody: 'لا يُقبل الاحتيال أو المستندات المزيفة أو المعلومات المضللة. تحقق من الموافقات والملكية وهوية المطور والعقد وجهة الدفع والمواصفات والتواريخ والتوفر، واستعن بمشورة قانونية ومالية مستقلة.', pricesFrom: 'الأسعار من', confirmPrice: 'أكد السعر والتوفر قبل الدفع.', enquireThis: 'استفسر من {name}', downloadBrochure: 'تنزيل الكتيب', shareProject: 'مشاركة المشروع', upfront: 'المقدم', monthlyFrom: 'شهرياً من', finalDate: 'تاريخ الدفعة الأخيرة', viewPayments: 'عرض كل مواعيد الدفع ({count})', calculating: 'جارٍ الحساب...', mapUnavailable: 'خرائط Google غير متاحة مؤقتاً.', openMaps: 'فتح في خرائط Google', previewDescription: 'مشروع منازل تاون هاوس في إنتيبي بوحدات من غرفتين وثلاث وأربع غرف. قدمت Kazi Honest صور المشروع وأسعار المستثمرين وخطة سداد لمدة 15 شهراً ورسم حجز قدره 1,500 دولار. وما زالت هوية المطور وموعد الإنجاز والموقع الدقيق وتقدم البناء والتوفر قيد التأكيد.', requiredInfoTitle: 'جهز معلومات المشروع هذه', requiredInfo: 'اسم المشروع|المطور أو المالك|الموقع الدقيق والدبوس|تاريخ الإنجاز|الكتيب والموافقات|صور المشروع والبناء|أنواع الوحدات والأسعار|خطة الدفع ورسوم الحجز|تقدم البناء|الوحدات المباعة والمتبقية', fraudWarning: 'لا يُقبل الاحتيال أو المعلومات الكاذبة. يتحقق makaug من كل طلب ويبقي المشروع قيد مراجعة الموظفين حتى فحص الأدلة.' });

  Object.assign(OFF_PLAN_DETAIL_I18N.ac, {
    verifiedProject: 'Purujekti ma kimoko', sourceDetails: 'Lok ma oa ki ka ocake omiyo', delivery: 'Tyeko', homes: 'Odi', launchPrice: 'Wel me acaki', viewBroker: 'Nen broker', projectTeam: 'Dul pa purujekti', projectImage: 'Cal pa purujekti', viewPhotos: 'Nen cal ducu {count}', projectGallery: 'Cal pa purujekti', expectedCompletion: 'Nino ma kigamo me tyeko', construction: 'Gedo', percentComplete: '{count}% otyeko', homesSold: 'Odi ma kicato', homesRemaining: 'Odi ma odong', linkedProfile: 'Profile pa broker i makaug', viewProfile: 'Nen profile', homeType: 'Kit ot', size: 'Dit pa ot', guidePrice: 'Wel me lakony', calculate: 'Kwan', unitVerifying: 'Tye ka moko lok pa ot.', constructionCompleted: 'Gedo ma otyeko', milestonesVerifying: 'Tye ka moko kit cul.', step: 'Yoo {count}', paymentMilestone: 'Kare me cul', monthlyInstalments: 'Cul me dwe {count}', termsVerify: 'Tye ka moko cik', buildSchedule: 'Yub kit cul meri me lapor', homePrice: 'Wel pa ot', currency: 'Kit cente', upfrontDeposit: 'Deposit me acaki %', reservationFee: 'Cente me mako ot', paymentMonths: 'Dwe me cul', mortgageOptions: 'Por mortgage mapwod itye i pot buk man', mortgageIntro: 'Por ngec ma lender omiyo bot lwak. Lender aye moko rate ki ye.', rate: 'Rate me lapor', quoteRequired: 'Peny wel me kombedi', minDeposit: 'Deposit matidi', term: 'Kare mamalo', years: 'Mwaka {count}', officialDetails: 'Lok ma oa ki ka ocake', widerArea: 'Map nyutu kabedo madit; pin kikome pud tye ka kimoko.', confirmTravel: 'Mok cawa me wot ki kabedo kikome mapwod pe imoko.', nearbyLive: 'Lok ma oa ki Google Maps cok ki kabedo. Mok bor inge pin kikome.', disclaimerTitle: 'Lok pa ot ma pud pe kigedo twero loke.', disclaimerBody: 'Tim bwola, waraga goba ki ngec ma rwako dano pe kiye. Mok licence, title, lagwedo, contract, ka me cul, kit ot, nino ki odi ma tye. Nong tam pa lawyer ki jami me cente.', confirmPrice: 'Mok wel ki odi ma tye mapwod pe iculo.', upfront: 'Me acaki', monthlyFrom: 'Dwe acel cake ki', finalDate: 'Nino me cul me agiki', viewPayments: 'Nen nino me cul ducu {count}', calcDisclaimer: 'Man obedo lapor keken. Mok yub me cul, fees, tax ki rate pa cente ki lagwedo.', calculating: 'Tye ka kwano...', mapUnavailable: 'Google Maps pe tye kombedi.', openMaps: 'Yab i Google Maps', areaOverviewFallback: 'Mok gang kwan, ot yat, yoo me wot ki cawa inge pin kikome kimoko.', requiredInfoTitle: 'Yub ngec man me purujekti', requiredInfo: 'Nying purujekti|Lagwedo onyo rwot pa purujekti|Kabedo kikome ki pin|Nino me tyeko|Brochure ki licence|Cal pa purujekti ki gedo|Kit odi ki wel|Yub me cul ki cente me mako|Kit gedo odonyo kwede|Odi ma kicato ki ma odong', projectDetails: 'Lok pa purujekti ma itye kwede (pe pire tek)', projectDetailsPlaceholder: 'Nying, lagwedo, kabedo, nino me tyeko, wel, yub me cul ki links me caden'
  });
  Object.assign(OFF_PLAN_DETAIL_I18N.ny, {
    verifiedProject: 'Pulojekiti ehamiibwe', sourceDetails: 'Amakuru g’enshuro gahaire', delivery: 'Okuhendera', homes: 'Amaka', launchPrice: 'Omuhendo gw’okutandika', viewBroker: 'Reeba broker', projectTeam: 'Tiimu ya pulojekiti', projectImage: 'Ekishushani kya pulojekiti', viewPhotos: 'Reeba ebishushani {count}', projectGallery: 'Ebishushani bya pulojekiti', expectedCompletion: 'Okuhendera okurikuteekateekwa', construction: 'Okuzimba', percentComplete: '{count}% kyahendera', homesSold: 'Amaka agatundwa', homesRemaining: 'Amaka agatsigaire', linkedProfile: 'Profile ya broker aha makaug', homeType: 'Ekika ky’eka', size: 'Obuhango', guidePrice: 'Omuhendo gw’okuhabura', calculate: 'Bara', unitVerifying: 'Amakuru g’eka nigahamibwa.', constructionCompleted: 'Okuzimba okuhendera', milestonesVerifying: 'Emitendera y’okusasura nehamibwa.', step: 'Omutendera {count}', paymentMilestone: 'Omutendera gw’okusasura', monthlyInstalments: 'Okusasura buri kwezi emirundi {count}', termsVerify: 'Ebiragiro nibihamibwa', buildSchedule: 'Kora enteekateeka yawe y’okugyerezaho', homePrice: 'Omuhendo gw’eka', currency: 'Efaranga', upfrontDeposit: 'Deposit y’okubanza %', reservationFee: 'Efaranga g’okukwata', paymentMonths: 'Amezi g’okusasura', mortgageOptions: 'Geragyeranisa mortgage otarugire aha rupapura', mortgageIntro: 'Geragyeranisa amakuru ga lender agari ahabona. Lender niwe ahamya rate n’okwikiriza.', rate: 'Rate y’okuhabura', quoteRequired: 'Shaba omuhendo gwa hati', minDeposit: 'Deposit nkye', term: 'Obwire oburikukirayo', years: 'Emyaka {count}', officialDetails: 'Amakuru agahamiibwe', widerArea: 'Maapu neeyoreka ekicweka kihango; pin ehikire nekyahamibwa.', confirmTravel: 'Hamya obwire bw’orugyendo n’omwanya gwonyini otakashaziremu.', nearbyLive: 'Ebiri haihi ebirikuruga omu Google Maps. Hamya embaju kuruga aha pin ehikire.', disclaimerTitle: 'Amakuru ga ebitakombekirwe nigaabaasa kuhinduka.', disclaimerBody: 'Obushuma, ebiwandiiko by’ebishuba n’amakuru agarikuhabisa tibyikirizibwa. Hamya approvals, title, omwombeki, contract, ahi orikusasura, ebiragiro, ebiro n’amaka agariho. Shaba obuhabuzi bw’amateeka n’ebyensimbi.', confirmPrice: 'Hamya omuhendo n’amaka agariho otakasasiire.', upfront: 'Okubanza', monthlyFrom: 'Buri kwezi kuruga', finalDate: 'Ekiro ky’okusasura aha muheru', viewPayments: 'Reeba ebiro byona {count}', calcDisclaimer: 'N’eky’okugyerezaho kyonka. Hamya payment plan, fees, taxes na exchange rate n’omwombeki.', calculating: 'Nikibarwa...', mapUnavailable: 'Google Maps terikubaho hati.', openMaps: 'Yiguraho omu Google Maps', areaOverviewFallback: 'Hamya amashomero, amarwariro, ebyentambura n’obwire bw’orugyendo pin ehikire yaaheza kuhamibwa.', requiredInfoTitle: 'Teekateeka amakuru ga pulojekiti aga', requiredInfo: 'Eiziina rya pulojekiti|Omwombeki nari nyinayo|Omwanya gwonyini na pin|Ekiro ky’okuhendera|Brochure na approvals|Ebishushani bya pulojekiti n’okuzimba|Ebika by’amaka n’emihendo|Payment plan n’efee y’okukwata|Okuhika kw’okuzimba|Amaka agatundwa n’agatsigaire', projectDetails: 'Amakuru ga pulojekiti agu oine (tikyetengyesa)', projectDetailsPlaceholder: 'Eiziina, omwombeki, omwanya, ebiro, emihendo, payment plan na links z’obuhame'
  });
  Object.assign(OFF_PLAN_DETAIL_I18N.rn, OFF_PLAN_DETAIL_I18N.ny, { locationArea: 'Ekicweka n’omwanya', chooseHome: 'Toorana eka yawe', projectSearch: 'Pulojekiti, ekicweka nari omwombeki' });
  Object.assign(OFF_PLAN_DETAIL_I18N.am, {
    delivery: 'ማስረከቢያ', homes: 'ቤቶች', launchPrice: 'የመነሻ ዋጋ', viewBroker: 'ደላላውን ይመልከቱ', projectTeam: 'የፕሮጀክት ቡድን', projectImage: 'የፕሮጀክት ምስል', viewPhotos: '{count} ምስሎችን ይመልከቱ', projectGallery: 'የፕሮጀክት ምስሎች', expectedCompletion: 'የሚጠበቀው ማጠናቀቂያ', construction: 'ግንባታ', percentComplete: '{count}% ተጠናቋል', homesSold: 'የተሸጡ ቤቶች', homesRemaining: 'የቀሩ ቤቶች', linkedProfile: 'የmakaug ደላላ መገለጫ', homeType: 'የቤት ዓይነት', size: 'መጠን', guidePrice: 'ግምታዊ ዋጋ', calculate: 'አስላ', unitVerifying: 'የቤቱ መረጃ በማረጋገጥ ላይ ነው።', constructionCompleted: 'የተጠናቀቀ ግንባታ', milestonesVerifying: 'የክፍያ ደረጃዎች በማረጋገጥ ላይ ናቸው።', step: 'ደረጃ {count}', paymentMilestone: 'የክፍያ ደረጃ', monthlyInstalments: '{count} ወርሃዊ ክፍያዎች', termsVerify: 'ውሎች በማረጋገጥ ላይ', buildSchedule: 'የራስዎን የምሳሌ መርሐግብር ይስሩ', homePrice: 'የቤት ዋጋ', currency: 'ምንዛሬ', upfrontDeposit: 'ቅድመ ክፍያ %', reservationFee: 'የቦታ ማስያዣ ክፍያ', paymentMonths: 'የክፍያ ወራት', mortgageIntro: 'የአበዳሪዎችን የወቅቱ የሕዝብ መረጃ ያወዳድሩ። ብቁነትና ፈቃድ የአበዳሪው ውሳኔ ነው።', rate: 'ግምታዊ ወለድ', quoteRequired: 'የወቅቱን ዋጋ ይጠይቁ', minDeposit: 'ዝቅተኛ ቅድመ ክፍያ', term: 'ከፍተኛ ጊዜ', years: '{count} ዓመታት', officialDetails: 'ይፋዊ መረጃ', widerArea: 'ካርታው ሰፊውን አካባቢ ያሳያል፤ ትክክለኛው ቦታ በማረጋገጥ ላይ ነው።', confirmTravel: 'ከመወሰንዎ በፊት የጉዞ ጊዜና ትክክለኛውን ቦታ ያረጋግጡ።', nearbyLive: 'በአካባቢው ያሉ ወቅታዊ የGoogle Maps ውጤቶች። ርቀትን ከትክክለኛው ቦታ ያረጋግጡ።', disclaimerTitle: 'የቅድመ-ግንባታ መረጃ ሊቀየር ይችላል።', disclaimerBody: 'ማጭበርበር፣ ሐሰተኛ ሰነዶችና አሳሳች መረጃ አይፈቀዱም። ፈቃድ፣ ይዞታ፣ አልሚ፣ ውል፣ የክፍያ መዳረሻ፣ መስፈርት፣ ቀንና ተገኝነትን ያረጋግጡ።', confirmPrice: 'ከመክፈልዎ በፊት ዋጋና ተገኝነትን ያረጋግጡ።', upfront: 'ቅድመ ክፍያ', monthlyFrom: 'ወርሃዊ ከ', finalDate: 'የመጨረሻ ክፍያ ቀን', viewPayments: '{count} የክፍያ ቀናትን ይመልከቱ', calcDisclaimer: 'ይህ ምሳሌ ብቻ ነው። የተፈረመውን እቅድ፣ ክፍያዎች፣ ግብሮችና ምንዛሬን ያረጋግጡ።', openMaps: 'በGoogle Maps ይክፈቱ', areaOverviewFallback: 'ትክክለኛው ቦታ ከተረጋገጠ በኋላ ትምህርት ቤቶችን፣ ጤና አገልግሎቶችንና ጉዞን ያረጋግጡ።', requiredInfoTitle: 'ይህን የፕሮጀክት መረጃ ያዘጋጁ', requiredInfo: 'የፕሮጀክት ስም|አልሚ ወይም ባለቤት|ትክክለኛ ቦታና ፒን|የማጠናቀቂያ ቀን|ብሮሹርና ፈቃዶች|የፕሮጀክትና የግንባታ ምስሎች|የቤት ዓይነቶችና ዋጋ|የክፍያ እቅድና የማስያዣ ክፍያ|የግንባታ ሂደት|የተሸጡና የቀሩ ቤቶች', projectDetails: 'ያለዎት የፕሮጀክት መረጃ (አማራጭ)', projectDetailsPlaceholder: 'ስም፣ አልሚ፣ ቦታ፣ ቀን፣ ዋጋ፣ የክፍያ እቅድና ማስረጃ ሊንኮች'
  });
  Object.assign(OFF_PLAN_DETAIL_I18N.ar, {
    guidePrices: 'دليل بالشلن · أسعار المصدر بالدولار', unitVerifying: 'يتم التحقق من تفاصيل الوحدات.', milestonesVerifying: 'يتم التحقق من مراحل الدفع.', paymentMilestone: 'مرحلة الدفع', monthlyInstalments: '{count} دفعات شهرية', termsVerify: 'الشروط قيد التحقق', mortgageIntro: 'قارن معلومات المقرضين العامة الحالية. تظل الأهلية والأسعار والموافقة من قرارات المقرض.', rate: 'السعر الإرشادي', quoteRequired: 'يلزم عرض سعر حالي', minDeposit: 'الحد الأدنى للمقدم', term: 'المدة القصوى', years: '{count} سنة', officialDetails: 'التفاصيل الرسمية', widerArea: 'توضح الخريطة المنطقة الأوسع، بينما يتم تأكيد الموقع الدقيق.', confirmTravel: 'أكد أوقات التنقل والموقع الدقيق قبل الالتزام.', nearbyLive: 'نتائج Google Maps الحالية حول نقطة المنطقة. أكد المسافات من الموقع الدقيق.', calcDisclaimer: 'للتوضيح فقط. أكد خطة الدفع الموقعة والرسوم والضرائب وآثار سعر الصرف مع المطور ومستشارك.', areaOverviewFallback: 'أكد المدارس والرعاية الصحية والمواصلات بعد التحقق من الموقع الدقيق.', projectDetails: 'تفاصيل المشروع المتوفرة لديك (اختياري)', projectDetailsPlaceholder: 'اسم المشروع والمطور والموقع وموعد الإنجاز والأسعار وخطة الدفع وروابط الأدلة'
  });

  Object.assign(OFF_PLAN_DETAIL_I18N.en, { sourceAgentBio: 'Kazi Honest helps buyers explore residential homes, smart-home options and off-plan opportunities around Kigo Road and the wider Kampala-Wakiso market. This profile was created from the agent\'s direct submission; identity verification and account claim are pending.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.lg, { sourceAgentBio: 'Kazi Honest ayamba abagula okunoonya amaka ag\'okubeeramu, enkola za amaka ag\'omulembe ne pulojekiti za ebitannaba kuzimbibwa okwetooloola Kigo Road n\'akatale ka Kampala-Wakiso. Profile eno yakolebwa okuva ku mawulire agent ge yaweereza; okukakasa obumuntu n\'okwezza account bikyagenda mu maaso.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.sw, { sourceAgentBio: 'Kazi Honest huwasaidia wanunuzi kuchunguza nyumba za makazi, chaguo za nyumba za kisasa na miradi ya kabla ya kukamilika karibu na Kigo Road na soko pana la Kampala-Wakiso. Wasifu huu umetokana na taarifa za moja kwa moja za wakala; uthibitishaji wa utambulisho na madai ya akaunti bado unaendelea.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.ac, { sourceAgentBio: 'Kazi Honest konyo jo ma mito wilo ot me bedo iye, yoo me ot me kare ni ki purujekti me ot ma pud pe kigedo cok ki Kigo Road ki Kampala-Wakiso. Profile man kiyubo ki ngec ma agent ocwalo; moko nga aye en ki kwanyo account pud tye ka time.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.ny, { sourceAgentBio: 'Kazi Honest naahwera abaguzi kureeba amaka g\'okutuura, enkora za amaka g\'omulembe na pulojekiti za ebitakombekirwe omuri Kigo Road n\'akatale ka Kampala-Wakiso. Profile egi ekoreirwe aha makuru agu agent yaahaire; okuhamya omuntu n\'okutunga account nibikirindirwa.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.rn, { sourceAgentBio: 'Kazi Honest naahwera abaguzi kushaka amaka g\'okutuura, enkora za amaka g\'omulembe na pulojekiti za ebitakombekirwe omuri Kigo Road n\'akatale ka Kampala-Wakiso. Profile egi ekoreirwe aha makuru agu agent yaahaire; okuhamya omuntu n\'okutunga account nibikirindirwa.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.sm, { sourceAgentBio: 'Kazi Honest ayamba abagula okulonda amaka ag\'okubeeramu, enkola dha amaka ag\'omulembe ne pulojekiti dha ebitannazimbibwa okwetooloola Kigo Road n\'akatale ka Kampala-Wakiso. Profile eno yakolebwa okuva ku mawulire agent ge yawa; okukakasa obuntu n\'okwezza account bikyagenda mu maiso.' });
  Object.assign(OFF_PLAN_DETAIL_I18N.am, { sourceAgentBio: 'Kazi Honest ገዢዎች በKigo Road እና በKampala-Wakiso አካባቢ የመኖሪያ ቤቶችን፣ ዘመናዊ የቤት አማራጮችንና የቅድመ-ግንባታ ፕሮጀክቶችን እንዲያዩ ትረዳለች። ይህ መገለጫ ከደላላዋ ቀጥተኛ መረጃ የተዘጋጀ ሲሆን የማንነትና የአካውንት ማረጋገጫ በሂደት ላይ ነው።' });
  Object.assign(OFF_PLAN_DETAIL_I18N.ar, { sourceAgentBio: 'تساعد Kazi Honest المشترين على استكشاف المنازل السكنية وخيارات المنازل الذكية ومشروعات البيع على المخطط حول Kigo Road وسوق Kampala-Wakiso الأوسع. أُنشئ هذا الملف من معلومات قدمتها الوكيلة مباشرة، وما زال التحقق من الهوية والمطالبة بالحساب قيد الإجراء.' });

  const OFF_PLAN_OVERSEAS_I18N = {
    en: { overseas: 'Overseas', title: 'Off-plan homes beyond Uganda', subtitle: 'Explore carefully presented projects by region and country, with MakaUG beside you from enquiry to handover.', africa: 'Africa', africaBody: 'Start with selected East African destinations.', rest: 'Rest of the world', restBody: 'More markets will appear only after their project information and buying process are ready for review.', kenya: 'Kenya', kenyaBody: 'Nairobi off-plan apartments with local-currency payment plans and MakaUG buyer support.', openKenya: 'Explore Kenya', coming: 'Coming soon', kenyaTitle: 'New off-plan projects in Kenya', kenyaSubtitle: 'Compare homes, model KES payments and ask MakaUG to coordinate the cross-border buying journey.', backOverseas: 'Back to overseas destinations', managedBy: 'Managed with MakaUG', conciergeTitle: 'Your overseas buying journey with MakaUG', conciergeBody: 'We coordinate the information flow between you, the developer, your bank and your independent Kenyan lawyer. You remain the decision-maker and sign directly with the relevant parties.', financeTitle: 'Finance for an overseas purchase', financeBody: 'This may not be a standard Ugandan residential mortgage. Ask your bank whether it can finance a Kenyan off-plan purchase, what security it needs and how it handles foreign-currency and construction-stage payments.', sourceNote: 'Source documents supplied by Karim. Public enquiries are handled by MakaUG.', indicativeFx: 'Indicative conversion only. Refresh the exchange rate before relying on it.', contactMakaug: 'Enquire with MakaUG', floorPlans: 'Floor plans', steps: ['Requirements call','Document review','Independent legal checks','Developer coordination','Bank and currency coordination','Milestone follow-up'] },
    lg: { overseas: 'Ebweru wa Uganda', title: 'Amaka ga ebitannaba kuzimbibwa ebweru wa Uganda', subtitle: 'Londa pulojekiti okusinziira ku kitundu n’eggwanga, nga MakaUG ekuyamba okuva ku kubuuza okutuuka ku kukwasa.', africa: 'Afrika', africaBody: 'Tandika n’amawanga ga East Africa agalondeddwa.', rest: 'Ensi endala', restBody: 'Amatale amalala gajja oluvannyuma lw’okukebera pulojekiti n’enkola y’okugula.', kenya: 'Kenya', kenyaBody: 'Apartimenti za ebitannaba kuzimbibwa mu Nairobi n’okusasula mu KES n’obuyambi bwa MakaUG.', openKenya: 'Kebera Kenya', coming: 'Kijja', kenyaTitle: 'Pulojekiti empya za ebitannaba kuzimbibwa mu Kenya', kenyaSubtitle: 'Gerageranya amaka, bala okusasula mu KES era saba MakaUG ekuyambe ku lugendo lw’okugula.', backOverseas: 'Ddayo ku mawanga ag’ebweru', managedBy: 'MakaUG y’ekukwasaganya', conciergeTitle: 'Olugendo lwo olw’okugula ebweru ne MakaUG', conciergeBody: 'Tukwasaganya amawulire wakati wo, omuzimbi, bbanka yo ne looya wo owetongodde mu Kenya. Ggwe osalawo era ossa omukono n’abantu abakwatibwako.', financeTitle: 'Okufuna ssente z’okugula ebweru', financeBody: 'Kino kiyinza obutaba mortgage ya bulijjo mu Uganda. Buuza bbanka oba esobola okusasulira ebitannaba kuzimbibwa mu Kenya, obukuumi bwe yeetaaga n’engeri gy’ekolamu foreign currency.', sourceNote: 'Ebiwandiiko byava eri Karim. MakaUG y’eddamu ababuuza.', indicativeFx: 'Exchange rate ya kulabirako yokka; gikakase nate.', contactMakaug: 'Buuza MakaUG', floorPlans: 'Pulaani z’amayumba', steps: ['Okunyumya ebyetaago','Okukebera ebiwandiiko','Okukebera amateeka','Okukwasaganya omuzimbi','Bbanka ne currency','Okugoberera emitendera'] },
    sw: { overseas: 'Nje ya Uganda', title: 'Nyumba za kabla ya kukamilika nje ya Uganda', subtitle: 'Chunguza miradi kwa eneo na nchi huku MakaUG ikikusaidia kutoka uliziaji hadi makabidhiano.', africa: 'Afrika', africaBody: 'Anza na masoko yaliyoteuliwa ya Afrika Mashariki.', rest: 'Dunia nzima', restBody: 'Masoko zaidi yataongezwa baada ya taarifa na mchakato wa ununuzi kukaguliwa.', kenya: 'Kenya', kenyaBody: 'Fleti za kabla ya kukamilika Nairobi, malipo ya KES na usaidizi wa mnunuzi wa MakaUG.', openKenya: 'Chunguza Kenya', coming: 'Inakuja', kenyaTitle: 'Miradi mipya ya kabla ya kukamilika nchini Kenya', kenyaSubtitle: 'Linganisha nyumba, panga malipo ya KES na uombe MakaUG kuratibu ununuzi wa kuvuka mpaka.', backOverseas: 'Rudi kwa maeneo ya nje', managedBy: 'Inaratibiwa na MakaUG', conciergeTitle: 'Safari yako ya ununuzi wa nje na MakaUG', conciergeBody: 'Tunaratibu mawasiliano kati yako, msanidi, benki yako na wakili huru wa Kenya. Wewe ndiye hufanya uamuzi na kusaini na wahusika husika.', financeTitle: 'Ufadhili wa ununuzi wa nje', financeBody: 'Huu unaweza usiwe mkopo wa kawaida wa nyumba wa Uganda. Uliza benki ikiwa inaweza kufadhili mradi wa Kenya, dhamana inayohitaji na jinsi inavyoshughulikia fedha za kigeni.', sourceNote: 'Nyaraka zilitolewa na Karim. Maswali ya umma yanashughulikiwa na MakaUG.', indicativeFx: 'Ubadilishaji wa mfano tu; thibitisha kiwango cha sasa.', contactMakaug: 'Uliza MakaUG', floorPlans: 'Ramani za nyumba', steps: ['Simu ya mahitaji','Ukaguzi wa nyaraka','Ukaguzi huru wa kisheria','Uratibu wa msanidi','Benki na sarafu','Ufuatiliaji wa hatua'] },
    ac: { overseas: 'Woko Uganda', title: 'Odi me ot ma pud pe kigedo woko Uganda', subtitle: 'Nen purujekti ki lobo kun MakaUG konyi nia i penyo naka miyo ot.', africa: 'Afrika', africaBody: 'Cak ki kabedo ma kiyero i East Africa.', rest: 'Lobo mukene', restBody: 'Kabedo mukene bino inge moko ngec ki yoo me wilo.', kenya: 'Kenya', kenyaBody: 'Apartment me Nairobi ki cul me KES ki kony pa MakaUG.', openKenya: 'Nen Kenya', coming: 'Pud bino', kenyaTitle: 'Purujekti manyen me ot ma pud pe kigedo i Kenya', kenyaSubtitle: 'Por odi, yub cul me KES ki kwa MakaUG oyub wilo woko Uganda.', backOverseas: 'Dok cen bot kabedo me woko', managedBy: 'MakaUG aye yubo', conciergeTitle: 'Yoo meri me wilo ki MakaUG', conciergeBody: 'Wayubo lok i kin in, lagwedo, bank ki lawyer me Kenya ma ni kene. In aye imoko lok ki keto cingi.', financeTitle: 'Cente me wilo woko', financeBody: 'Man romo pe bedo mortgage me Uganda. Peny bank ka twero culo pi ot ma pud pe kigedo i Kenya.', sourceNote: 'Karim omiyo dokumen; MakaUG aye gamo lapeny.', indicativeFx: 'Exchange rate me lapor keken.', contactMakaug: 'Peny MakaUG', floorPlans: 'Plan me ot', steps: ['Lok pi miti','Nen dokumen','Nen cik','Yub lagwedo','Bank ki currency','Lub yub me tic'] },
    ny: { overseas: 'Aheeru ya Uganda', title: 'Amaka ga ebitakombekirwe aheeru ya Uganda', subtitle: 'Reeba pulojekiti omu mahanga gatarikushushana, MakaUG ekukwasaganye okuhitsya aha kukwatsa.', africa: 'Africa', africaBody: 'Tandika n’amatare ga East Africa agatoorainwe.', rest: 'Ensi endiijo', restBody: 'Amatare agandi nigaija bwanyima y’okushwijuma amakuru n’enkora y’okugura.', kenya: 'Kenya', kenyaBody: 'Apartimenti za ebitakombekirwe omuri Nairobi n’okusasura omu KES n’obuhwezi bwa MakaUG.', openKenya: 'Reeba Kenya', coming: 'Nikiija', kenyaTitle: 'Pulojekiti ensya za ebitakombekirwe omuri Kenya', kenyaSubtitle: 'Geragyeranisa amaka, bara okusasura omu KES kandi oshabe MakaUG ekukwasaganye.', backOverseas: 'Garuka aha mahanga g’aheeru', managedBy: 'MakaUG neekukwasaganya', conciergeTitle: 'Orugyendo rwawe rw’okugura na MakaUG', conciergeBody: 'Nitukwasaganya amakuru ahagati yaawe, omwombeki, banka yaawe na looya wa Kenya oyetongoire. Iwe noohendera kandi osinya n’abakwatiibwaho.', financeTitle: 'Efaranga g’okugura aheeru', financeBody: 'Eki nikibaasa kutaba mortgage ya Uganda eya burijo. Buuza banka yaawe yaaba neebaasa kusasurira ebitakombekirwe omuri Kenya.', sourceNote: 'Ebiwandiiko bikaruga ahari Karim; MakaUG neyo egarukamu.', indicativeFx: 'Exchange rate y’okureeberaho yonka.', contactMakaug: 'Buuza MakaUG', floorPlans: 'Pulaani z’amaka', steps: ['Okugamba ebyetaago','Okushwijuma ebiwandiiko','Okushwijuma amateeka','Okukwasaganya omwombeki','Banka na currency','Okuronda emitendera'] },
    rn: {}, sm: {},
    am: { overseas: 'ከኡጋንዳ ውጭ', title: 'ከኡጋንዳ ውጭ ያሉ የቅድመ-ግንባታ ቤቶች', subtitle: 'በአገርና በክልል ፕሮጀክቶችን ይመልከቱ፤ MakaUG ከጥያቄ እስከ ርክክብ ያግዝዎታል።', africa: 'አፍሪካ', africaBody: 'በተመረጡ የምሥራቅ አፍሪካ ገበያዎች ይጀምሩ።', rest: 'የተቀረው ዓለም', restBody: 'ተጨማሪ ገበያዎች ከግምገማ በኋላ ይጨመራሉ።', kenya: 'ኬንያ', kenyaBody: 'በናይሮቢ የቅድመ-ግንባታ አፓርታማዎች፣ የKES ክፍያ እና የMakaUG ድጋፍ።', openKenya: 'ኬንያን ይመልከቱ', coming: 'በቅርብ ቀን', kenyaTitle: 'በኬንያ አዳዲስ የቅድመ-ግንባታ ፕሮጀክቶች', kenyaSubtitle: 'ቤቶችን ያወዳድሩ፣ የKES ክፍያ ያቅዱ እና MakaUG ግዢውን እንዲያስተባብር ይጠይቁ።', backOverseas: 'ወደ ውጭ አገር መዳረሻዎች ተመለስ', managedBy: 'በMakaUG የሚተባበር', conciergeTitle: 'ከMakaUG ጋር የውጭ ግዢ ጉዞ', conciergeBody: 'በእርስዎ፣ በአልሚው፣ በባንክዎ እና በገለልተኛ የኬንያ ጠበቃዎ መካከል መረጃን እናስተባብራለን።', financeTitle: 'የውጭ ግዢ ፋይናንስ', financeBody: 'ይህ መደበኛ የኡጋንዳ የቤት ብድር ላይሆን ይችላል። ባንክዎን ያረጋግጡ።', sourceNote: 'ሰነዶቹን Karim አቅርቧል፤ ጥያቄዎችን MakaUG ይቀበላል።', indicativeFx: 'ምሳሌያዊ ምንዛሬ ብቻ።', contactMakaug: 'MakaUGን ይጠይቁ', floorPlans: 'የቤት ፕላኖች', steps: ['የፍላጎት ጥሪ','የሰነድ ግምገማ','ገለልተኛ ሕጋዊ ምርመራ','የአልሚ ቅንጅት','ባንክና ምንዛሬ','የደረጃ ክትትል'] },
    ar: { overseas: 'خارج أوغندا', title: 'منازل على المخطط خارج أوغندا', subtitle: 'استكشف المشروعات حسب المنطقة والدولة، مع دعم MakaUG من الاستفسار حتى التسليم.', africa: 'أفريقيا', africaBody: 'ابدأ بأسواق مختارة في شرق أفريقيا.', rest: 'بقية العالم', restBody: 'ستضاف أسواق أخرى بعد مراجعة بيانات المشروعات ومسار الشراء.', kenya: 'كينيا', kenyaBody: 'شقق على المخطط في نيروبي بخطط دفع بالشلن الكيني ودعم MakaUG.', openKenya: 'استكشف كينيا', coming: 'قريباً', kenyaTitle: 'مشروعات جديدة على المخطط في كينيا', kenyaSubtitle: 'قارن المنازل وخطط دفعات KES واطلب من MakaUG تنسيق رحلة الشراء عبر الحدود.', backOverseas: 'العودة إلى الوجهات الخارجية', managedBy: 'بإدارة MakaUG', conciergeTitle: 'رحلة شرائك الخارجية مع MakaUG', conciergeBody: 'ننسق المعلومات بينك وبين المطور وبنكك ومحاميك الكيني المستقل. أنت صاحب القرار وتوقع مباشرة مع الأطراف المعنية.', financeTitle: 'تمويل شراء خارجي', financeBody: 'قد لا يكون هذا رهناً عقارياً أوغندياً عادياً. اسأل بنكك إن كان سيمول شراء عقار كيني على المخطط ومتطلبات الضمان والعملات الأجنبية.', sourceNote: 'قدم Karim مستندات المصدر؛ وتتولى MakaUG الاستفسارات العامة.', indicativeFx: 'تحويل إرشادي فقط؛ أكد سعر الصرف الحالي.', contactMakaug: 'استفسر من MakaUG', floorPlans: 'مخططات الطوابق', steps: ['مكالمة المتطلبات','مراجعة المستندات','فحوص قانونية مستقلة','التنسيق مع المطور','البنك والعملات','متابعة المراحل'] }
  };
  OFF_PLAN_OVERSEAS_I18N.rn = { ...OFF_PLAN_OVERSEAS_I18N.ny };
  OFF_PLAN_OVERSEAS_I18N.sm = { ...OFF_PLAN_OVERSEAS_I18N.lg };
  const OFF_PLAN_OVERSEAS_DETAIL_I18N = {
    en: { highlights: 'Project highlights', highlightsBody: 'Amenities shown in the supplied project materials. Confirm the final specification in the signed sale agreement.', roi: 'Source-projected returns', furnished: 'Furnished', unfurnished: 'Unfurnished', roiBody: 'Brochure projections only—not guaranteed returns. Independently verify rent, occupancy, running costs, tax and exchange-rate assumptions.', buyerChecks: 'Official Kenya buying checks', buyerChecksBody: 'Use an independent Kenyan lawyer and the official land-registry process before signing or transferring funds.', openOfficial: 'Open official guidance' },
    lg: { highlights: 'Ebikulu ebiri mu pulojekiti', highlightsBody: 'Ebikozesebwa bino biri mu biwandiiko bya pulojekiti ebiweereddwa. Kakasa ebisembayo mu ndagaano y’okutunda.', roi: 'Ensimbi ezisuubirwa mu biwandiiko', furnished: 'Erimu ebintu', unfurnished: 'Terimu bintu', roiBody: 'Bino byakulabirako okuva mu brochure, si magoba agasuubiziddwa. Kebera obupangisa, ebbanga ly’okubeeramu, ensaasaanya, omusolo n’ensimbi.', buyerChecks: 'Okukebera okugula mu Kenya okw’official', buyerChecksBody: 'Kozesa looya wa Kenya eyeetongodde n’enkola ya land registry nga tonnassa mukono oba okusasula.', openOfficial: 'Ggulawo obulagirizi bw’official' },
    sw: { highlights: 'Vivutio vya mradi', highlightsBody: 'Vistawishi hivi vimetajwa katika nyaraka za mradi zilizotolewa. Thibitisha vipengele vya mwisho katika mkataba wa mauzo.', roi: 'Mapato yaliyokadiriwa na chanzo', furnished: 'Iliyowekewa samani', unfurnished: 'Bila samani', roiBody: 'Makadirio ya brosha pekee—si mapato yaliyohakikishwa. Thibitisha kodi, ukaaji, gharama, kodi ya serikali na sarafu kwa uhuru.', buyerChecks: 'Ukaguzi rasmi wa ununuzi Kenya', buyerChecksBody: 'Tumia wakili huru wa Kenya na mchakato rasmi wa usajili wa ardhi kabla ya kusaini au kutuma fedha.', openOfficial: 'Fungua mwongozo rasmi' },
    ac: { highlights: 'Jami mabeco i purujekti', highlightsBody: 'Jami magi tye i coc me purujekti ma kimiyo. Mok gin ma bibedo i contract me cato.', roi: 'Magoba ma ka lok ocake iye okwano', furnished: 'Ki jami i iye', unfurnished: 'Jami pe i iye', roiBody: 'Man obedo kwan me brochure keken, pe magoba ma kicike pire. Nen rent, bedo i ot, cost, tax ki currency ki keni.', buyerChecks: 'Yoo me Kenya me moko wil', buyerChecksBody: 'Tii ki lawyer me Kenya ma pe cuu ki yoo pa land registry mapwod pe iketo cingi onyo icwalo cente.', openOfficial: 'Yab cik ma oa ki ka ocake iye' },
    ny: { highlights: 'Ebikuru bya pulojekiti', highlightsBody: 'Ebi nibyo ebiri omu bihandiiko bya pulojekiti ebiheirwe. Hamya ebirikwija kuba omu ndagaano y’okutunda.', roi: 'Amagoba agu enshuro eteebereza', furnished: 'Erimu ebintu', unfurnished: 'Etarimu bintu', roiBody: 'N’okuteebereza kwa brochure kwonka, ti magoba agarahamiibwe. Shwijuma rent, occupancy, costs, tax na exchange rate.', buyerChecks: 'Okushwijuma okugura omuri Kenya', buyerChecksBody: 'Koresa lawyer wa Kenya oyeetongwire n’enkora ya land registry otakasinyire nari kusasura.', openOfficial: 'Yiguraho obuhabuzi bw’official' },
    rn: {},
    sm: {},
    am: { highlights: 'የፕሮጀክቱ ዋና ገጽታዎች', highlightsBody: 'እነዚህ መገልገያዎች በቀረቡት የፕሮጀክት ሰነዶች ውስጥ ተጠቅሰዋል። የመጨረሻውን ዝርዝር በሽያጭ ውሉ ያረጋግጡ።', roi: 'በምንጩ የተገመተ ተመላሽ', furnished: 'የቤት ዕቃ ያለው', unfurnished: 'የቤት ዕቃ የሌለው', roiBody: 'የብሮሹር ግምቶች ብቻ ናቸው፤ ዋስትና የላቸውም። ኪራይ፣ ነዋሪነት፣ ወጪ፣ ግብርና ምንዛሬን ለብቻዎ ያረጋግጡ።', buyerChecks: 'ይፋዊ የኬንያ ግዢ ምርመራ', buyerChecksBody: 'ከመፈረምዎ ወይም ገንዘብ ከማስተላለፍዎ በፊት ገለልተኛ የኬንያ ጠበቃና ይፋዊ የመሬት መዝገብ ሂደት ይጠቀሙ።', openOfficial: 'ይፋዊ መመሪያውን ይክፈቱ' },
    ar: { highlights: 'أبرز مزايا المشروع', highlightsBody: 'هذه المرافق مذكورة في مواد المشروع المقدمة. أكد المواصفات النهائية في عقد البيع الموقع.', roi: 'العوائد المتوقعة حسب المصدر', furnished: 'مفروش', unfurnished: 'غير مفروش', roiBody: 'توقعات واردة في الكتيب فقط وليست عوائد مضمونة. تحقق مستقلاً من الإيجار والإشغال والتكاليف والضرائب والعملات.', buyerChecks: 'الفحوص الرسمية للشراء في كينيا', buyerChecksBody: 'استعن بمحام كيني مستقل وبإجراءات السجل العقاري الرسمية قبل التوقيع أو تحويل الأموال.', openOfficial: 'فتح الإرشادات الرسمية' }
  };
  OFF_PLAN_OVERSEAS_DETAIL_I18N.rn = { ...OFF_PLAN_OVERSEAS_DETAIL_I18N.ny };
  OFF_PLAN_OVERSEAS_DETAIL_I18N.sm = { ...OFF_PLAN_OVERSEAS_DETAIL_I18N.lg };
  const OFF_PLAN_AMENITY_I18N = {
    lg: ['Emiryango egy’obwannannyini','Ennimiro ey’oku kasolya','Ekifo abaana we bazannyira','Business centre','Yoga studio','Paakingi y’emmotoka','Eddiiro','Spa ne sauna','Ekifo eky’okukola dduyiro','Ekidiba eky’okuwuga ekya infinity','Obuweereza bwa concierge','Sinema'],
    sw: ['Matuta binafsi','Bustani ya angani','Eneo la kucheza watoto','Kituo cha biashara','Studio ya yoga','Maegesho ya magari','Mkahawa','Spa na sauna','Kituo cha mazoezi','Bwawa la infinity','Huduma ya concierge','Sinema'],
    ac: ['Kabedo me woko pa ngat acel','Poto i wi ot','Kabedo pa lutino me tuku','Kabedo me biashara','Kabedo me yoga','Kabedo pa motoka','Ka cam','Spa ki sauna','Kabedo me exercise','Swimming pool me infinity','Kony pa concierge','Cinema'],
    ny: ['Veranda z’obwananyini','Ebyatsi aha kasolya','Ahi abaana barikuzanira','Business centre','Yoga studio','Parking y’emotoka','Eriiro','Spa na sauna','Gym','Infinity pool','Obuheereza bwa concierge','Cinema'],
    am: ['የግል ሰገነቶች','የሰማይ አትክልት','የልጆች መጫወቻ','የንግድ ማዕከል','የዮጋ ስቱዲዮ','የመኪና ማቆሚያ','ምግብ ቤት','ስፓና ሳውና','የአካል ብቃት ማዕከል','ኢንፊኒቲ ገንዳ','የኮንሲየርጅ አገልግሎት','ሲኒማ'],
    ar: ['شرفات خاصة','حديقة علوية','منطقة لعب للأطفال','مركز أعمال','استوديو يوغا','مواقف سيارات','مطعم','سبا وساونا','مركز لياقة','مسبح لا متناهٍ','خدمة كونسيرج','سينما']
  };
  OFF_PLAN_AMENITY_I18N.rn = OFF_PLAN_AMENITY_I18N.ny;
  OFF_PLAN_AMENITY_I18N.sm = OFF_PLAN_AMENITY_I18N.lg;
  const OFF_PLAN_NAV_I18N = {
    en: { uganda: 'Uganda', ugandaNote: 'Local developments', overseas: 'Overseas', overseasNote: 'Africa and the world' },
    lg: { uganda: 'Uganda', ugandaNote: 'Pulojekiti ez’omu ggwanga', overseas: 'Ebweru wa Uganda', overseasNote: 'Afrika n’ensi endala' },
    sw: { uganda: 'Uganda', ugandaNote: 'Miradi ya ndani', overseas: 'Nje ya Uganda', overseasNote: 'Afrika na dunia nzima' },
    ac: { uganda: 'Uganda', ugandaNote: 'Purujekti me lobo', overseas: 'Woko Uganda', overseasNote: 'Afrika ki lobo mukene' },
    ny: { uganda: 'Uganda', ugandaNote: 'Pulojekiti z’omunda', overseas: 'Aheeru ya Uganda', overseasNote: 'Africa n’ensi endiijo' },
    rn: { uganda: 'Uganda', ugandaNote: 'Pulojekiti z’omunda', overseas: 'Aheeru ya Uganda', overseasNote: 'Africa n’ensi endiijo' },
    sm: { uganda: 'Uganda', ugandaNote: 'Pulojekiti edh’omu ggwanga', overseas: 'Ebweru wa Uganda', overseasNote: 'Afrika n’ensi endala' },
    am: { uganda: 'ኡጋንዳ', ugandaNote: 'የአገር ውስጥ ፕሮጀክቶች', overseas: 'ከኡጋንዳ ውጭ', overseasNote: 'አፍሪካና የተቀረው ዓለም' },
    ar: { uganda: 'أوغندا', ugandaNote: 'مشروعات محلية', overseas: 'خارج أوغندا', overseasNote: 'أفريقيا وبقية العالم' }
  };

  // The brochure is written in these; every other language downloads the
  // English one, so the button says so (30 Dec 2026: an agent was told his
  // brochure came in nine languages, and six of them were English inside).
  const OFF_PLAN_BROCHURE_LANGUAGES = ['en', 'lg', 'sw'];
  function offPlanBrochureLabel() {
    const label = offPlanText('downloadBrochure');
    return OFF_PLAN_BROCHURE_LANGUAGES.includes(offPlanLanguage()) ? label : `${label} (English)`;
  }

  function offPlanLanguage() {
    const code = clean(document.documentElement.lang || 'en').toLowerCase().split('-')[0];
    return OFF_PLAN_I18N[code] ? code : 'en';
  }

  function offPlanText(key, replacements = {}) {
    const language = offPlanLanguage();
    const pack = OFF_PLAN_I18N[language] || OFF_PLAN_I18N.en;
    const compactPack = OFF_PLAN_COMPACT_I18N[language] || OFF_PLAN_COMPACT_I18N.en;
    const detailPack = OFF_PLAN_DETAIL_I18N[language] || OFF_PLAN_DETAIL_I18N.en;
    let value = detailPack[key] || compactPack[key] || pack[key] || OFF_PLAN_DETAIL_I18N.en[key] || OFF_PLAN_COMPACT_I18N.en[key] || OFF_PLAN_I18N.en[key] || key;
    Object.entries(replacements).forEach(([name, replacement]) => { value = value.replaceAll(`{${name}}`, String(replacement)); });
    return value;
  }

  function overseasDetailText(key) {
    const language = offPlanLanguage();
    return OFF_PLAN_OVERSEAS_DETAIL_I18N[language]?.[key] || OFF_PLAN_OVERSEAS_DETAIL_I18N.en[key] || key;
  }

  function localizedAmenity(value, index) {
    const translations = OFF_PLAN_AMENITY_I18N[offPlanLanguage()];
    const label = value && typeof value === 'object' ? (value.name || value.label || value.title || '') : value;
    return translations?.[index] || clean(label);
  }

  const OFF_PLAN_DYNAMIC_I18N = {
    en: { townhouse: 'Townhouse', apartment: 'Apartment', house: 'House', mixed: 'Mixed use', upToMonths: 'Up to {count} months', reserveUnit: 'Reserve a unit', offerBalance: 'Offer price balance', share: 'Share', areaOverview: "Entebbe sits on a Lake Victoria peninsula and is Uganda's international aviation gateway. Exact travel times and nearby schools must be confirmed after the exact site pin is verified." },
    lg: { townhouse: 'Ennyumba ezikwatagana', apartment: 'Apartimenti', house: 'Ennyumba', mixed: 'Enkozesa ez’enjawulo', upToMonths: 'Okutuuka ku myezi {count}', reserveUnit: 'Kwata ennyumba', offerBalance: 'Balansi y’omuwendo', share: 'Gabana', areaOverview: 'Entebbe kiri ku kizinga kya Lake Victoria era kye mulyango gw’ennyonyi ogw’ensi yonna. Kakasa obudde bw’olugendo n’amasomero agali okumpi oluvannyuma lwa pin entuufu okukakasibwa.' },
    sw: { townhouse: 'Nyumba ya mjini', apartment: 'Fleti', house: 'Nyumba', mixed: 'Matumizi mchanganyiko', upToMonths: 'Hadi miezi {count}', reserveUnit: 'Hifadhi nyumba', offerBalance: 'Salio la bei ya ofa', share: 'Shiriki', areaOverview: 'Entebbe iko kwenye rasi ya Ziwa Victoria na ni lango la kimataifa la anga la Uganda. Thibitisha muda wa safari na shule za karibu baada ya pini halisi ya mradi kuthibitishwa.' },
    ac: { townhouse: 'Ot ma ori i dul', apartment: 'Apartment', house: 'Ot', mixed: 'Tic mapol', upToMonths: 'Naka dwe {count}', reserveUnit: 'Mok ot', offerBalance: 'Cente ma odong me wel', share: 'Nywak', areaOverview: 'Entebbe tye i dog nam Victoria dok en aye dog yo me ndege me Uganda. Mok cawa me wot ki gang kwan ma tye cok inge pin kikome kimoko.' },
    ny: { townhouse: 'Amaka agarikwatana', apartment: 'Apartimenti', house: 'Eka', mixed: 'Enkozesa ezitarikushushana', upToMonths: 'Okuhitsya amezi {count}', reserveUnit: 'Kwata eka', offerBalance: 'Ebirikusigara aha muhendo', share: 'Gabana', areaOverview: 'Entebbe eri aha mwanya gwa Lake Victoria kandi niyo muryango gw’enyonyi gw’ensi yoona. Hamya obwire bw’orugyendo n’amashomero agari haihi pin ehikire yaaheza kuhamibwa.' },
    rn: { townhouse: 'Amaka agarikwatana', apartment: 'Apartimenti', house: 'Eka', mixed: 'Enkozesa ezitarikushushana', upToMonths: 'Okuhitsya amezi {count}', reserveUnit: 'Kwata eka', offerBalance: 'Ebirikusigara aha muhendo', share: 'Gabana', areaOverview: 'Entebbe eri aha mwanya gwa Lake Victoria kandi niyo muryango gw’enyonyi gw’ensi yoona. Hamya obwire bw’orugyendo n’amashomero agari haihi pin ehikire yaaheza kuhamibwa.' },
    sm: { townhouse: 'Ennyumba edhikwatagana', apartment: 'Apartimenti', house: 'Ennyumba', mixed: 'Enkozesa edh’enjawulo', upToMonths: 'Okutuuka ku myezi {count}', reserveUnit: 'Kwata eka', offerBalance: 'Balansi y’omuwendo', share: 'Gabana', areaOverview: 'Entebbe kiri ku kizinga kya Lake Victoria era ni mulyango gwa Uganda ogw’ennyonyi edh’ensi yonna. Kakasa obwire bw’olugendo n’amasomero agali okumpi oluvainhuma lwa pin entuufu okukakasibwa.' },
    am: { townhouse: 'ታውንሃውስ', apartment: 'አፓርታማ', house: 'ቤት', mixed: 'የተቀላቀለ አጠቃቀም', upToMonths: 'እስከ {count} ወራት', reserveUnit: 'ቤት ያስይዙ', offerBalance: 'የቀረው የዋጋ ሂሳብ', share: 'አጋራ', areaOverview: 'ኢንቴቤ በቪክቶሪያ ሐይቅ ዳርቻ የሚገኝ ሲሆን የኡጋንዳ ዓለም አቀፍ የአየር በር ነው። ትክክለኛው ቦታ ከተረጋገጠ በኋላ የጉዞ ጊዜና በአቅራቢያ ያሉ ትምህርት ቤቶችን ያረጋግጡ።' },
    ar: { townhouse: 'تاون هاوس', apartment: 'شقة', house: 'منزل', mixed: 'متعدد الاستخدامات', upToMonths: 'حتى {count} شهراً', reserveUnit: 'احجز وحدة', offerBalance: 'رصيد سعر العرض', share: 'مشاركة', areaOverview: 'تقع إنتيبي على شبه جزيرة في بحيرة فيكتوريا وهي البوابة الجوية الدولية لأوغندا. أكد أوقات التنقل والمدارس القريبة بعد التحقق من الموقع الدقيق للمشروع.' }
  };

  function offPlanDynamicText(key, replacements = {}) {
    const pack = OFF_PLAN_DYNAMIC_I18N[offPlanLanguage()] || OFF_PLAN_DYNAMIC_I18N.en;
    let value = pack[key] || OFF_PLAN_DYNAMIC_I18N.en[key] || key;
    Object.entries(replacements).forEach(([name, replacement]) => { value = value.replaceAll(`{${name}}`, String(replacement)); });
    return value;
  }

  const OFF_PLAN_EXPERIENCE_I18N = {
    en: { schools: 'Schools and childcare', healthcare: 'Healthcare', universities: 'Universities', shopping: 'Markets and shopping', recreation: 'Parks and family activities', transport: 'Transport', mortgageTitle: 'Mortgage options', mortgagePolicy: 'Off-plan finance is lender-specific. A published residential rate does not mean the lender will fund a home before completion. Confirm construction-stage eligibility, valuation timing, title requirements, drawdowns, insurance, fees and the required deposit directly with the lender.', chooseUnit: 'Home type', customPayment: 'Choose a home, deposit and payment period, then calculate every illustrative payment date.', phoneLabel: 'Phone / WhatsApp', familyServices: 'Family life and local services', areaServices: 'Explore live schools and childcare, healthcare, universities, markets and shopping, transport, parks and family activities below. The exact project pin and travel times still need confirmation.' },
    lg: { schools: 'Amasomero n’okulabirira abaana', healthcare: 'Ebyobulamu', universities: 'Amatendekero aga waggulu', shopping: 'Obutale n’amaduuka', recreation: 'Ppaaka n’eby’amasanyu g’amaka', transport: 'Entambula', mortgageTitle: 'Enkola za mortgage', mortgagePolicy: 'Okufuna ssente za ebitannaba kuzimbibwa kusalibwawo buli lender. Rate y’amaka teraga nti lender ajja kusasulira ennyumba nga tennaggwa. Kakasa ebisanyizo, valuation, title, insurance, fees ne deposit eri lender.', chooseUnit: 'Ekika ky’amaka', customPayment: 'Londa amaka, deposit n’emyezi gy’okusasula, oluvannyuma obale ennaku zonna.', phoneLabel: 'Essimu / WhatsApp', familyServices: 'Obulamu bw’amaka n’obuweereza bw’ekitundu', areaServices: 'Laba amasomero, ebyobulamu, amatendekero, obutale, entambula, ppaaka n’eby’amasanyu ebiri okumpi. Pin entuufu n’obudde bw’olugendo bikyetaaga okukakasibwa.' },
    sw: { schools: 'Shule na malezi ya watoto', healthcare: 'Huduma za afya', universities: 'Vyuo vikuu', shopping: 'Masoko na ununuzi', recreation: 'Bustani na burudani ya familia', transport: 'Usafiri', mortgageTitle: 'Chaguo za mikopo', mortgagePolicy: 'Ufadhili wa kabla ya kukamilika hutegemea mkopeshaji. Riba ya nyumba iliyochapishwa haimaanishi kuwa mradi kabla ya kukamilika utafadhiliwa. Thibitisha ustahiki, tathmini, hati, malipo ya hatua, bima, ada na amana na mkopeshaji.', chooseUnit: 'Aina ya nyumba', customPayment: 'Chagua nyumba, amana na muda wa malipo, kisha kokotoa tarehe zote za mfano.', phoneLabel: 'Simu / WhatsApp', familyServices: 'Maisha ya familia na huduma za eneo', areaServices: 'Tazama shule, afya, vyuo vikuu, masoko, usafiri, bustani na burudani za familia zilizo karibu. Pini halisi na muda wa safari bado lazima uthibitishwe.' },
    ac: { schools: 'Gang kwan ki gwoko lutino', healthcare: 'Ot yat', universities: 'Jami kwan mamalo', shopping: 'Cuk ki wil', recreation: 'Kabedo me yomcwiny pa jo gang', transport: 'Wot ki bino', mortgageTitle: 'Yoo me mortgage', mortgagePolicy: 'Lender acel acel aye moko ka twero culo pi ot ma pud pe kigedo mapwod pe otyeko. Peny lender pi cik, valuation, title, insurance, fees ki deposit.', chooseUnit: 'Kit ot', customPayment: 'Yer ot, deposit ki dwe me cul, ka ikwan nino me cul ducu.', phoneLabel: 'Cim / WhatsApp', familyServices: 'Kwo pa jo gang ki tic ma tye cok', areaServices: 'Nen gang kwan, ot yat, jami kwan mamalo, cuk, yo ki kabedo me yomcwiny ma tye cok. Pin kikome ki cawa me wot pud myero kimok.' },
    ny: { schools: 'Amashomero n’okureeberera abaana', healthcare: 'Eby’obujanjabi', universities: 'Amatendekyero', shopping: 'Obutare n’amaduuka', recreation: 'Ppaaka n’eby’okweshemeza amaka', transport: 'Ebyentambura', mortgageTitle: 'Enkora za mortgage', mortgagePolicy: 'Okutunga mortgage ya ebitakombekirwe nikuruga aha lender. Rate y’amaka terikumanyisa ngu lender naija kusasurira eka etakahendere. Hamya valuation, title, insurance, fees na deposit n’omuhwezi.', chooseUnit: 'Ekika ky’eka', customPayment: 'Toorana eka, deposit n’amezi g’okusasura, reero obare ebiro byona.', phoneLabel: 'Esimu / WhatsApp', familyServices: 'Amagara g’amaka n’obuheereza bw’ekicweka', areaServices: 'Reeba amashomero, eby’obujanjabi, amatendekyero, obutare, ebyentambura, ppaaka n’eby’okweshemeza amaka. Pin ehikire n’obwire bw’orugyendo nibyetenga kuhamibwa.' },
    rn: { schools: 'Amashomero n’okureeberera abaana', healthcare: 'Eby’obujanjabi', universities: 'Amatendekyero', shopping: 'Obutare n’amaduuka', recreation: 'Ppaaka n’eby’okweshemeza amaka', transport: 'Ebyentambura', mortgageTitle: 'Enkora za mortgage', mortgagePolicy: 'Okutunga mortgage ya ebitakombekirwe nikuruga aha lender. Hamya valuation, title, insurance, fees na deposit n’omuhwezi.', chooseUnit: 'Ekika ky’eka', customPayment: 'Toorana eka, deposit n’amezi g’okusasura, reero obare ebiro byona.', phoneLabel: 'Esimu / WhatsApp', familyServices: 'Amagara g’amaka n’obuheereza bw’ekicweka', areaServices: 'Reeba amashomero, eby’obujanjabi, amatendekyero, obutare, ebyentambura, ppaaka n’eby’okweshemeza amaka. Pin ehikire n’obwire bw’orugyendo nibyetenga kuhamibwa.' },
    sm: { schools: 'Amasomero n’okulabirira abaana', healthcare: 'Ebyobulamu', universities: 'Amatendekero', shopping: 'Obutale n’amaduuka', recreation: 'Ppaaka n’eby’amasanyu g’amaka', transport: 'Entambula', mortgageTitle: 'Enkola dha mortgage', mortgagePolicy: 'Okufuna mortgage ya ebitannazimbibwa kusalibwawo lender. Kakasa valuation, title, insurance, fees ne deposit eri lender.', chooseUnit: 'Ekika ky’amaka', customPayment: 'Londa amaka, deposit n’emyezi gy’okusasula, oluvainhuma obale ennaku dhona.', phoneLabel: 'Esimu / WhatsApp', familyServices: 'Obulamu bw’amaka n’obuweereza bw’ekitundu', areaServices: 'Laba amasomero, ebyobulamu, amatendekero, obutale, entambula, ppaaka n’eby’amasanyu. Pin entuufu n’obwire bw’olugendo bikyetaaga okukakasibwa.' },
    am: { schools: 'ትምህርት ቤቶችና ህፃናት እንክብካቤ', healthcare: 'ጤና አገልግሎት', universities: 'ዩኒቨርሲቲዎች', shopping: 'ገበያና ግብይት', recreation: 'ፓርኮችና የቤተሰብ መዝናኛ', transport: 'ትራንስፖርት', mortgageTitle: 'የቤት ብድር አማራጮች', mortgagePolicy: 'የቅድመ-ግንባታ ፋይናንስ በአበዳሪው ይወሰናል። የታተመ የቤት ወለድ ከመጠናቀቁ በፊት ቤቱ እንደሚደገፍ አያረጋግጥም። ብቁነት፣ ግምገማ፣ ሰነድ፣ መድን፣ ክፍያና ቅድመ ክፍያን ከአበዳሪው ያረጋግጡ።', chooseUnit: 'የቤት ዓይነት', customPayment: 'ቤት፣ ቅድመ ክፍያና የክፍያ ጊዜ ይምረጡ፣ ከዚያ ቀኖቹን ያስሉ።', phoneLabel: 'ስልክ / WhatsApp', familyServices: 'የቤተሰብ ኑሮና የአካባቢ አገልግሎቶች', areaServices: 'በአቅራቢያ ያሉ ትምህርት ቤቶች፣ ጤና፣ ዩኒቨርሲቲዎች፣ ገበያ፣ ትራንስፖርት፣ ፓርኮችና የቤተሰብ መዝናኛዎችን ይመልከቱ። ትክክለኛው ቦታና የጉዞ ጊዜ መረጋገጥ አለበት።' },
    ar: { schools: 'المدارس ورعاية الأطفال', healthcare: 'الرعاية الصحية', universities: 'الجامعات', shopping: 'الأسواق والتسوق', recreation: 'الحدائق والأنشطة العائلية', transport: 'النقل', mortgageTitle: 'خيارات الرهن العقاري', mortgagePolicy: 'تمويل العقار على المخطط خاص بكل مقرض. سعر الرهن المنشور لا يعني أن المقرض سيمول المنزل قبل اكتماله. أكد الأهلية والتقييم والملكية والدفعات المرحلية والتأمين والرسوم والمقدم مع المقرض.', chooseUnit: 'نوع المنزل', customPayment: 'اختر المنزل والمقدم ومدة الدفع ثم احسب كل مواعيد الدفعات التوضيحية.', phoneLabel: 'الهاتف / WhatsApp', familyServices: 'الحياة العائلية والخدمات المحلية', areaServices: 'استكشف المدارس والرعاية الصحية والجامعات والأسواق والنقل والحدائق والأنشطة العائلية القريبة. يجب تأكيد الموقع الدقيق وأوقات السفر.' }
  };

  Object.assign(OFF_PLAN_EXPERIENCE_I18N.en, { dining: 'Restaurants and dining' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.lg, { dining: 'Eby’okulya n’amadduuka g’emmere' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.sw, { dining: 'Migahawa na chakula' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.ac, { dining: 'Kabedo me cam' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.ny, { dining: 'Eby’okurya n’amariiro' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.rn, { dining: 'Eby’okurya n’amariiro' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.sm, { dining: 'Eby’okulya n’amadduuka g’emmere' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.am, { dining: 'ምግብ ቤቶችና ምግብ' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.ar, { dining: 'المطاعم والطعام' });

  Object.assign(OFF_PLAN_EXPERIENCE_I18N.en, { approximateDistance: 'Approx. {distance} km from the displayed area point', distancePending: 'Distance pending', loanAmount: 'Amount to borrow (UGX)', loanTerm: 'Loan term', recalculateMortgage: 'Calculate repayments', monthlyRepayment: 'Estimated monthly payment', totalInterest: 'Estimated interest', arrangementFee: 'Arrangement fee estimate', totalRepayment: 'Estimated total repayment', mortgageEstimate: 'Repayment estimate', mortgageEstimateNote: 'Illustrative reducing-balance estimate using the selected amount and term. The lender must confirm the rate, fees, eligibility and whether it will finance this off-plan project.', termCapped: 'Calculated at this lender\'s {count}-year maximum term.', offPlanProjectLabel: 'Off-plan project', viewProject: 'View project details', lenderConfirm: 'Confirm eligibility, valuation, fees, rate and approval directly with the lender.' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.lg, { approximateDistance: 'Kilomita nga {distance} okuva ku kifo ekiragiddwa', distancePending: 'Ebanga likyakeberwa', loanAmount: 'Ssente z\'oyagala okwewola (UGX)', loanTerm: 'Emyaka gy\'okwewola', recalculateMortgage: 'Bala okusasula', monthlyRepayment: 'Okusasula kwa buli mwezi okuteeberezebwa', totalInterest: 'Amagoba agateeberezebwa', arrangementFee: 'Fee y\'okutegeka eteberezebwa', totalRepayment: 'Omugatte gw\'okusasula oguteeberezebwa', mortgageEstimate: 'Okuteebereza okusasula', mortgageEstimateNote: 'Kuno kuteebereza kwa reducing-balance nga kukozesa ssente n\'emyaka gy\'olonze. Lender alina okukakasa rate, fees, ebisanyizo n\'oba asobola okusasulira pulojekiti eno ya ebitannaba kuzimbibwa.', termCapped: 'Kibaliddwa ku myaka {count}, ekiseera kya lender ekisinga.', offPlanProjectLabel: 'Pulojekiti ya ebitannaba kuzimbibwa', viewProject: 'Laba ebikwata ku pulojekiti', lenderConfirm: 'Kakasa ebisanyizo, valuation, fees, rate n\'okukkirizibwa butereevu eri lender.' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.sw, { approximateDistance: 'Takriban km {distance} kutoka eneo linaloonyeshwa', distancePending: 'Umbali unathibitishwa', loanAmount: 'Kiasi cha kukopa (UGX)', loanTerm: 'Muda wa mkopo', recalculateMortgage: 'Kokotoa malipo', monthlyRepayment: 'Makadirio ya malipo ya mwezi', totalInterest: 'Makadirio ya riba', arrangementFee: 'Makadirio ya ada ya mpangilio', totalRepayment: 'Makadirio ya jumla ya malipo', mortgageEstimate: 'Makadirio ya malipo', mortgageEstimateNote: 'Makadirio ya mfano ya salio linalopungua kwa kiasi na muda uliochagua. Mkopeshaji lazima athibitishe riba, ada, ustahiki na ufadhili wa mradi huu.', termCapped: 'Imekokotolewa kwa kiwango cha juu cha miaka {count} cha mkopeshaji.', offPlanProjectLabel: 'Mradi wa kabla ya kukamilika', viewProject: 'Tazama taarifa za mradi', lenderConfirm: 'Thibitisha ustahiki, tathmini, ada, riba na idhini moja kwa moja na mkopeshaji.' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.ac, { approximateDistance: 'Kilomita ma rom ki {distance} ki kabedo ma kinyutu', distancePending: 'Bor pud tye ka kimoko', loanAmount: 'Cente ma imito deno (UGX)', loanTerm: 'Kare me den', recalculateMortgage: 'Kwan cul', monthlyRepayment: 'Cul me dwe ma gipimo', totalInterest: 'Interest ma gipimo', arrangementFee: 'Fee me yub ma gipimo', totalRepayment: 'Cul ducu ma gipimo', mortgageEstimate: 'Pimo me cul', mortgageEstimateNote: 'Man obedo lapor me cul ma jwayo balance kun tiyo ki cente ki kare ma iyero. Lender myero omok rate, fees, cik ki ka bitwero culo pi purujekti man.', termCapped: 'Kikwano i mwaka {count}, kare mamalo pa lender man.', offPlanProjectLabel: 'Purujekti me ot ma pud pe kigedo', viewProject: 'Nen lok pa purujekti', lenderConfirm: 'Mok cik, valuation, fees, rate ki ye bot lender kikome.' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.ny, { approximateDistance: 'Haihii km {distance} kuruga aha mwanya ogworekirwe', distancePending: 'Embaju nekyahamibwa', loanAmount: 'Efaranga agu orikwenda kweguza (UGX)', loanTerm: 'Obwire bwa mortgage', recalculateMortgage: 'Bara okusasura', monthlyRepayment: 'Okusasura kw\'buri kwezi okuteeberezebwa', totalInterest: 'Amagoba agateeberezebwa', arrangementFee: 'Fee y\'okuteekateeka eteberezebwa', totalRepayment: 'Okusasura kwona okuteeberezebwa', mortgageEstimate: 'Okuteebereza okusasura', mortgageEstimateNote: 'Eki n\'ekyokureebaho kya reducing-balance nikikoresa amafaranga n\'obwire obu otooraine. Lender aine kuhamya rate, fees, ebisanyizo n\'okusasurira pulojekiti egi.', termCapped: 'Kibarirwe aha myaka {count}, obwire bwa lender oburikukirayo.', offPlanProjectLabel: 'Pulojekiti ya ebitakombekirwe', viewProject: 'Reeba amakuru ga pulojekiti', lenderConfirm: 'Hamya ebisanyizo, valuation, fees, rate n\'okwikiriza n\'lender.' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.rn, OFF_PLAN_EXPERIENCE_I18N.ny, { approximateDistance: 'Haihii km {distance} kuruga aha kicweka ekyorekirwe' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.sm, { approximateDistance: 'Kilomita nga {distance} okuva ku kifo ekiragiddwa', distancePending: 'Ebanga likyakeberwa', loanAmount: 'Ssente dh\'oyenda okwewola (UGX)', loanTerm: 'Emyaka gy\'okwewola', recalculateMortgage: 'Bala okusasula', monthlyRepayment: 'Okusasula kwa buli mwezi okuteeberezebwa', totalInterest: 'Amagoba agateeberezebwa', arrangementFee: 'Fee y\'okutegeka eteberezebwa', totalRepayment: 'Omugatte gw\'okusasula oguteeberezebwa', mortgageEstimate: 'Okuteebereza okusasula', mortgageEstimateNote: 'Kuno kuteebereza kwa reducing-balance nga kukozesa ssente n\'emyaka gy\'olonze. Lender alina okukakasa rate, fees n\'okusasulira pulojekiti eno.', termCapped: 'Kibaliddwa ku myaka {count}, ekiseera kya lender ekisinga.', offPlanProjectLabel: 'Pulojekiti ya ebitannazimbibwa', viewProject: 'Laba ebikwata ku pulojekiti', lenderConfirm: 'Kakasa valuation, fees, rate n\'okukkirizibwa eri lender.' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.am, { approximateDistance: 'ከሚታየው የአካባቢ ነጥብ በግምት {distance} ኪ.ሜ.', distancePending: 'ርቀት በማረጋገጥ ላይ', loanAmount: 'የሚበደሩት መጠን (UGX)', loanTerm: 'የብድር ጊዜ', recalculateMortgage: 'ክፍያውን አስሉ', monthlyRepayment: 'ግምታዊ ወርሃዊ ክፍያ', totalInterest: 'ግምታዊ ወለድ', arrangementFee: 'ግምታዊ የአዘጋጅት ክፍያ', totalRepayment: 'ግምታዊ ጠቅላላ ክፍያ', mortgageEstimate: 'የክፍያ ግምት', mortgageEstimateNote: 'የተመረጠውን መጠንና ጊዜ የሚጠቀም የቀነሰ ቀሪ ሒሳብ ምሳሌ ነው። አበዳሪው ወለድ፣ ክፍያ፣ ብቁነትና የፕሮጀክቱን ፋይናንስ ማረጋገጥ አለበት።', termCapped: 'በዚህ አበዳሪ ከፍተኛ {count} ዓመት ተሰልቷል።', offPlanProjectLabel: 'የቅድመ-ግንባታ ፕሮጀክት', viewProject: 'የፕሮጀክቱን ዝርዝር ይመልከቱ', lenderConfirm: 'ብቁነት፣ ግምገማ፣ ክፍያ፣ ወለድና ፈቃድን ከአበዳሪው ያረጋግጡ።' });
  Object.assign(OFF_PLAN_EXPERIENCE_I18N.ar, { approximateDistance: 'نحو {distance} كم من نقطة المنطقة المعروضة', distancePending: 'المسافة قيد التأكيد', loanAmount: 'المبلغ المطلوب اقتراضه (UGX)', loanTerm: 'مدة القرض', recalculateMortgage: 'احسب الأقساط', monthlyRepayment: 'القسط الشهري التقديري', totalInterest: 'الفائدة التقديرية', arrangementFee: 'رسوم الترتيب التقديرية', totalRepayment: 'إجمالي السداد التقديري', mortgageEstimate: 'تقدير السداد', mortgageEstimateNote: 'تقدير توضيحي برصيد متناقص باستخدام المبلغ والمدة المختارين. يجب أن يؤكد المقرض السعر والرسوم والأهلية وتمويل هذا المشروع.', termCapped: 'حُسب وفق الحد الأقصى لدى المقرض وهو {count} سنة.', offPlanProjectLabel: 'مشروع على المخطط', viewProject: 'عرض تفاصيل المشروع', lenderConfirm: 'أكد الأهلية والتقييم والرسوم والسعر والموافقة مباشرة مع المقرض.' });

  function offPlanExperienceText(key) {
    const pack = OFF_PLAN_EXPERIENCE_I18N[offPlanLanguage()] || OFF_PLAN_EXPERIENCE_I18N.en;
    return pack[key] || OFF_PLAN_EXPERIENCE_I18N.en[key] || key;
  }

  // The name of the kind of home, for the tag on a project. A project of
  // apartments whose type is written out ("apartment development", "duplex
  // penthouse") is apartments, never "House": Savanna Rise showed "House".
  function projectTypeKey(value) {
    const key = clean(value).toLowerCase().replace(/[\s_-]+/g, '');
    const known = { townhouse: 'townhouse', apartment: 'apartment', flat: 'apartment', house: 'house', mixed: 'mixed', mixeduse: 'mixed' }[key];
    if (known) return known;
    if (/townhouse/.test(key)) return 'townhouse';
    if (/mixed/.test(key)) return 'mixed';
    if (/apartment|flat|penthouse|duplex|studio|condo/.test(key)) return 'apartment';
    return 'house';
  }

  function localizedProjectType(value) {
    return offPlanDynamicText(projectTypeKey(value));
  }

  function projectDisplayType(project = {}) {
    const unitTypes = Array.from(new Set((project.unit_types || []).map((unit) => clean(unit?.property_type)).filter(Boolean)));
    if (unitTypes.length && unitTypes.every((type) => /apartment|flat|duplex|studio|penthouse|condo/i.test(type))) return 'apartment';
    return unitTypes.length === 1 ? unitTypes[0] : (project.project_type || unitTypes[0] || 'house');
  }

  function localizedUnitLabel(unit = {}) {
    if (offPlanLanguage() === 'en' && clean(unit.label)) return clean(unit.label);
    const bedrooms = number(unit.bedrooms);
    if (bedrooms != null) return `${bedrooms} ${offPlanText('bedrooms')} ${localizedProjectType(unit.property_type || 'house')}`;
    return localizedProjectType(unit.property_type || unit.label || 'house');
  }

  function localizedPaymentLabel(item = {}) {
    const label = clean(item.label).toLowerCase();
    if (label.includes('reserve')) return offPlanDynamicText('reserveUnit');
    if (item.kind === 'equal_monthly' || label.includes('balance')) return offPlanDynamicText('offerBalance');
    return item.label || offPlanText('paymentMilestone');
  }

  function refreshOffPlanContactCopy() {
    const title = document.getElementById('off-plan-contact-title');
    if (title) title.textContent = state.contactMode === 'project_interest'
      ? offPlanText('enquireProject', { name: state.activeProject?.name || OFF_PLAN_I18N.en.listProject })
      : offPlanText('listProject');
    const partner = document.querySelector('#off-plan-contact-modal [data-off-plan-i18n="partner"]');
    if (partner) partner.textContent = offPlanText('partner').replace(/makaug(?!\.com)/i, 'makaug.com');
    const requiredList = document.getElementById('off-plan-required-info-list');
    if (requiredList) requiredList.innerHTML = offPlanText('requiredInfo').split('|').map((item) => `<li><i class="fas fa-circle-check" aria-hidden="true"></i><span>${escapeHtml(item)}</span></li>`).join('');
    const selectedChannel = clean(document.getElementById('off-plan-contact-channel')?.value) || 'whatsapp';
    selectOffPlanContactChannel(selectedChannel);
  }

  function applyOffPlanLanguageUI() {
    const root = document.getElementById('page-off-plan');
    if (!root) return;
    const context = offPlanRouteContext();
    if (!context.countryCode && context.countrySlug === state.countrySlug) context.countryCode = state.countryCode;
    applyRouteContext(context);
    const navCopy = OFF_PLAN_NAV_I18N[offPlanLanguage()] || OFF_PLAN_NAV_I18N.en;
    [['off-plan-nav-uganda', navCopy.uganda], ['off-plan-nav-uganda-note', navCopy.ugandaNote], ['off-plan-nav-overseas', navCopy.overseas], ['off-plan-nav-overseas-note', navCopy.overseasNote]].forEach(([id, value]) => {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    });
    root.querySelectorAll('[data-off-plan-i18n]').forEach((element) => { element.textContent = offPlanText(element.dataset.offPlanI18n); });
    root.querySelectorAll('[data-off-plan-i18n-placeholder]').forEach((element) => { element.setAttribute('placeholder', offPlanText(element.dataset.offPlanI18nPlaceholder)); });
    root.querySelectorAll('[data-off-plan-i18n-aria]').forEach((element) => { element.setAttribute('aria-label', offPlanText(element.dataset.offPlanI18nAria)); });
    root.querySelectorAll('[data-off-plan-type]').forEach((element) => { element.textContent = localizedProjectType(element.dataset.offPlanType); });
    root.querySelectorAll('[data-off-plan-months]').forEach((element) => { element.textContent = offPlanDynamicText('upToMonths', { count: element.dataset.offPlanMonths }); });
    if (context.mode === 'overseas') { renderOverseasLanding(); refreshOffPlanContactCopy(); return; }
    applyRegionalDirectoryCopy();
    if (state.activeProject) {
      const content = document.getElementById('off-plan-detail-content');
      if (content) {
        content.innerHTML = detailMarkup(state.activeProject);
        hydrateOffPlanDetail(state.activeProject);
      }
    } else if (state.loaded) renderList();
    refreshOffPlanContactCopy();
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function clean(value) { return String(value == null ? '' : value).trim(); }
  function number(value) {
    if (value == null || (typeof value === 'string' && !value.trim())) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  function overseasText(key) {
    const pack = OFF_PLAN_OVERSEAS_I18N[offPlanLanguage()] || OFF_PLAN_OVERSEAS_I18N.en;
    const value = pack[key] || OFF_PLAN_OVERSEAS_I18N.en[key] || key;
    const normalizeBrand = (item) => typeof item === 'string' ? item.replace(/MakaUG(?!\.com)/g, 'makaug.com') : item;
    return Array.isArray(value) ? value.map(normalizeBrand) : normalizeBrand(value);
  }
  function overseasProjectText(project, key) {
    if (project?.country_code === 'KE') return overseasText(key);
    const generic = {
      managedBy: 'Managed with makaug.com',
      conciergeTitle: 'Your overseas buying journey with makaug.com',
      conciergeBody: 'We coordinate information between you, the developer, your bank and your independent local lawyer. You remain the decision-maker and sign directly with the relevant parties.',
      financeTitle: 'Finance for an overseas purchase',
      financeBody: 'Ask your bank whether it can finance this off-plan purchase, what security it needs, and how it handles foreign-currency and construction-stage payments.',
      sourceNote: 'Source documents are reviewed by the makaug.com team. Confirm every project fact and payment instruction in writing.',
      contactMakaug: 'Enquire with makaug.com',
      floorPlans: 'Floor plans',
      indicativeFx: 'Indicative conversion only. Refresh the exchange rate before relying on it.',
      steps: ['Requirements call', 'Document review', 'Independent local legal checks', 'Developer coordination', 'Bank and currency coordination', 'Milestone follow-up']
    };
    return generic[key] || overseasText(key);
  }
  function offPlanRouteContext(pathname = location.pathname) {
    const path = String(pathname || '').replace(/\/+$/, '') || '/off-plan';
    const detail = path.match(/^\/off-plan\/overseas\/([a-z0-9-]+)\/([a-z0-9-]+)$/i);
    if (detail) return { mode: 'detail', countryCode: null, countrySlug: detail[1].toLowerCase(), slug: detail[2], basePath: `/off-plan/overseas/${detail[1].toLowerCase()}` };
    const country = path.match(/^\/off-plan\/overseas\/([a-z0-9-]+)$/i);
    if (country) return { mode: 'country', countryCode: null, countrySlug: country[1].toLowerCase(), basePath: `/off-plan/overseas/${country[1].toLowerCase()}` };
    if (/^\/off-plan\/overseas$/i.test(path)) return { mode: 'overseas', countryCode: null, countrySlug: '', basePath: '/off-plan/overseas' };
    const ugDetail = path.match(/^\/off-plan\/([a-z0-9-]+)$/i);
    return ugDetail ? { mode: 'detail', countryCode: 'UG', countrySlug: '', slug: ugDetail[1], basePath: '/off-plan' } : { mode: 'uganda', countryCode: 'UG', countrySlug: '', basePath: '/off-plan' };
  }
  function applyRouteContext(context = offPlanRouteContext()) {
    state.routeMode = context.mode;
    state.countryCode = context.countryCode || 'UG';
    state.countrySlug = context.countrySlug || '';
    return context;
  }
  function projectPublicPath(project = {}) {
    if (project.extra_fields?.public_path) return project.extra_fields.public_path;
    if (project.country_code === 'UG') return `/off-plan/${encodeURIComponent(project.slug)}`;
    const countrySlug = clean(project.extra_fields?.country_slug || project.extra_fields?.country_name || project.country_code).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `/off-plan/overseas/${encodeURIComponent(countrySlug)}/${encodeURIComponent(project.slug)}`;
  }
  function publicApiSuffix() { return state.countryCode && state.countryCode !== 'UG' ? `?country=${encodeURIComponent(state.countryCode)}` : ''; }
  function localizedProjectField(project, field, fallback = '') {
    return clean(project?.extra_fields?.translations?.[offPlanLanguage()]?.[field] || project?.[field] || project?.extra_fields?.[field] || fallback);
  }
  function primaryProjectPrice(project = {}) {
    const units = project.unit_types || [];
    if (project.country_code !== 'UG') {
      const prices = units.map((unit) => number(unit.price_original)).filter((value) => value > 0);
      return { amount: prices.length ? Math.min(...prices) : null, currency: project.original_currency || 'KES' };
    }
    const prices = units.map((unit) => number(unit.price_ugx)).filter((value) => value > 0);
    return { amount: number(project.launch_price_ugx) || (prices.length ? Math.min(...prices) : null), currency: 'UGX' };
  }
  function coordinatesForPlace(place = {}) {
    const location = place.geometry?.location;
    const lat = number(typeof location?.lat === 'function' ? location.lat() : (location?.lat ?? place.latitude ?? place.lat));
    const lng = number(typeof location?.lng === 'function' ? location.lng() : (location?.lng ?? place.longitude ?? place.lng));
    return lat == null || lng == null ? null : { lat, lng };
  }
  function distanceKmBetween(first = {}, second = {}) {
    const lat1 = number(first.lat ?? first.latitude); const lng1 = number(first.lng ?? first.longitude);
    const lat2 = number(second.lat ?? second.latitude); const lng2 = number(second.lng ?? second.longitude);
    if ([lat1, lng1, lat2, lng2].some((value) => value == null)) return null;
    const radians = (degrees) => degrees * Math.PI / 180;
    const deltaLat = radians(lat2 - lat1); const deltaLng = radians(lng2 - lng1);
    const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(deltaLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function distanceFromProject(place = {}, project = {}) {
    const supplied = number(place.distance_km);
    if (supplied != null) return supplied;
    const coordinates = coordinatesForPlace(place);
    return coordinates ? distanceKmBetween({ lat: project.latitude, lng: project.longitude }, coordinates) : null;
  }
  function formatDistanceLabel(distance) {
    const value = number(distance);
    if (value == null) return offPlanExperienceText('distancePending');
    const digits = value < 10 ? 1 : 0;
    const display = value < 0.1 ? '<0.1' : value.toFixed(digits);
    return offPlanExperienceText('approximateDistance').replace('{distance}', display);
  }
  function mortgageEstimate(principalValue, annualRateValue, yearsValue, arrangementFeePctValue = 0) {
    const principal = number(principalValue); const annualRate = number(annualRateValue); const years = number(yearsValue);
    if (principal == null || principal <= 0 || annualRate == null || annualRate <= 0 || years == null || years <= 0) return null;
    const months = Math.max(1, Math.round(years * 12));
    const monthlyRate = annualRate / 100 / 12;
    const factor = (1 + monthlyRate) ** months;
    const monthly = principal * monthlyRate * factor / (factor - 1);
    const arrangementFee = principal * Math.max(0, number(arrangementFeePctValue) || 0) / 100;
    const repaymentBeforeFee = monthly * months;
    return { principal, years, months, monthly, interest: repaymentBeforeFee - principal, arrangementFee, total: repaymentBeforeFee + arrangementFee };
  }
  function formatMoney(value, currency = 'UGX') {
    const amount = number(value);
    if (amount == null) return offPlanText('priceRequest');
    const code = clean(currency).toUpperCase() || 'UGX';
    const prefix = { UGX: 'USh', KES: 'KSh', USD: 'USD', GBP: 'GBP', EUR: 'EUR' }[code] || code;
    const locale = code === 'UGX' ? 'en-UG' : code === 'KES' ? 'en-KE' : 'en-US';
    return `${prefix} ${Math.round(amount).toLocaleString(locale)}`;
  }
  function formatUgx(value) { return formatMoney(value, 'UGX'); }
  function formatUsd(value) {
    const amount = number(value);
    return amount == null ? '' : `USD ${Math.round(amount).toLocaleString('en-US')}`;
  }
  function metricValue(value, suffix = '') {
    const amount = number(value);
    return amount == null ? offPlanText('toConfirm') : `${amount}${suffix}`;
  }
  function formatDate(value) {
    if (!value) return offPlanText('toConfirm');
    const date = new Date(value);
    const locale = { lg: 'en-UG', sw: 'sw-KE', ar: 'ar', am: 'am-ET' }[String(window.currentLang || 'en').toLowerCase()] || 'en-UG';
    return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
  }
  function projectLocation(project) { return [project.area, project.district].filter(Boolean).join(', ') || offPlanText('toConfirm'); }
  function imageUrl(project, index = 0) { return project.images?.[index]?.url || '/assets/icons/makaug-icon-512.png'; }
  function imageCaption(project, index = 0) {
    const supplied = clean(project.images?.[index]?.caption);
    if (!supplied) return `${project.name} project image`;
    if (/\.(?:jpe?g|png|webp)$/i.test(supplied)) {
      const label = supplied.replace(/\.(?:jpe?g|png|webp)$/i, '').replace(/^\d+[\s_-]*/, '').replace(/[\s_-]+/g, ' ').trim();
      return `${project.name} ${label || 'project image'}`;
    }
    return supplied;
  }
  function track(name, payload = {}) { if (typeof window.trackEvent === 'function') window.trackEvent(name, payload); }

  function managementHeaders(role) {
    const headers = {};
    try {
      const stored = JSON.parse(localStorage.getItem('makaug_auth') || '{}');
      if (stored.token) headers.Authorization = `Bearer ${stored.token}`;
      if (role === 'admin') {
        const key = clean(localStorage.getItem('makaug_admin_api_key'));
        if (key) headers['x-api-key'] = key;
      }
    } catch (_error) {}
    return headers;
  }

  async function request(path, options = {}) {
    const bootstrap = window.__makaugOffPlanBootstrap;
    if ((!options.method || options.method === 'GET') && bootstrap && !bootstrap.used && bootstrap.path === path && bootstrap.promise) {
      bootstrap.used = true;
      return bootstrap.promise;
    }
    const response = await fetch(path, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      credentials: 'same-origin',
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
    const type = response.headers.get('content-type') || '';
    const payload = type.includes('application/json') ? await response.json() : null;
    if (!response.ok) {
      const error = new Error(payload?.error || `Request failed (${response.status})`);
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  function progressMarkup(label, value) {
    const amount = number(value);
    const known = amount != null;
    const width = known ? Math.max(0, Math.min(100, amount)) : 0;
    return `<div><div class="flex items-center justify-between gap-3 text-xs"><span class="font-bold text-gray-700">${escapeHtml(label)}</span><span class="font-black text-green-800">${known ? offPlanText('percentComplete', { count: width }) : offPlanText('toConfirm')}</span></div><div class="off-plan-meter mt-2"><span style="width:${width}%"></span></div></div>`;
  }

  // C3: the public API sends the agent's profile path, not their id.
  function agentProfileHref(value = '') {
    const text = clean(value);
    if (!text) return '';
    return text.startsWith('/agents/') ? text : `/agents/${encodeURIComponent(text)}`;
  }

  function projectCard(project, index = 0) {
    const primaryPrice = primaryProjectPrice(project);
    const bedrooms = (project.unit_types || []).map((unit) => number(unit.bedrooms)).filter((value) => value != null).sort((a, b) => a - b);
    const bedroomLabel = bedrooms.length ? `${bedrooms[0]}${bedrooms.at(-1) !== bedrooms[0] ? ` - ${bedrooms.at(-1)}` : ''} ${offPlanText('bedrooms')}` : offPlanText('homes');
    const sourceName = clean(project.source_agent_name || project.source_display_name);
    const sourceId = clean(project.source_agent_public_path || project.source_agent_profile_id || project.source_agent_id);
    const statusLabel = project.verification_status === 'verified' ? offPlanText('verifiedProject') : offPlanText('sourceDetails');
    const delivery = `${offPlanText('delivery')}: ${formatDate(project.completion_date)}`;
    const typeLabel = localizedProjectType(projectDisplayType(project));
    return `<article class="off-plan-card">
      <div class="off-plan-card-image">
        <img src="${escapeHtml(imageUrl(project))}" alt="${escapeHtml(imageCaption(project))}" loading="${index < 4 ? 'eager' : 'lazy'}" decoding="async"${index === 0 ? ' fetchpriority="high"' : ''}>
        <a class="off-plan-card-cover" href="${escapeHtml(projectPublicPath(project))}" data-off-plan-project="${escapeHtml(project.slug)}" aria-label="${escapeHtml(offPlanText('viewPhotos', { count: project.images?.length || 1 }))}: ${escapeHtml(project.name)}"></a>
        <div class="off-plan-card-badges"><span class="off-plan-pill bg-white/95 text-green-800">Off Plan</span><span class="off-plan-pill bg-black/65 text-white">${escapeHtml(delivery)}</span></div>
        <div class="off-plan-card-content"><span class="off-plan-pill bg-white/95 text-green-800"><i class="fas fa-circle-check" aria-hidden="true"></i>${escapeHtml(statusLabel)}</span><h3>${escapeHtml(project.name)}</h3><p class="mt-1 text-sm"><i class="fas fa-location-dot mr-1" aria-hidden="true"></i>${escapeHtml(projectLocation(project))}</p><div class="off-plan-card-meta"><span><i class="fas fa-bed mr-1" aria-hidden="true"></i>${escapeHtml(bedroomLabel)}</span><span><i class="fas fa-house mr-1" aria-hidden="true"></i>${escapeHtml(typeLabel)}</span></div><p class="mt-3 text-xs">${escapeHtml(offPlanText('launchPrice'))}</p><strong class="off-plan-card-price">${escapeHtml(formatMoney(primaryPrice.amount, primaryPrice.currency))}</strong>${project.payment_plan_months ? `<span class="off-plan-card-plan">${escapeHtml(offPlanText('monthPlan', { count: project.payment_plan_months }))}</span>` : ''}</div>
      </div>
      <div class="off-plan-card-actions">${project.extra_fields?.contact_mode === 'makaug_managed' ? `<span class="off-plan-card-agent"><i class="fas fa-earth-africa" aria-hidden="true"></i>${escapeHtml(overseasText('managedBy'))}</span>` : sourceId ? `<a class="off-plan-card-agent" href="${escapeHtml(agentProfileHref(sourceId))}"><i class="fas fa-user-check" aria-hidden="true"></i>${escapeHtml(sourceName || offPlanText('viewBroker'))}</a>` : `<span class="off-plan-card-agent"><i class="fas fa-building" aria-hidden="true"></i>${escapeHtml(sourceName || offPlanText('projectTeam'))}</span>`}<button type="button" class="off-plan-card-whatsapp" data-off-plan-enquire="${escapeHtml(project.id)}" aria-label="${escapeHtml(offPlanText('enquireProject', { name: project.name }))}"><i class="fab fa-whatsapp" aria-hidden="true"></i></button></div>
    </article>`;
  }

  function renderList() {
    const grid = document.getElementById('off-plan-results');
    const summary = document.getElementById('off-plan-result-summary');
    if (!grid) return;
    if (!state.projects.length) {
      grid.innerHTML = `<div class="md:col-span-2 rounded-3xl border border-green-100 bg-white p-8 md:p-12 text-center"><div class="mx-auto h-14 w-14 rounded-2xl bg-green-50 text-green-700 grid place-items-center text-xl"><i class="fas fa-building-circle-check"></i></div><h3 class="mt-4 text-xl font-black text-gray-950">${escapeHtml(offPlanText('noProjectsTitle'))}</h3><p class="mt-2 text-sm text-gray-600 max-w-xl mx-auto">${escapeHtml(offPlanText('noProjectsBody'))}</p><button onclick="openOffPlanContactModal()" class="mt-5 rounded-xl bg-green-700 text-white px-5 py-3 font-black">${escapeHtml(offPlanText('listProject'))}</button></div>`;
      if (summary) summary.textContent = offPlanText('noProjectsSummary');
      renderOffPlanMap();
      return;
    }
    grid.innerHTML = state.projects.map(projectCard).join('');
    if (summary) summary.textContent = offPlanText('projectsFound', { count: state.projects.length });
    if (window.MakaugMobileShuffle && typeof window.MakaugMobileShuffle.renderPropertyShuffleOrList === 'function' && state.projects.length) {
      const opItems = state.projects.map((proj) => {
        const pp = primaryProjectPrice(proj);
        return {
          id: proj.id || proj.slug,
          title: proj.name || 'Off-Plan Project',
          area: proj.area || '',
          district: proj.district || '',
          price: Number(pp?.amount || 0),
          price_currency: pp?.currency || 'UGX',
          subtype: 'Off Plan',
          img: imageUrl(proj),
          images: Array.isArray(proj.images) ? proj.images : [],
          video_url: proj.video_url || proj.walkthrough_video_url || '',
          _shuffleHref: projectPublicPath(proj),
          _shuffleNoDetailFetch: true
        };
      });
      window.MakaugMobileShuffle.renderPropertyShuffleOrList('off-plan', opItems, { gridEl: grid });
    }
    renderOffPlanMap();
  }

  async function loadLocations() {
    const chips = document.getElementById('off-plan-location-chips');
    if (!chips || chips.dataset.loaded === '1') return;
    try {
      const data = await request(`/api/off-plan/locations?country=${encodeURIComponent(state.countryCode)}`);
      chips.innerHTML = (data.locations || []).slice(0, 10).map((item) => `<button type="button" class="off-plan-location-chip" data-off-plan-area="${escapeHtml(item.area || '')}" data-off-plan-district="${escapeHtml(item.district || '')}">${escapeHtml(item.area || item.district)} (${Number(item.project_count) || 0})</button>`).join('');
      chips.dataset.loaded = '1';
    } catch (_error) {}
  }

  function clearSelectedOffPlanLocation() {
    state.selectedLocation = null;
    ['off-plan-location-key', 'off-plan-location-area', 'off-plan-location-district'].forEach((id) => { const input = document.getElementById(id); if (input) input.value = ''; });
  }

  function closeOffPlanLocationSuggestions() {
    const input = document.getElementById('off-plan-q');
    const panel = document.getElementById('off-plan-location-suggestions');
    panel?.classList.remove('open');
    if (panel) panel.innerHTML = '';
    input?.setAttribute('aria-expanded', 'false');
  }

  function selectOffPlanLocation(suggestion = {}) {
    const id = clean(suggestion.canonical_location_id || suggestion.id);
    const area = clean(suggestion.name || suggestion.label || suggestion.area);
    const district = clean(suggestion.district || suggestion.province);
    if (!area) return;
    state.selectedLocation = { ...suggestion, id, area, district };
    const query = document.getElementById('off-plan-q');
    if (query) query.value = area;
    const keyInput = document.getElementById('off-plan-location-key'); if (keyInput) keyInput.value = id;
    const areaInput = document.getElementById('off-plan-location-area'); if (areaInput) areaInput.value = area;
    const districtInput = document.getElementById('off-plan-location-district'); if (districtInput) districtInput.value = district;
    closeOffPlanLocationSuggestions();
    loadProjects();
  }

  function renderOffPlanLocationSuggestions(response = {}) {
    const panel = document.getElementById('off-plan-location-suggestions');
    const input = document.getElementById('off-plan-q');
    if (!panel || !input) return;
    const suggestions = [
      ...(Array.isArray(response.data) ? response.data : []),
      ...(Array.isArray(response.meta?.disambiguation_suggestions) ? response.meta.disambiguation_suggestions : []),
      ...(Array.isArray(response.meta?.did_you_mean_suggestions) ? response.meta.did_you_mean_suggestions : [])
    ].filter((item, index, rows) => rows.findIndex((other) => (other.canonical_location_id || other.id) === (item.canonical_location_id || item.id)) === index).slice(0, 8);
    state.locationSuggestions = suggestions;
    panel.innerHTML = suggestions.length ? suggestions.map((item, index) => `<button type="button" class="off-plan-location-suggestion" role="option" data-off-plan-location-index="${index}"><span><strong>${escapeHtml(item.name || item.label)}</strong><small>${escapeHtml(item.parent_path || item.district || '')}</small></span><span>${escapeHtml(item.type_label || 'Location')}</span></button>`).join('') : '<div class="off-plan-location-empty">No matching location. You can still search by project or developer.</div>';
    panel.classList.add('open');
    input.setAttribute('aria-expanded', 'true');
  }

  async function fetchOffPlanLocationSuggestions(query) {
    const params = new URLSearchParams({ q: query, limit: '8' });
    try {
      const response = await fetch(`/api/properties/locations/suggest?${params.toString()}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Location lookup failed');
      renderOffPlanLocationSuggestions(data);
    } catch (_error) { closeOffPlanLocationSuggestions(); }
  }

  function syncOffPlanSearchUrl(params) {
    if (!/^\/off-plan(?:\/overseas\/[a-z0-9-]+)?\/?$/i.test(location.pathname)) return;
    const query = params.toString();
    const basePath = state.countryCode === 'UG' ? '/off-plan' : `/off-plan/overseas/${encodeURIComponent(state.countrySlug)}`;
    history.replaceState({ page: 'off-plan' }, '', `${basePath}${query ? `?${query}` : ''}`);
  }

  async function loadProjects() {
    if (state.loading) { state.pendingReload = true; return; }
    state.loading = true;
    const grid = document.getElementById('off-plan-results');
    if (grid) grid.innerHTML = '<div class="off-plan-skeleton"></div><div class="off-plan-skeleton"></div>';
    const params = new URLSearchParams();
    const q = clean(document.getElementById('off-plan-q')?.value);
    const area = clean(document.getElementById('off-plan-location-area')?.value);
    const district = clean(document.getElementById('off-plan-location-district')?.value);
    const bedrooms = clean(document.getElementById('off-plan-bedrooms')?.value);
    const maxPrice = clean(document.getElementById('off-plan-max-price')?.value);
    const projectType = clean(document.getElementById('off-plan-property-type')?.value);
    const paymentMonths = clean(document.getElementById('off-plan-payment-months')?.value);
    const completionYear = clean(document.getElementById('off-plan-completion-year')?.value);
    if (area) params.set('area', area);
    if (district) params.set('district', district);
    if (q && !area) params.set('q', q);
    if (bedrooms) params.set('bedrooms', bedrooms);
    if (maxPrice) params.set('max_price_ugx', maxPrice);
    if (projectType) params.set('project_type', projectType);
    if (paymentMonths) params.set('max_payment_months', paymentMonths);
    if (completionYear) params.set('completion_year', completionYear);
    params.set('country', state.countryCode);
    syncOffPlanSearchUrl(params);
    try {
      const data = await request(`/api/off-plan?${params.toString()}`);
      state.projects = data.developments || [];
      state.loaded = true;
      renderList();
    } catch (error) {
      if (grid) grid.innerHTML = `<div class="md:col-span-2 rounded-2xl border border-red-100 bg-red-50 p-6 text-red-900"><strong>Projects could not be loaded.</strong><p class="text-sm mt-1">${escapeHtml(error.message)} Please try again.</p></div>`;
    } finally {
      state.loading = false;
      if (state.pendingReload) { state.pendingReload = false; loadProjects(); }
    }
  }

  function searchOffPlan(event) {
    if (event) event.preventDefault();
    track('off_plan_search', { query: clean(document.getElementById('off-plan-q')?.value), location: clean(document.getElementById('off-plan-location-area')?.value), bedrooms: clean(document.getElementById('off-plan-bedrooms')?.value) });
    closeOffPlanLocationSuggestions();
    loadProjects();
    return false;
  }
  function openOffPlanFromHero() {
    const heroQuery = clean(document.getElementById('hero-q')?.value);
    if (typeof window.showPage === 'function') window.showPage('off-plan'); else window.location.href = heroQuery ? `/off-plan?q=${encodeURIComponent(heroQuery)}` : '/off-plan';
    window.setTimeout(() => { const input = document.getElementById('off-plan-q'); if (input && heroQuery) { clearSelectedOffPlanLocation(); input.value = heroQuery; fetchOffPlanLocationSuggestions(heroQuery); loadProjects(); } }, 0);
  }

  // C18 (10 Oct 2026): Google Maps is gone. Maps use Leaflet with the
  // OpenStreetMap tiles the rest of the site uses (the loader is in the main
  // bundle; tiles send the site origin as the referrer, as OSM requires).
  const OFF_PLAN_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const OFF_PLAN_TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  async function ensureOffPlanMaps() {
    if (window.L?.map) return true;
    if (typeof window.ensureLeafletApi !== 'function') return false;
    return Boolean(await window.ensureLeafletApi()) && Boolean(window.L?.map);
  }

  function offPlanTileLayer() {
    return window.L.tileLayer(OFF_PLAN_TILE_URL, { attribution: OFF_PLAN_TILE_ATTRIBUTION, referrerPolicy: 'strict-origin-when-cross-origin', maxZoom: 19 });
  }

  function clearOffPlanMarkers() {
    state.mapMarkers.forEach((marker) => marker?.remove?.());
    state.mapMarkers = [];
  }

  function googleMapsLink(project) {
    const lat = number(project.latitude); const lng = number(project.longitude);
    const query = lat != null && lng != null ? `${lat},${lng}` : `${projectLocation(project)} ${project.name}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  async function renderOffPlanMap() {
    const shell = document.getElementById('off-plan-map-shell');
    const container = document.getElementById('off-plan-map');
    if (!shell || !container || shell.classList.contains('is-hidden')) return;
    const projects = state.projects.filter((project) => number(project.latitude) != null && number(project.longitude) != null);
    try {
      const ready = await ensureOffPlanMaps();
      if (!ready || !document.body.contains(container)) throw new Error('Map unavailable');
      clearOffPlanMarkers();
      if (state.map?.remove) { try { state.map.remove(); } catch (_error) { /* already gone */ } }
      container.innerHTML = '';
      const fallbackCenter = state.countryCode === 'UG' ? [1.3733, 32.2903] : [0, 25];
      const map = window.L.map(container, { scrollWheelZoom: false }).setView(fallbackCenter, state.countryCode === 'UG' ? 7 : 3);
      offPlanTileLayer().addTo(map);
      state.map = map;
      if (projects.length) {
        const points = [];
        projects.forEach((project) => {
          const point = [number(project.latitude), number(project.longitude)];
          points.push(point);
          const content = `<div class="off-plan-map-popup"><strong>${escapeHtml(project.name)}</strong><span>${escapeHtml(projectLocation(project))}</span><a href="${escapeHtml(projectPublicPath(project))}">${escapeHtml(offPlanExperienceText('viewProject'))}</a></div>`;
          const marker = window.L.marker(point, { title: project.name }).addTo(map).bindPopup(content);
          marker.on('mouseover', () => marker.openPopup());
          state.mapMarkers.push(marker);
        });
        if (points.length === 1) map.setView(points[0], 12);
        else map.fitBounds(points, { padding: [32, 32], maxZoom: 12 });
      }
      window.setTimeout(() => { try { map.invalidateSize(); } catch (_error) { /* map removed */ } }, 150);
    } catch (_error) {
      container.innerHTML = `<div class="h-full grid place-items-center px-6 text-center text-sm text-gray-600"><span><i class="fas fa-map-location-dot text-2xl text-red-600 block mb-2"></i>${escapeHtml(offPlanText('mapUnavailable'))}<a class="block mt-2 font-black text-green-800 underline" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(state.activeMarket?.country_name || (state.countryCode === 'UG' ? 'Uganda' : state.countryCode))}" target="_blank" rel="noopener noreferrer">${escapeHtml(offPlanText('openMaps'))}</a></span></div>`;
    }
  }

  function toggleOffPlanMap() {
    const shell = document.getElementById('off-plan-map-shell');
    const button = document.getElementById('off-plan-map-button');
    if (!shell) return;
    state.mapVisible = shell.classList.contains('is-hidden');
    shell.classList.toggle('is-hidden', !state.mapVisible);
    button?.setAttribute('aria-pressed', state.mapVisible ? 'true' : 'false');
    if (state.mapVisible) renderOffPlanMap();
  }

  function toggleOffPlanFilters() {
    const panel = document.getElementById('off-plan-advanced-filters');
    const button = document.getElementById('off-plan-filters-button');
    if (!panel) return;
    const open = panel.hidden;
    panel.hidden = !open;
    button?.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function toggleOffPlanAi() {
    const panel = document.getElementById('off-plan-ai-panel');
    const button = document.querySelector('[aria-controls="off-plan-ai-panel"]');
    if (!panel) return;
    const open = panel.hidden;
    panel.hidden = !open;
    button?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) panel.querySelector('[data-ai-message]')?.focus();
  }

  function handleOffPlanListingAiPrompt(message, responseBox) {
    const prompt = clean(message).toLowerCase();
    const mentionsProject = /off[\s-]?plan|new project|development/.test(prompt);
    const wantsToList = /\b(list|register|add|submit|post|publish|market)\b/.test(prompt);
    if (!mentionsProject || !wantsToList || !responseBox) return false;
    responseBox.classList.remove('hidden');
    responseBox.innerHTML = `<div class="rounded-2xl border border-green-200 bg-green-50 p-4 text-sm text-green-950"><strong class="block text-base text-green-900">${escapeHtml(offPlanText('listProject'))}</strong><p class="mt-2 leading-6">${escapeHtml(offPlanText('contactNote'))}</p><button type="button" onclick="openOffPlanContactModal('', 'listing_request')" class="mt-3 rounded-xl bg-green-700 px-4 py-2.5 font-black text-white">${escapeHtml(offPlanText('listProject'))}</button></div>`;
    track('off_plan_ai_listing_guidance', { language: offPlanLanguage() });
    return true;
  }

  function clearOffPlanFilters() {
    clearSelectedOffPlanLocation();
    ['off-plan-q', 'off-plan-property-type', 'off-plan-bedrooms', 'off-plan-max-price', 'off-plan-payment-months', 'off-plan-completion-year'].forEach((id) => { const input = document.getElementById(id); if (input) input.value = ''; });
    document.querySelectorAll('.off-plan-location-chip.active').forEach((chip) => chip.classList.remove('active'));
    loadProjects();
  }

  function prepopulateOffPlanSearch() {
    if (!/^\/off-plan(?:\/overseas\/kenya)?\/?$/i.test(location.pathname)) return;
    const params = new URLSearchParams(location.search);
    const q = clean(params.get('q') || params.get('query') || params.get('search') || params.get('location') || params.get('area'));
    const area = clean(params.get('area'));
    const district = clean(params.get('district'));
    const query = document.getElementById('off-plan-q');
    if (query && q) query.value = q;
    if (area) {
      state.selectedLocation = { id: clean(params.get('location_id')), area, district, name: area };
      const keyInput = document.getElementById('off-plan-location-key'); if (keyInput) keyInput.value = state.selectedLocation.id;
      const areaInput = document.getElementById('off-plan-location-area'); if (areaInput) areaInput.value = area;
      const districtInput = document.getElementById('off-plan-location-district'); if (districtInput) districtInput.value = district;
    }
    const values = { 'off-plan-property-type': params.get('project_type'), 'off-plan-bedrooms': params.get('bedrooms'), 'off-plan-max-price': params.get('max_price_ugx'), 'off-plan-payment-months': params.get('max_payment_months'), 'off-plan-completion-year': params.get('completion_year') };
    Object.entries(values).forEach(([id, value]) => { const input = document.getElementById(id); if (input && value) input.value = value; });
  }

  function wireOffPlanDirectoryControls() {
    const root = document.getElementById('page-off-plan');
    const input = document.getElementById('off-plan-q');
    if (!root || root.dataset.directoryBound === '1') return;
    root.dataset.directoryBound = '1';
    input?.addEventListener('input', () => {
      if (state.selectedLocation && input.value !== state.selectedLocation.area) clearSelectedOffPlanLocation();
      window.clearTimeout(state.locationTimer);
      const query = input.value.trim();
      if (query.length < 2) { closeOffPlanLocationSuggestions(); return; }
      state.locationTimer = window.setTimeout(() => fetchOffPlanLocationSuggestions(query), 180);
    });
    input?.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeOffPlanLocationSuggestions();
      if (event.key === 'Enter' && state.locationSuggestions[0] && document.getElementById('off-plan-location-suggestions')?.classList.contains('open')) {
        event.preventDefault();
        selectOffPlanLocation(state.locationSuggestions[0]);
      }
    });
    document.getElementById('off-plan-location-suggestions')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-off-plan-location-index]');
      if (button) selectOffPlanLocation(state.locationSuggestions[Number(button.dataset.offPlanLocationIndex)]);
    });
    document.getElementById('off-plan-location-chips')?.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-off-plan-area]');
      if (!chip) return;
      document.querySelectorAll('.off-plan-location-chip.active').forEach((item) => item.classList.toggle('active', item === chip));
      selectOffPlanLocation({ name: chip.dataset.offPlanArea, district: chip.dataset.offPlanDistrict });
    });
    document.getElementById('off-plan-results')?.addEventListener('click', (event) => {
      const projectLink = event.target.closest('[data-off-plan-project]');
      if (projectLink) { event.preventDefault(); openOffPlanDetail(projectLink.dataset.offPlanProject); return; }
      const enquiry = event.target.closest('[data-off-plan-enquire]');
      if (enquiry) { state.activeProject = state.projects.find((project) => String(project.id) === String(enquiry.dataset.offPlanEnquire)) || null; openOffPlanContactModal(enquiry.dataset.offPlanEnquire, 'project_interest'); }
    });
    document.addEventListener('click', (event) => { if (!event.target.closest('.off-plan-query-field')) closeOffPlanLocationSuggestions(); });
    root.querySelectorAll('#off-plan-property-type, #off-plan-bedrooms, #off-plan-max-price, #off-plan-payment-months, #off-plan-completion-year').forEach((control) => control.addEventListener('change', () => loadProjects()));
  }

  function galleryMarkup(project) {
    const allImages = project.images || [];
    const images = allImages.slice(0, 3);
    if (!images.length) return '<div class="rounded-3xl bg-gray-100 h-[360px]"></div>';
    while (images.length < 3) images.push(images[0]);
    const viewAllLabel = escapeHtml(offPlanText('viewPhotos', { count: allImages.length }));
    const preview = `<div class="off-plan-gallery">${images.map((image, index) => `<figure><img src="${escapeHtml(image.url)}" alt="${escapeHtml(imageCaption(project, index))}"><figcaption>${escapeHtml(imageCaption(project, index))}</figcaption>${index === 0 && allImages.length > 3 ? `<button type="button" onclick="openOffPlanGallery()" class="off-plan-gallery-view-all-mobile rounded-lg bg-white/95 text-gray-950 px-3 py-2 text-xs font-black"><i class="fas fa-images mr-1"></i>${viewAllLabel}</button>` : ''}${index === 2 && allImages.length > 3 ? `<button type="button" onclick="openOffPlanGallery()" class="off-plan-gallery-view-all-desktop absolute right-3 top-3 rounded-lg bg-white/95 text-gray-950 px-3 py-2 text-xs font-black"><i class="fas fa-images mr-1"></i>${viewAllLabel}</button>` : ''}</figure>`).join('')}</div>`;
    if (allImages.length <= 3) return preview;
    return `${preview}<dialog id="off-plan-gallery-dialog" class="off-plan-gallery-dialog" aria-labelledby="off-plan-gallery-title"><div class="off-plan-gallery-dialog-head"><div><p class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(offPlanText('projectGallery'))}</p><h2 id="off-plan-gallery-title">${escapeHtml(project.name)}</h2></div><button type="button" onclick="closeOffPlanGallery()" aria-label="${escapeHtml(offPlanText('close'))}"><i class="fas fa-xmark" aria-hidden="true"></i></button></div><div class="off-plan-gallery-dialog-grid">${allImages.map((image) => `<figure><img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.caption || project.name)}" loading="lazy"><figcaption>${escapeHtml(image.caption || offPlanText('projectImage'))}</figcaption></figure>`).join('')}</div></dialog>`;
  }

  function unitTable(project) {
    if (!(project.unit_types || []).length) return `<p class="text-sm text-gray-500">${escapeHtml(offPlanText('unitVerifying'))}</p>`;
    return `<div class="overflow-x-auto"><table class="off-plan-unit-table"><thead><tr><th>${escapeHtml(offPlanText('homeType'))}</th><th>${escapeHtml(offPlanText('bedrooms'))}</th><th>${escapeHtml(offPlanText('size'))}</th><th>${escapeHtml(offPlanText('guidePrice'))}</th><th></th></tr></thead><tbody>${project.unit_types.map((unit, index) => {
      const overseas = project.country_code !== 'UG';
      const originalCurrency = unit.price_original_currency || project.original_currency;
      const primaryStart = overseas ? formatMoney(unit.price_original, originalCurrency) : formatUgx(unit.price_ugx);
      const primaryEnd = overseas && number(unit.price_original_max) > number(unit.price_original) ? formatMoney(unit.price_original_max, originalCurrency) : '';
      const primary = primaryEnd ? `${primaryStart} – ${primaryEnd}` : primaryStart;
      const ugxStart = unit.price_ugx ? formatUgx(unit.price_ugx) : '';
      const ugxEnd = number(unit.price_ugx_max) > number(unit.price_ugx) ? formatUgx(unit.price_ugx_max) : '';
      const secondary = overseas && ugxStart ? `${ugxStart}${ugxEnd ? ` – ${ugxEnd}` : ''} · ${overseasText('indicativeFx')}` : (!overseas && unit.price_original ? formatMoney(unit.price_original, unit.price_original_currency || 'USD') : '');
      const sizeStart = number(unit.size_sqm_min) ?? number(unit.size_sqm);
      const sizeEnd = number(unit.size_sqm_max);
      const size = sizeStart == null ? offPlanText('toConfirm') : `${sizeStart}${sizeEnd > sizeStart ? `–${sizeEnd}` : ''} m²`;
      const calculatorButton = number(unit.price_original) != null || number(unit.price_ugx) != null
        ? `<button type="button" onclick="selectOffPlanUnit(${index})" class="rounded-lg border border-green-200 text-green-800 px-3 py-2 text-xs font-black">${escapeHtml(offPlanText('calculate'))}</button>`
        : '';
      return `<tr><td data-label="${escapeHtml(offPlanText('homeType'))}" class="font-black text-gray-950">${escapeHtml(localizedUnitLabel(unit))}</td><td data-label="${escapeHtml(offPlanText('bedrooms'))}">${escapeHtml(unit.bedrooms ?? '—')}</td><td data-label="${escapeHtml(offPlanText('size'))}">${escapeHtml(size)}</td><td data-label="${escapeHtml(offPlanText('guidePrice'))}"><strong class="block">${escapeHtml(primary)}</strong>${secondary ? `<span class="block mt-1 text-xs text-gray-500">${escapeHtml(secondary)}</span>` : ''}</td><td>${calculatorButton}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function paymentPlanMarkup(project) {
    const steps = project.payment_plan || [];
    const cards = steps.length ? steps.map((item, index) => `<div class="rounded-2xl ${index === 0 ? 'bg-green-800 text-white' : 'bg-green-50 text-green-950'} p-4"><span class="text-xs font-black uppercase tracking-wide opacity-70">${escapeHtml(offPlanText('step', { count: index + 1 }))}</span><strong class="block mt-1">${escapeHtml(localizedPaymentLabel(item))}</strong><span class="block text-sm mt-1">${item.percent != null ? `${escapeHtml(item.percent)}%` : item.amount_original ? formatMoney(item.amount_original, item.currency || project.original_currency) : item.amount_ugx ? formatUgx(item.amount_ugx) : item.months ? offPlanText('monthlyInstalments', { count: item.months }) : escapeHtml(item.due || offPlanText('termsVerify'))}</span></div>`).join('') : `<p class="text-sm text-gray-500">${escapeHtml(offPlanText('milestonesVerifying'))}</p>`;
    const hasPricedUnit = (project.unit_types || []).some((unit) => number(unit.price_original) != null || number(unit.price_ugx) != null);
    const builder = project.payment_plan_months && hasPricedUnit
      ? `<button type="button" onclick="openOffPlanCustomPaymentBuilder()" class="off-plan-build-step rounded-2xl border-2 border-dashed border-green-300 bg-white p-4 text-left"><span class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(offPlanText('step', { count: steps.length + 1 }))}</span><strong class="block mt-1 text-gray-950">${escapeHtml(offPlanText('buildYourOwn'))}</strong><span class="block text-sm mt-1 text-gray-500">${escapeHtml(offPlanText('buildSchedule'))}</span></button>`
      : '';
    return `<div class="off-plan-payment-grid grid gap-3">${cards}${builder}</div>`;
  }

  function mapMarkup(project) {
    const lat = number(project.latitude); const lon = number(project.longitude);
    if (lat == null || lon == null) return `<div class="off-plan-map grid place-items-center text-center px-6"><div><i class="fas fa-map-location-dot text-3xl text-red-600"></i><strong class="block mt-3 text-gray-950">${escapeHtml(offPlanText('toConfirm'))}</strong><p class="text-sm text-gray-500 mt-1">${escapeHtml(offPlanText('confirmTravel'))}</p></div></div>`;
    return `<div id="off-plan-detail-map" class="off-plan-map" role="region" aria-label="${escapeHtml(offPlanText('locationArea'))}: ${escapeHtml(project.name)}"></div><a class="mt-3 inline-flex items-center gap-2 text-sm font-black text-green-800 hover:text-green-600" href="${escapeHtml(googleMapsLink(project))}" target="_blank" rel="noopener noreferrer"><i class="fas fa-arrow-up-right-from-square text-red-600"></i>${escapeHtml(offPlanText('openMaps'))}</a>`;
  }

  function projectAgentPhoto(project) {
    return project.source_agent_profile_photo_url || (clean(project.source_agent_name).toLowerCase() === 'kazi honest' ? '/assets/agents/kazi-honest-professional-v2.jpg?v=20260901b' : '');
  }

  function agentCardMarkup(project) {
    if (project.extra_fields?.contact_mode === 'makaug_managed') {
      return `<section class="off-plan-panel"><p class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(overseasProjectText(project, 'managedBy'))}</p><div class="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4"><div class="flex items-center gap-4"><span class="h-20 w-20 rounded-2xl bg-green-700 text-white grid place-items-center text-3xl font-black">M</span><div><strong class="block text-lg text-gray-950">makaug.com overseas team</strong><span class="block text-sm text-gray-500">${escapeHtml(overseasProjectText(project, 'sourceNote'))}</span></div></div><button type="button" onclick="openOffPlanContactModal('${escapeHtml(project.id)}','project_interest')" class="rounded-xl bg-green-700 text-white px-4 py-2.5 text-sm font-black">${escapeHtml(overseasProjectText(project, 'contactMakaug'))}</button></div></section>`;
    }
    const sourceName = clean(project.source_agent_name || project.source_display_name) || offPlanText('projectTeam');
    const sourceId = clean(project.source_agent_public_path || project.source_agent_profile_id || project.source_agent_id);
    if (!sourceId) return '';
    const photo = projectAgentPhoto(project);
    // The translated stock bio describes Kazi Honest; every other agent shows
    // the bio from their own profile, or nothing.
    const stockBio = clean(project.source_agent_name).toLowerCase() === 'kazi honest';
    const bio = stockBio
      ? (offPlanLanguage() === 'en' ? clean(project.source_agent_bio || offPlanText('sourceAgentBio')) : offPlanText('sourceAgentBio'))
      : clean(project.source_agent_bio);
    const phone = clean(project.source_agent_whatsapp || project.source_agent_phone);
    const phoneHref = phone.replace(/[^+\d]/g, '');
    return `<section class="off-plan-panel"><p class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(offPlanText('projectContact'))}</p><div class="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4"><div class="flex items-center gap-4">${photo ? `<img src="${escapeHtml(photo)}" alt="${escapeHtml(sourceName)}" class="h-20 w-20 rounded-full object-cover border-4 border-green-50">` : `<span class="h-20 w-20 rounded-full bg-green-50 text-green-800 grid place-items-center text-2xl"><i class="fas fa-user"></i></span>`}<div><strong class="block text-lg text-gray-950">${escapeHtml(sourceName)}</strong>${project.source_agent_company ? `<span class="block text-sm text-gray-500">${escapeHtml(project.source_agent_company)}</span>` : ''}<span class="block text-sm text-gray-500">${escapeHtml(offPlanText('linkedProfile'))}</span>${phone ? `<a class="mt-2 inline-flex items-center gap-2 text-sm font-black text-green-800" href="tel:${escapeHtml(phoneHref)}"><i class="fas fa-phone" aria-hidden="true"></i>${escapeHtml(offPlanExperienceText('phoneLabel'))}: ${escapeHtml(phone)}</a>` : ''}</div></div><a href="${escapeHtml(agentProfileHref(sourceId))}" class="rounded-xl bg-green-50 text-green-800 px-4 py-2.5 text-sm font-black text-center">${escapeHtml(offPlanText('viewProfile'))}</a></div>${bio ? `<p class="mt-4 text-sm leading-6 text-gray-600">${escapeHtml(bio)}</p>` : ''}</section>`;
  }

  function calculatorMarkup(project, firstPrice) {
    const units = (project.unit_types || []).filter((unit) => number(unit.price_original) != null || number(unit.price_ugx) != null);
    const sourceUnit = units.find((unit) => number(unit.price_original) != null);
    const originalCurrency = sourceUnit?.price_original_currency || project.original_currency || 'USD';
    const depositValue = number(project.payment_plan?.find((item) => number(item.percent) != null)?.percent) || 0;
    const depositOptions = Array.from(new Set([0, 5, 10, 15, 20, 25, 30, 40, 50, depositValue])).sort((a, b) => a - b);
    const monthsValue = number(project.payment_plan_months) || 12;
    const monthOptions = Array.from(new Set([6, 12, 15, 18, 24, 36, 40, 48, 60, monthsValue])).sort((a, b) => a - b);
    const overseas = project.country_code !== 'UG';
    const currencyOptions = Array.from(new Set((overseas ? [originalCurrency, 'UGX'] : ['UGX', originalCurrency, 'GBP', 'EUR']).filter(Boolean)));
    const initialPrice = overseas ? (sourceUnit?.price_original || '') : firstPrice;
    const initialReservation = overseas ? (project.extra_fields?.reservation_fee_original || 0) : (project.reservation_fee_ugx || 0);
    const financePanel = overseas ? `<div class="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5"><h3 class="font-black text-amber-950"><i class="fas fa-building-columns mr-2"></i>${escapeHtml(overseasProjectText(project, 'financeTitle'))}</h3><p class="mt-2 text-sm leading-6 text-amber-950">${escapeHtml(overseasProjectText(project, 'financeBody'))}</p><button type="button" onclick="openOffPlanContactModal('${escapeHtml(project.id)}','project_interest')" class="mt-4 rounded-xl bg-green-700 text-white px-4 py-2.5 text-sm font-black">${escapeHtml(overseasProjectText(project, 'contactMakaug'))}</button></div>` : `<div class="mt-5 rounded-2xl border border-emerald-100 bg-white overflow-hidden"><button type="button" onclick="toggleOffPlanMortgage()" class="w-full flex items-center justify-between gap-3 px-5 py-4 text-left text-sm font-black text-green-800" aria-controls="off-plan-mortgage-panel" aria-expanded="false" id="off-plan-mortgage-toggle"><span><i class="fas fa-house-circle-check mr-2"></i>${escapeHtml(offPlanExperienceText('mortgageTitle'))}</span><i class="fas fa-chevron-down"></i></button><div id="off-plan-mortgage-panel" class="hidden border-t border-emerald-100 p-5"><p class="text-sm text-gray-600">${escapeHtml(offPlanText('mortgageIntro'))}</p><div class="off-plan-mortgage-policy mt-3"><strong>${escapeHtml(offPlanExperienceText('mortgageTitle'))}</strong><p>${escapeHtml(offPlanExperienceText('mortgagePolicy'))}</p></div><div class="off-plan-mortgage-controls mt-4"><label>${escapeHtml(offPlanExperienceText('loanAmount'))}<input id="off-plan-mortgage-amount" type="number" min="1" value="${escapeHtml(firstPrice)}"></label><label>${escapeHtml(offPlanExperienceText('loanTerm'))}<select id="off-plan-mortgage-years">${[5, 10, 15, 20, 25].map((years) => `<option value="${years}" ${years === 20 ? 'selected' : ''}>${escapeHtml(offPlanText('years', { count: years }))}</option>`).join('')}</select></label><button type="button" onclick="recalculateOffPlanMortgages()">${escapeHtml(offPlanExperienceText('recalculateMortgage'))}</button></div><p class="mt-3 text-xs leading-5 text-gray-500">${escapeHtml(offPlanExperienceText('mortgageEstimateNote'))}</p><div id="off-plan-mortgage-results" class="mt-4 grid md:grid-cols-3 gap-3"></div></div></div>`;
    return `<div id="off-plan-custom-payment-builder" class="mt-6 rounded-2xl border border-green-100 bg-[#f4faf5] p-5"><h3 class="font-black text-gray-950">${escapeHtml(offPlanText('buildSchedule'))}</h3><p class="mt-1 text-sm text-gray-600">${escapeHtml(offPlanExperienceText('customPayment'))}</p><div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">${units.length ? `<label class="text-xs font-bold text-gray-700">${escapeHtml(offPlanExperienceText('chooseUnit'))}<select id="off-plan-calc-unit" class="mt-1 w-full h-11 rounded-xl border border-gray-300 px-3 text-sm" onchange="selectOffPlanUnit(this.value)">${units.map((unit, index) => `<option value="${index}">${escapeHtml(localizedUnitLabel(unit))}</option>`).join('')}</select></label>` : ''}<label class="text-xs font-bold text-gray-700">${escapeHtml(offPlanText('currency'))}<select id="off-plan-calc-currency" class="mt-1 w-full h-11 rounded-xl border border-gray-300 px-3 text-sm" onchange="changeOffPlanCalculatorCurrency(this.value)">${currencyOptions.map((currency) => `<option value="${escapeHtml(currency)}">${escapeHtml(currency)}</option>`).join('')}</select></label><label class="text-xs font-bold text-gray-700">${escapeHtml(offPlanText('homePrice'))}<input id="off-plan-calc-price" type="number" min="0" value="${escapeHtml(initialPrice)}" data-ugx-value="${escapeHtml(firstPrice)}" data-original-value="${escapeHtml(sourceUnit?.price_original || '')}" class="mt-1 w-full h-11 rounded-xl border border-gray-300 px-3 text-sm"></label><label class="text-xs font-bold text-gray-700">${escapeHtml(offPlanText('upfrontDeposit'))}<select id="off-plan-calc-deposit" class="mt-1 w-full h-11 rounded-xl border border-gray-300 px-3 text-sm">${depositOptions.map((value) => `<option value="${value}" ${value === depositValue ? 'selected' : ''}>${value}%</option>`).join('')}</select></label><label class="text-xs font-bold text-gray-700">${escapeHtml(offPlanText('reservationFee'))}<input id="off-plan-calc-reservation" type="number" min="0" value="${escapeHtml(initialReservation)}" data-ugx-value="${escapeHtml(project.reservation_fee_ugx || 0)}" data-original-value="${escapeHtml(project.extra_fields?.reservation_fee_original || 0)}" class="mt-1 w-full h-11 rounded-xl border border-gray-300 px-3 text-sm"></label><label class="text-xs font-bold text-gray-700">${escapeHtml(offPlanText('paymentMonths'))}<select id="off-plan-calc-months" class="mt-1 w-full h-11 rounded-xl border border-gray-300 px-3 text-sm">${monthOptions.map((value) => `<option value="${value}" ${value === monthsValue ? 'selected' : ''}>${escapeHtml(offPlanDynamicText('upToMonths', { count: value }))}</option>`).join('')}</select></label></div><button type="button" onclick="calculateOffPlanPayments()" class="mt-4 rounded-xl bg-green-700 text-white px-5 py-3 font-black">${escapeHtml(offPlanText('calculateDates'))}</button><div id="off-plan-calculator-result" class="mt-4"></div></div>${financePanel}`;
  }

  function overseasHighlightsMarkup(project) {
    const amenities = Array.isArray(project.amenities) ? project.amenities : [];
    const projections = Array.isArray(project.extra_fields?.roi_projections) ? project.extra_fields.roi_projections : [];
    if (!amenities.length && !projections.length) return '';
    const highlightsBody = project.country_code === 'KE'
      ? overseasDetailText('highlightsBody')
      : 'Amenities shown in the supplied developer materials. Confirm the final specification in the signed sale agreement.';
    const amenitySection = amenities.length ? `<div><h3 class="text-base font-black text-gray-950">${escapeHtml(overseasDetailText('highlights'))}</h3><p class="mt-1 text-sm leading-6 text-gray-600">${escapeHtml(highlightsBody)}</p><ul class="off-plan-amenity-grid mt-4">${amenities.map((amenity, index) => `<li><i class="fas fa-circle-check" aria-hidden="true"></i><span>${escapeHtml(localizedAmenity(amenity, index))}</span></li>`).join('')}</ul></div>` : '';
    const projectionSection = projections.length ? `<div class="mt-7"><h3 class="text-base font-black text-gray-950">${escapeHtml(overseasDetailText('roi'))}</h3><div class="off-plan-roi-grid mt-3">${projections.map((projection) => { const unit = (project.unit_types || []).find((item) => item.key === projection.unit_key) || {}; return `<div><strong>${escapeHtml(localizedUnitLabel(unit))}</strong><span>${escapeHtml(overseasDetailText('furnished'))}: ${escapeHtml(projection.furnished_percent)}%</span><span>${escapeHtml(overseasDetailText('unfurnished'))}: ${escapeHtml(projection.unfurnished_percent)}%</span></div>`; }).join('')}</div><p class="mt-3 text-xs leading-5 text-red-800">${escapeHtml(overseasDetailText('roiBody'))}</p></div>` : '';
    return `<section class="off-plan-panel">${amenitySection}${projectionSection}</section>`;
  }

  function officialBuyerGuidanceMarkup(project) {
    const guidance = Array.isArray(project.extra_fields?.official_buyer_guidance) ? project.extra_fields.official_buyer_guidance : [];
    if (!guidance.length) return '';
    const dubaiProject = clean(project.country_code).toUpperCase() === 'AE';
    const buyerChecks = dubaiProject ? 'Official Dubai buying checks' : overseasDetailText('buyerChecks');
    const buyerChecksBody = dubaiProject
      ? 'Use an independent UAE property lawyer and verify the project status through the Dubai Land Department before signing or transferring funds.'
      : overseasDetailText('buyerChecksBody');
    const links = guidance.filter((item) => /^https:\/\//i.test(clean(item.url))).map((item) => `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer"><span>${escapeHtml(item.label || overseasDetailText('openOfficial'))}</span><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>`).join('');
    return `<div class="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-4"><strong class="text-blue-950">${escapeHtml(buyerChecks)}</strong><p class="mt-1 text-sm leading-6 text-blue-900">${escapeHtml(buyerChecksBody)}</p><div class="off-plan-guidance-links mt-3">${links}</div></div>`;
  }

  // ---------------------------------------------------------------------------
  // Homes you can walk through, a construction diary, prices by floor, key
  // facts and documents (6 Nov 2026, Vanta House, Naguru). All of it is data
  // on the project: extra_fields.walkthroughs, virtual_tours,
  // construction_updates, construction_timeline, floor_price_rule, key_facts,
  // management_fees, government_charges, documents, investment_note. A project
  // without the data shows nothing new.
  // ---------------------------------------------------------------------------
  const OFF_PLAN_HOMES_I18N = {
    en: {
      walkHomes: 'Walk through the homes', walkHomesBody: 'A concept walkthrough built from the developer\'s floor plan for each home type. Finishes, furniture and exact dimensions follow the signed agreement, not this model.', walkAround: 'Walk around it yourself', tour360: 'Developer\'s 360° tour', watchWalkthrough: 'Play walkthrough', floorPlan: 'Floor plan', fullScreen: 'Full screen', autoTour: 'Auto tour', resetView: 'Start again', closeViewer: 'Close', walkHint: 'Drag to look around. Walk with the arrows, W A S D, or the buttons below.', loadingViewer: 'Building the home…', viewerUnavailable: 'The 3D viewer needs a browser with WebGL. Play the walkthrough video instead.',
      constructionDiary: 'Construction diary', diaryBody: 'Progress as reported by the developer, with site photos. Dates and stages are the developer\'s own.', floorsDone: 'Floors built', toppingOut: 'Structural topping-out', handover: 'Handover', timeline: 'Timeline', progressBasis: 'How the percentage is estimated',
      priceByFloor: 'Price by floor', priceByFloorBody: 'Prices quoted are for floor {base}. Each floor above adds {step}% — pick a floor to see the guide price for every home type.', floor: 'Floor', floorN: 'Floor {n}',
      keyFacts: 'Key facts', buyingCosts: 'Buying costs and charges', managementFees: 'Service charge (tentative)', perMonth: 'per month', investmentNote: 'Investment note', documents: 'Documents', developerGuide: 'Developer\'s purchase guide (PDF)', makaugBrochure: 'makaug brochure (PDF)', openDocument: 'Open', amenities: 'Amenities and facilities', amenitiesBody: 'As listed by the developer. The final specification is in the sale agreement.'
    },
    lg: {
      walkHomes: 'Tambula mu maka', walkHomesBody: 'Ekifaananyi eky\'okutambuliramu ekikoleddwa okuva ku pulaani y\'omuzimbi ku buli kika ky\'enju. Ebikozesebwa, ebintu n\'obunene obutuufu bigoberera endagaano etereddwako omukono, si kino.', walkAround: 'Tambulamu wekka', tour360: 'Olugendo lwa 360° olw\'omuzimbi', watchWalkthrough: 'Laba vidiyo', floorPlan: 'Pulaani y\'enju', fullScreen: 'Sikuliini yonna', autoTour: 'Olugendo olw\'ensibo', resetView: 'Ddamu okutandika', closeViewer: 'Ggalawo', walkHint: 'Sika okulaba. Tambula n\'obusaale, W A S D, oba ebipya wansi.', loadingViewer: 'Tuzimba enju…', viewerUnavailable: 'Ekyuma kya 3D kyetaaga browser eriko WebGL. Laba vidiyo mu kifo kyakyo.',
      constructionDiary: 'Ebifa ku kuzimba', diaryBody: 'Enkulaakulana nga bw\'ategeezeddwa omuzimbi, n\'ebifaananyi by\'oku kifo. Ennaku n\'emitendera bya muzimbi.', floorsDone: 'Emyaliiro egizimbiddwa', toppingOut: 'Okumaliriza ensengeka', handover: 'Okuwaayo', timeline: 'Entegeka y\'ebiseera', progressBasis: 'Ebitundu ku kikumi bibalibwa bitya',
      priceByFloor: 'Omuwendo okusinziira ku mwaliiro', priceByFloorBody: 'Emiwendo egyogeddwako gya mwaliiro {base}. Buli mwaliiro waggulu gwongerako {step}% — londa omwaliiro olabe omuwendo gwa buli kika ky\'enju.', floor: 'Omwaliiro', floorN: 'Omwaliiro {n}',
      keyFacts: 'Ebikulu', buyingCosts: 'Ensasula n\'emisolo', managementFees: 'Ssente z\'obuweereza (teziinakakasibwa)', perMonth: 'buli mwezi', investmentNote: 'Eky\'okusiga ensimbi', documents: 'Ebiwandiiko', developerGuide: 'Ekiwandiiko ky\'omuzimbi ku kugula (PDF)', makaugBrochure: 'Akatabo ka makaug (PDF)', openDocument: 'Ggulawo', amenities: 'Ebyobuweereza n\'ebikozesebwa', amenitiesBody: 'Nga bwe biwandiikiddwa omuzimbi. Ebituufu biri mu ndagaano y\'okutunda.'
    },
    sw: {
      walkHomes: 'Tembea ndani ya nyumba', walkHomesBody: 'Mwonekano wa dhana uliojengwa kutoka kwenye mchoro wa msanidi kwa kila aina ya nyumba. Umaliziaji, samani na vipimo halisi vinafuata mkataba uliosainiwa, si mfano huu.', walkAround: 'Tembea mwenyewe', tour360: 'Ziara ya 360° ya msanidi', watchWalkthrough: 'Cheza video', floorPlan: 'Mchoro wa sakafu', fullScreen: 'Skrini nzima', autoTour: 'Ziara ya moja kwa moja', resetView: 'Anza upya', closeViewer: 'Funga', walkHint: 'Buruta kuangalia. Tembea kwa mishale, W A S D, au vitufe vilivyo chini.', loadingViewer: 'Inajenga nyumba…', viewerUnavailable: 'Kionyeshi cha 3D kinahitaji kivinjari chenye WebGL. Cheza video badala yake.',
      constructionDiary: 'Taarifa za ujenzi', diaryBody: 'Maendeleo kama yalivyoripotiwa na msanidi, pamoja na picha za eneo. Tarehe na hatua ni za msanidi mwenyewe.', floorsDone: 'Sakafu zilizojengwa', toppingOut: 'Kukamilisha muundo', handover: 'Makabidhiano', timeline: 'Ratiba', progressBasis: 'Asilimia inakadiriwaje',
      priceByFloor: 'Bei kwa sakafu', priceByFloorBody: 'Bei zilizotajwa ni za sakafu ya {base}. Kila sakafu ya juu huongeza {step}% — chagua sakafu uone bei elekezi ya kila aina ya nyumba.', floor: 'Sakafu', floorN: 'Sakafu ya {n}',
      keyFacts: 'Mambo muhimu', buyingCosts: 'Gharama za ununuzi na ada', managementFees: 'Ada ya huduma (ya awali)', perMonth: 'kwa mwezi', investmentNote: 'Kumbuka kuhusu uwekezaji', documents: 'Nyaraka', developerGuide: 'Mwongozo wa ununuzi wa msanidi (PDF)', makaugBrochure: 'Brosha ya makaug (PDF)', openDocument: 'Fungua', amenities: 'Huduma na vifaa', amenitiesBody: 'Kama zilivyoorodheshwa na msanidi. Vipimo vya mwisho viko kwenye mkataba wa mauzo.'
    }
  };

  function homesText(key, replacements = {}) {
    const pack = OFF_PLAN_HOMES_I18N[offPlanLanguage()] || OFF_PLAN_HOMES_I18N.en;
    let value = pack[key] || OFF_PLAN_HOMES_I18N.en[key] || key;
    Object.entries(replacements).forEach(([name, replacement]) => { value = value.replaceAll(`{${name}}`, String(replacement)); });
    return value;
  }

  function localizedItemText(item, field = 'label') {
    if (!item || typeof item !== 'object') return clean(item);
    const language = offPlanLanguage();
    const bag = item[`${field}s`];
    if (bag && typeof bag === 'object' && clean(bag[language])) return clean(bag[language]);
    return clean(item[field]);
  }

  function projectAmenitiesMarkup(project) {
    const amenities = Array.isArray(project.amenities) ? project.amenities : [];
    if (!amenities.length || project.country_code !== 'UG') return '';
    return `<section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(homesText('amenities'))}</h2><p class="mt-1 text-sm leading-6 text-gray-600">${escapeHtml(homesText('amenitiesBody'))}</p><ul class="off-plan-amenity-grid mt-4">${amenities.map((amenity, index) => `<li><i class="fas fa-circle-check" aria-hidden="true"></i><span>${escapeHtml(amenity && typeof amenity === 'object' && amenity.labels ? localizedItemText(amenity, 'label') : localizedAmenity(amenity, index))}</span></li>`).join('')}</ul></section>`;
  }

  function unitForKey(project, unitKey) {
    return (project.unit_types || []).find((unit) => clean(unit.key) === clean(unitKey)) || {};
  }

  function homesWalkthroughMarkup(project) {
    const walkthroughs = Array.isArray(project.extra_fields?.walkthroughs) ? project.extra_fields.walkthroughs.filter((item) => clean(item?.video_url) || clean(item?.layout_url)) : [];
    const tours = Array.isArray(project.extra_fields?.virtual_tours) ? project.extra_fields.virtual_tours : [];
    if (!walkthroughs.length && !tours.length) return '';
    const cards = walkthroughs.map((item) => {
      const unit = unitForKey(project, item.unit_key);
      const label = offPlanLanguage() === 'en'
        ? (clean(item.label) || localizedUnitLabel(unit) || clean(item.unit_key))
        : (localizedUnitLabel(unit) || clean(item.label) || clean(item.unit_key));
      const tour = tours.find((entry) => clean(entry.unit_key) === clean(item.unit_key) && /^https:\/\//i.test(clean(entry.url)));
      const plan = (project.floor_plans || []).find((entry) => clean(entry.unit_key) === clean(item.unit_key));
      const size = number(unit.size_sqm) != null && !/\d\s*(m²|m2|sqm)/i.test(label) ? ` · ${number(unit.size_sqm)} m²` : '';
      const video = clean(item.video_url)
        ? `<div class="off-plan-walk-video"><video controls preload="metadata" playsinline ${clean(item.poster_url) ? `poster="${escapeHtml(item.poster_url)}"` : ''} src="${escapeHtml(item.video_url)}"></video></div>`
        : (clean(item.poster_url) ? `<div class="off-plan-walk-video"><img src="${escapeHtml(item.poster_url)}" alt="${escapeHtml(label)}" loading="lazy"></div>` : '');
      // A project with a full 3D tour (its own page) opens that; otherwise the
      // simple walk-around viewer on this page. The tour is a page the server
      // sends, not part of this app, so the link is left to the browser.
      const tourPath = /^\/off-plan\/[a-z0-9-]+\/tour$/.test(clean(item.tour_url)) ? clean(item.tour_url) : '';
      const tourHref = tourPath ? `${tourPath}?home=${encodeURIComponent(clean(item.unit_key))}&lang=${encodeURIComponent(offPlanLanguage())}&back=1` : '';
      const buttons = [
        tourHref
          ? `<a class="off-plan-walk-button is-primary" href="${escapeHtml(tourHref)}" data-no-spa="true" data-off-plan-tour="${escapeHtml(item.unit_key)}" onclick="noteOffPlanTourVisit('${escapeHtml(project.slug)}')"><i class="fas fa-person-walking"></i>${escapeHtml(homesText('walkAround'))}</a>`
          : (clean(item.layout_url) ? `<button type="button" class="off-plan-walk-button is-primary" onclick="openOffPlanWalkaround('${escapeHtml(item.unit_key)}')"><i class="fas fa-person-walking"></i>${escapeHtml(homesText('walkAround'))}</button>` : ''),
        // The film on the whole screen, on a computer or a phone (29 Dec 2026).
        clean(item.video_url) ? `<button type="button" class="off-plan-walk-button" onclick="offPlanVideoFullscreen(this)"><i class="fas fa-expand"></i>${escapeHtml(homesText('fullScreen'))}</button>` : '',
        tour ? `<a class="off-plan-walk-button" href="${escapeHtml(tour.url)}" target="_blank" rel="noopener noreferrer"><i class="fas fa-vr-cardboard"></i>${escapeHtml(homesText('tour360'))}</a>` : '',
        plan ? `<a class="off-plan-walk-button" href="${escapeHtml(plan.url)}" target="_blank" rel="noopener noreferrer"><i class="fas fa-ruler-combined"></i>${escapeHtml(homesText('floorPlan'))}</a>` : ''
      ].filter(Boolean).join('');
      return `<article class="off-plan-walk-card"><h3>${escapeHtml(label)}${escapeHtml(size)}</h3>${video}<div class="off-plan-walk-actions">${buttons}</div></article>`;
    }).join('');
    const extraTours = tours.filter((entry) => /^https:\/\//i.test(clean(entry.url)) && !walkthroughs.some((item) => clean(item.unit_key) === clean(entry.unit_key)));
    const tourLinks = extraTours.length ? `<div class="off-plan-walk-actions mt-4">${extraTours.map((entry) => `<a class="off-plan-walk-button" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer"><i class="fas fa-vr-cardboard"></i>${escapeHtml(clean(entry.label) || homesText('tour360'))}</a>`).join('')}</div>` : '';
    return `<section class="off-plan-panel" id="off-plan-walk-section"><p class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(offPlanText('chooseHome'))}</p><h2 class="mt-1 text-xl font-black text-gray-950">${escapeHtml(homesText('walkHomes'))}</h2><p class="mt-2 text-sm leading-6 text-gray-600">${escapeHtml(homesText('walkHomesBody'))}</p><div class="off-plan-walk-grid mt-5">${cards}</div>${tourLinks}</section>`;
  }

  // A walkthrough film on the whole screen. A computer and an Android phone
  // give the screen to the video; an iPhone has its own player for that, which
  // opens when a film without "play in the page" starts. The film plays as it opens.
  function offPlanVideoFullscreen(button) {
    const video = button?.closest('.off-plan-walk-card, .off-plan-video-card')?.querySelector('video');
    if (!video) return;
    const ask = video.requestFullscreen || video.webkitRequestFullscreen;
    try {
      if (ask) {
        const done = ask.call(video);
        if (done?.catch) done.catch(() => {});
      } else if (video.webkitEnterFullscreen) {
        if (video.readyState >= 1) video.webkitEnterFullscreen();
        else {
          video.playsInline = false; video.removeAttribute('playsinline');
          video.addEventListener('webkitendfullscreen', () => { video.playsInline = true; video.setAttribute('playsinline', ''); }, { once: true });
        }
      }
    } catch (error) { /* the browser said no: the film still plays where it is */ }
    const playing = video.play?.();
    if (playing?.catch) playing.catch(() => {});
  }

  function constructionDiaryMarkup(project) {
    const updates = Array.isArray(project.extra_fields?.construction_updates) ? project.extra_fields.construction_updates : [];
    const timeline = Array.isArray(project.extra_fields?.construction_timeline) ? project.extra_fields.construction_timeline : [];
    if (!updates.length && !timeline.length) return '';
    const latest = updates[0] || {};
    const floors = number(latest.floors_done) != null && number(latest.floors_total) ? `<div class="off-plan-floor-meter" role="img" aria-label="${escapeHtml(homesText('floorsDone'))}: ${escapeHtml(latest.floors_done)} / ${escapeHtml(latest.floors_total)}"><span class="off-plan-floor-meter-label">${escapeHtml(homesText('floorsDone'))} <strong>${escapeHtml(latest.floors_done)} / ${escapeHtml(latest.floors_total)}</strong></span><div class="off-plan-floor-stack">${Array.from({ length: Number(latest.floors_total) }, (_, index) => `<i class="${index < Number(latest.floors_done) ? 'is-built' : ''}" title="${escapeHtml(homesText('floorN', { n: index + 1 }))}"></i>`).reverse().join('')}</div></div>` : '';
    const steps = timeline.length ? `<ol class="off-plan-timeline mt-5">${timeline.map((step) => `<li class="is-${escapeHtml(clean(step.status) || 'planned')}"><span class="off-plan-timeline-date">${escapeHtml(formatDate(step.date))}</span><strong>${escapeHtml(localizedItemText(step, 'label'))}</strong>${clean(step.note) ? `<p>${escapeHtml(localizedItemText(step, 'note'))}</p>` : ''}</li>`).join('')}</ol>` : '';
    const entries = updates.map((update) => {
      const photos = Array.isArray(update.image_urls) ? update.image_urls.filter((url) => clean(url)) : [];
      return `<article class="off-plan-diary-entry"><div class="off-plan-diary-head"><span class="off-plan-timeline-date">${escapeHtml(formatDate(update.date))}</span><h3>${escapeHtml(localizedItemText(update, 'title'))}</h3></div>${clean(update.note) ? `<p class="mt-2 text-sm leading-6 text-gray-700">${escapeHtml(localizedItemText(update, 'note'))}</p>` : ''}${photos.length ? `<div class="off-plan-diary-photos mt-3">${photos.map((url, index) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(url)}" alt="${escapeHtml(localizedItemText(update, 'title'))} ${index + 1}" loading="lazy"></a>`).join('')}</div>` : ''}${clean(update.video_url) ? `<div class="off-plan-diary-video mt-3"><video controls preload="metadata" playsinline src="${escapeHtml(update.video_url)}"></video></div>` : ''}</article>`;
    }).join('');
    const basis = clean(project.extra_fields?.progress_basis) ? `<p class="mt-4 text-xs leading-5 text-gray-500"><strong>${escapeHtml(homesText('progressBasis'))}:</strong> ${escapeHtml(localizedProjectField(project, 'progress_basis', project.extra_fields.progress_basis))}</p>` : '';
    return `<section class="off-plan-panel" id="off-plan-diary-section"><h2 class="text-xl font-black text-gray-950">${escapeHtml(homesText('constructionDiary'))}</h2><p class="mt-1 text-sm leading-6 text-gray-600">${escapeHtml(homesText('diaryBody'))}</p><div class="grid lg:grid-cols-[220px_1fr] gap-6 mt-5">${floors || '<div></div>'}<div>${steps}</div></div><div class="mt-6 space-y-6">${entries}</div>${basis}</section>`;
  }

  function floorPriceMarkup(project) {
    const rule = project.extra_fields?.floor_price_rule;
    const units = (project.unit_types || []).filter((unit) => number(unit.price_original) > 0 || number(unit.price_ugx) > 0);
    if (!rule || !units.length || !(number(rule.step_percent) > 0)) return '';
    const base = Math.max(1, Math.round(number(rule.base_floor) || 1));
    const top = Math.max(base, Math.round(number(rule.top_floor) || base));
    const options = Array.from({ length: top - base + 1 }, (_, index) => base + index).map((floor) => `<option value="${floor}" ${floor === base ? 'selected' : ''}>${escapeHtml(homesText('floorN', { n: floor }))}</option>`).join('');
    return `<div class="off-plan-floor-price mt-5"><div class="flex flex-wrap items-end justify-between gap-3"><div><h3 class="font-black text-gray-950">${escapeHtml(homesText('priceByFloor'))}</h3><p class="mt-1 text-sm leading-6 text-gray-600">${escapeHtml(homesText('priceByFloorBody', { base, step: number(rule.step_percent) }))}</p></div><label class="text-xs font-bold text-gray-700">${escapeHtml(homesText('floor'))}<select id="off-plan-floor-picker" class="mt-1 block h-11 min-w-[9rem] rounded-xl border border-gray-300 px-3 text-sm" onchange="renderOffPlanFloorPrices()">${options}</select></label></div><div id="off-plan-floor-prices" class="off-plan-floor-price-grid mt-4"></div>${clean(rule.note) ? `<p class="mt-3 text-xs leading-5 text-gray-500">${escapeHtml(localizedItemText(rule, 'note'))}</p>` : ''}</div>`;
  }

  function renderOffPlanFloorPrices() {
    const project = state.activeProject;
    const target = document.getElementById('off-plan-floor-prices');
    const picker = document.getElementById('off-plan-floor-picker');
    if (!project || !target || !picker) return;
    const rule = project.extra_fields?.floor_price_rule || {};
    const base = Math.max(1, Math.round(number(rule.base_floor) || 1));
    const floor = Math.max(base, Math.round(number(picker.value) || base));
    const factor = 1 + ((floor - base) * (number(rule.step_percent) || 0)) / 100;
    target.innerHTML = (project.unit_types || []).filter((unit) => number(unit.price_original) > 0 || number(unit.price_ugx) > 0).map((unit) => {
      const original = number(unit.price_original) > 0 ? Math.round(number(unit.price_original) * factor) : null;
      const ugx = number(unit.price_ugx) > 0 ? Math.round(number(unit.price_ugx) * factor / 100000) * 100000 : null;
      const currency = clean(unit.price_original_currency || project.original_currency || 'USD').toUpperCase();
      return `<div class="off-plan-floor-price-card"><span>${escapeHtml(localizedUnitLabel(unit))}</span><strong>${escapeHtml(original != null ? formatMoney(original, currency) : formatUgx(ugx))}</strong>${original != null && ugx != null ? `<small>${escapeHtml(formatUgx(ugx))}</small>` : ''}</div>`;
    }).join('');
  }

  function keyFactsMarkup(project) {
    const facts = Array.isArray(project.extra_fields?.key_facts) ? project.extra_fields.key_facts.filter((item) => clean(item?.label) && clean(item?.value)) : [];
    const fees = Array.isArray(project.extra_fields?.management_fees) ? project.extra_fields.management_fees : [];
    const charges = Array.isArray(project.extra_fields?.government_charges) ? project.extra_fields.government_charges.filter((item) => clean(item?.label) && clean(item?.value)) : [];
    const investment = clean(project.extra_fields?.investment_note);
    if (!facts.length && !fees.length && !charges.length && !investment) return '';
    const factList = facts.length ? `<dl class="off-plan-facts">${facts.map((item) => `<div><dt>${escapeHtml(localizedItemText(item, 'label'))}</dt><dd>${escapeHtml(localizedItemText(item, 'value'))}</dd></div>`).join('')}</dl>` : '';
    const feeList = fees.length ? `<div class="mt-5"><h3 class="font-black text-gray-950">${escapeHtml(homesText('managementFees'))}</h3><div class="off-plan-floor-price-grid mt-3">${fees.map((fee) => `<div class="off-plan-floor-price-card"><span>${escapeHtml(localizedUnitLabel(unitForKey(project, fee.unit_key)) || clean(fee.label))}</span><strong>${escapeHtml(formatMoney(fee.amount, fee.currency || 'USD'))}</strong><small>${escapeHtml(homesText('perMonth'))}</small></div>`).join('')}</div></div>` : '';
    const chargeList = charges.length ? `<div class="mt-5"><h3 class="font-black text-gray-950">${escapeHtml(homesText('buyingCosts'))}</h3><dl class="off-plan-facts mt-3">${charges.map((item) => `<div><dt>${escapeHtml(localizedItemText(item, 'label'))}</dt><dd>${escapeHtml(localizedItemText(item, 'value'))}</dd></div>`).join('')}</dl></div>` : '';
    const investmentBlock = investment ? `<div class="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"><strong class="text-amber-950">${escapeHtml(homesText('investmentNote'))}</strong><p class="mt-1 text-sm leading-6 text-amber-900">${escapeHtml(localizedProjectField(project, 'investment_note', investment))}</p></div>` : '';
    return `<section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(homesText('keyFacts'))}</h2><div class="mt-4">${factList}</div>${feeList}${chargeList}${investmentBlock}</section>`;
  }

  // A film to watch or another page to open is not a PDF (29 Dec 2026: Savanna
  // Rise's YouTube films were listed with the PDF sign).
  function documentIcon(item) {
    const kind = clean(item?.kind);
    // A link to the project's own page on a social site wears that site's mark.
    const host = (clean(item?.url).match(/^https?:\/\/(?:www\.|m\.)?([^/?#]+)/i) || [])[1] || '';
    if (/(^|\.)instagram\.com$/i.test(host)) return 'fab fa-instagram';
    if (/(^|\.)facebook\.com$/i.test(host)) return 'fab fa-facebook-f';
    if (/(^|\.)tiktok\.com$/i.test(host)) return 'fab fa-tiktok';
    if (/(^|\.)(youtube\.com|youtu\.be)$/i.test(host)) return 'fab fa-youtube';
    if (/(^|\.)(x\.com|twitter\.com)$/i.test(host)) return 'fab fa-x-twitter';
    if (kind === 'video_link') return 'fas fa-circle-play';
    if (kind === 'link') return 'fas fa-link';
    return 'fas fa-file-pdf';
  }

  // The film's id, from any of the YouTube addresses people paste.
  function youTubeId(url) {
    const text = clean(url);
    const match = text.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/i)
      || text.match(/^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/i)
      || text.match(/^https?:\/\/(?:www\.)?youtube-nocookie\.com\/embed\/([A-Za-z0-9_-]{11})(?:[?&#/].*)?$/i);
    return match ? match[1] : '';
  }

  // One of a project's films. Our own file plays in a video box. A film on
  // YouTube plays in YouTube's own player, here on the page: nobody is sent
  // away to watch it (Savanna Rise, 29 Dec 2026).
  function projectVideoMarkup(video) {
    const caption = localizedItemText(video, 'caption');
    const id = youTubeId(video?.url);
    if (id) {
      return `<figure class="off-plan-video-card is-youtube"><div class="off-plan-youtube"><iframe src="https://www.youtube-nocookie.com/embed/${id}?rel=0&amp;playsinline=1" title="${escapeHtml(caption || 'YouTube')}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div><figcaption><i class="fab fa-youtube off-plan-youtube-mark" aria-hidden="true"></i>${escapeHtml(caption || 'YouTube')}</figcaption></figure>`;
    }
    return `<figure class="off-plan-video-card${clean(video.orientation) === 'portrait' ? ' is-portrait' : ''}"><video controls preload="metadata" playsinline ${clean(video.poster_url) ? `poster="${escapeHtml(video.poster_url)}"` : ''} src="${escapeHtml(video.url)}"></video>${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`;
  }

  function documentsMarkup(project) {
    const documents = Array.isArray(project.extra_fields?.documents) ? project.extra_fields.documents.filter((item) => clean(item?.url)) : [];
    if (!documents.length) return '';
    return `<div class="off-plan-panel"><p class="text-xs font-black uppercase tracking-wide text-gray-500">${escapeHtml(homesText('documents'))}</p><div class="mt-3 space-y-2">${documents.map((item) => `<a class="off-plan-document" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer"><i class="${documentIcon(item)}" aria-hidden="true"></i><span>${escapeHtml(item.kind === 'developer_guide' ? homesText('developerGuide') : (localizedItemText(item, 'label') || homesText('openDocument')))}</span><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>`).join('')}</div></div>`;
  }

  function hydrateOffPlanExperience(project) {
    if (document.getElementById('off-plan-floor-picker')) renderOffPlanFloorPrices();
  }

  // --- the walk-around viewer (three.js + /assets/off-plan-walkthrough.js, loaded on first use) ---
  const walkaround = { controller: null, layouts: {}, loading: null };

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[data-src="${src}"]`)) { resolve(true); return; }
      const script = document.createElement('script');
      script.src = src; script.async = true; script.dataset.src = src;
      script.onload = () => resolve(true);
      script.onerror = () => reject(new Error(`Could not load ${src}`));
      document.head.appendChild(script);
    });
  }

  async function ensureWalkaroundRuntime() {
    if (window.THREE && window.MakaugWalkthrough) return true;
    if (!walkaround.loading) {
      walkaround.loading = (async () => {
        if (!window.THREE) await loadScriptOnce('/assets/vendor/three.min.js?v=r160');
        if (!window.MakaugWalkthrough) await loadScriptOnce('/assets/off-plan-walkthrough.js?v=20261106-walk-v1');
        return Boolean(window.THREE && window.MakaugWalkthrough);
      })().catch((error) => { walkaround.loading = null; throw error; });
    }
    return walkaround.loading;
  }

  async function loadWalkaroundLayout(item) {
    const url = clean(item.layout_url).split('#')[0];
    const key = clean(item.layout_key) || clean(item.layout_url).split('#')[1] || clean(item.unit_key);
    if (!walkaround.layouts[url]) {
      const response = await fetch(url, { cache: 'force-cache' });
      if (!response.ok) throw new Error('Layout unavailable');
      walkaround.layouts[url] = await response.json();
    }
    const bundle = walkaround.layouts[url];
    return bundle?.units?.[key] || bundle?.[key] || null;
  }

  function walkaroundDialog() {
    let dialog = document.getElementById('off-plan-walkaround');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'off-plan-walkaround';
    dialog.className = 'off-plan-walkaround';
    dialog.innerHTML = `<div class="off-plan-walkaround-head"><div><p class="text-xs font-black uppercase tracking-wide text-green-300">${escapeHtml(homesText('walkAround'))}</p><h2 id="off-plan-walkaround-title"></h2></div><button type="button" class="off-plan-walkaround-close" onclick="closeOffPlanWalkaround()" aria-label="${escapeHtml(homesText('closeViewer'))}"><i class="fas fa-xmark" aria-hidden="true"></i></button></div><div class="off-plan-walkaround-stage"><div id="off-plan-walkaround-canvas"></div><div id="off-plan-walkaround-status" class="off-plan-walkaround-status">${escapeHtml(homesText('loadingViewer'))}</div><div id="off-plan-walkaround-caption" class="off-plan-walkaround-caption"></div></div><p class="off-plan-walkaround-hint">${escapeHtml(homesText('walkHint'))}</p><div class="off-plan-walkaround-controls"><div class="off-plan-walkaround-pad"><button type="button" data-walk="forward" aria-label="Forward"><i class="fas fa-chevron-up"></i></button><div><button type="button" data-walk="left" aria-label="Turn left"><i class="fas fa-rotate-left"></i></button><button type="button" data-walk="back" aria-label="Back"><i class="fas fa-chevron-down"></i></button><button type="button" data-walk="right" aria-label="Turn right"><i class="fas fa-rotate-right"></i></button></div></div><div class="off-plan-walk-actions"><button type="button" class="off-plan-walk-button is-primary" onclick="offPlanWalkaroundTour()"><i class="fas fa-route"></i>${escapeHtml(homesText('autoTour'))}</button><button type="button" class="off-plan-walk-button" onclick="offPlanWalkaroundReset()"><i class="fas fa-arrows-rotate"></i>${escapeHtml(homesText('resetView'))}</button></div></div>`;
    document.body.appendChild(dialog);
    const press = (direction, down) => (event) => { event.preventDefault(); walkaround.controller?.press(direction, down); };
    dialog.querySelectorAll('[data-walk]').forEach((button) => {
      const direction = button.dataset.walk;
      button.addEventListener('pointerdown', press(direction, true));
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((name) => button.addEventListener(name, press(direction, false)));
    });
    dialog.addEventListener('close', () => { walkaround.controller?.dispose(); walkaround.controller = null; });
    return dialog;
  }

  async function openOffPlanWalkaround(unitKey) {
    const project = state.activeProject;
    const item = (project?.extra_fields?.walkthroughs || []).find((entry) => clean(entry.unit_key) === clean(unitKey));
    if (!item) return;
    const dialog = walkaroundDialog();
    const title = document.getElementById('off-plan-walkaround-title');
    const status = document.getElementById('off-plan-walkaround-status');
    const canvasHost = document.getElementById('off-plan-walkaround-canvas');
    const caption = document.getElementById('off-plan-walkaround-caption');
    if (title) title.textContent = clean(item.label) || localizedUnitLabel(unitForKey(project, unitKey));
    if (status) { status.textContent = homesText('loadingViewer'); status.classList.remove('hidden'); }
    if (caption) caption.textContent = '';
    walkaround.controller?.dispose();
    walkaround.controller = null;
    if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
    try {
      await ensureWalkaroundRuntime();
      const layout = await loadWalkaroundLayout(item);
      if (!layout) throw new Error('Layout unavailable');
      const controller = window.MakaugWalkthrough.mount(canvasHost, layout, {
        onCaption: (text) => { if (caption) caption.textContent = text || ''; },
        onTourEnd: () => { if (caption) caption.textContent = ''; }
      });
      if (!controller) throw new Error('WebGL unavailable');
      walkaround.controller = controller;
      if (status) status.classList.add('hidden');
      controller.tour();
      controller.renderer?.domElement?.focus?.();
    } catch (_error) {
      if (status) { status.textContent = homesText('viewerUnavailable'); status.classList.remove('hidden'); }
    }
  }

  function closeOffPlanWalkaround() {
    const dialog = document.getElementById('off-plan-walkaround');
    if (dialog?.open) dialog.close();
  }

  function offPlanWalkaroundTour() { walkaround.controller?.tour(); }
  function offPlanWalkaroundReset() { walkaround.controller?.reset(); }

  function detailMarkup(project) {
    const units = project.unit_types || [];
    const firstPrice = units.map((unit) => number(unit.price_ugx)).find((value) => value && value > 0) || project.launch_price_ugx || '';
    const primaryPrice = primaryProjectPrice(project);
    const overseas = project.country_code !== 'UG';
    const fullyVerified = project.verification_status === 'verified';
    const sourceName = overseas ? 'makaug.com' : (clean(project.source_agent_name || project.source_display_name) || offPlanText('projectTeam'));
    // Every project video, not only the first: the approved walkthrough render
    // first, then the developer's own (construction updates, interviews).
    const projectVideos = [
      ...(clean(project.walkthrough_output_video_url) ? [{ url: project.walkthrough_output_video_url, kind: 'walkthrough' }] : []),
      ...(Array.isArray(project.videos) ? project.videos : [])
    ].filter((video, index, list) => clean(video?.url) && list.findIndex((other) => clean(other?.url) === clean(video.url)) === index);
    const soldLabel = project.units_sold == null || project.units_total == null ? offPlanText('toConfirm') : `${project.units_sold} / ${project.units_total}`;
    const translated = (field) => clean(project.extra_fields?.translations?.[offPlanLanguage()]?.[field]);
    const description = overseas ? localizedProjectField(project, 'description', project.description) : (project.slug === 'entebbe-victoria-palms' ? offPlanText('previewDescription') : (translated('description') || project.description || offPlanText('toConfirm')));
    const areaOverview = overseas ? localizedProjectField(project, 'area_overview', project.extra_fields?.area_overview) : ((offPlanLanguage() === 'en' || translated('area_overview')) && clean(project.extra_fields?.area_overview)
      ? (translated('area_overview') || clean(project.extra_fields.area_overview))
      : `${project.slug === 'entebbe-victoria-palms' ? offPlanDynamicText('areaOverview') : offPlanText('areaOverviewFallback')} ${offPlanExperienceText('areaServices')}`);
    const concierge = overseas ? `<section class="off-plan-panel"><p class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(overseasProjectText(project, 'managedBy'))}</p><h2 class="mt-1 text-xl font-black text-gray-950">${escapeHtml(overseasProjectText(project, 'conciergeTitle'))}</h2><p class="mt-2 text-sm leading-6 text-gray-600">${escapeHtml(overseasProjectText(project, 'conciergeBody'))}</p><div class="off-plan-concierge-steps mt-5">${(overseasProjectText(project, 'steps') || []).map((step, index) => `<div class="off-plan-concierge-step"><span class="text-xs font-black uppercase tracking-wide text-red-600">${String(index + 1).padStart(2, '0')}</span><strong class="block mt-1 text-sm text-gray-950">${escapeHtml(step)}</strong></div>`).join('')}</div><div class="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"><strong class="text-amber-950">${escapeHtml(overseasProjectText(project, 'financeTitle'))}</strong><p class="mt-1 text-sm leading-6 text-amber-900">${escapeHtml(overseasProjectText(project, 'financeBody'))}</p></div>${officialBuyerGuidanceMarkup(project)}</section>` : '';
    const floorPlanImages = (project.floor_plans || []).filter((plan) => {
      const url = clean(plan?.url);
      return /^data:image\/(?:jpeg|png|webp);/i.test(url) || /\.(?:jpe?g|png|webp)(?:[?#].*)?$/i.test(url);
    });
    const floorPlans = floorPlanImages.length ? `<section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(overseasText('floorPlans'))}</h2><div class="off-plan-floor-plan-grid mt-4">${floorPlanImages.map((plan) => `<figure><img src="${escapeHtml(plan.url)}" alt="${escapeHtml(plan.caption || overseasText('floorPlans'))}" loading="lazy"><figcaption>${escapeHtml(plan.caption || overseasText('floorPlans'))}</figcaption></figure>`).join('')}</div></section>` : '';
    return `${galleryMarkup(project)}
      <div class="off-plan-detail-grid mt-7">
        <main class="min-w-0 space-y-6">
          <div><div class="flex flex-wrap gap-2"><span class="off-plan-pill ${fullyVerified ? 'bg-green-100 text-green-800' : 'bg-blue-100 text-blue-900'}"><i class="fas fa-circle-check"></i>${escapeHtml(fullyVerified ? offPlanText('verifiedProject') : offPlanText('sourceDetails'))}</span><span class="off-plan-pill bg-amber-100 text-amber-900">${escapeHtml(localizedProjectType(projectDisplayType(project)))}</span></div><h1 class="mt-3 text-3xl md:text-5xl font-black text-gray-950 leading-tight">${escapeHtml(project.name)}</h1><p class="mt-2 text-gray-500"><i class="fas fa-location-dot mr-1 text-red-600"></i>${escapeHtml(projectLocation(project))}${project.developer_name ? ` · ${escapeHtml(project.developer_name)}` : ''}</p></div>
          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3"><div class="off-plan-stat"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('expectedCompletion'))}</span><strong class="block mt-1">${escapeHtml(formatDate(project.completion_date))}</strong></div><div class="off-plan-stat"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('construction'))}</span><strong class="block mt-1">${escapeHtml(number(project.construction_progress) == null ? offPlanText('toConfirm') : offPlanText('percentComplete', { count: project.construction_progress }))}</strong></div><div class="off-plan-stat"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('homesSold'))}</span><strong class="block mt-1">${escapeHtml(soldLabel)}</strong></div><div class="off-plan-stat"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('homesRemaining'))}</span><strong class="block mt-1">${escapeHtml(metricValue(project.units_available))}</strong></div></div>
          <section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(offPlanText('aboutDevelopment'))}</h2><p class="mt-3 text-sm md:text-base text-gray-700 leading-7 whitespace-pre-line">${escapeHtml(description)}</p></section>
          ${overseas ? overseasHighlightsMarkup(project) : projectAmenitiesMarkup(project)}
          ${agentCardMarkup(project)}
          ${concierge}
          <section class="off-plan-panel"><div class="flex items-end justify-between gap-3"><div><p class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(offPlanText('chooseHome'))}</p><h2 class="mt-1 text-xl font-black text-gray-950">${escapeHtml(offPlanText('unitTypesPrices'))}</h2></div><span class="text-xs text-gray-500">${escapeHtml(offPlanText('guidePrices').replace(/USD/g, clean(project.original_currency || 'USD').toUpperCase()))}</span></div><div class="mt-4">${unitTable(project)}</div>${floorPriceMarkup(project)}</section>
          ${floorPlans}
          ${homesWalkthroughMarkup(project)}
          <section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(offPlanText('projectProgress'))}</h2><div class="grid sm:grid-cols-2 gap-6 mt-5">${progressMarkup(offPlanText('constructionCompleted'), project.construction_progress)}${progressMarkup(offPlanText('homesSold'), project.sales_progress)}</div></section>
          ${constructionDiaryMarkup(project)}
          <section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(offPlanText('paymentPlan'))}</h2><div class="mt-4">${paymentPlanMarkup(project)}</div>${firstPrice && project.payment_plan_months ? calculatorMarkup(project, firstPrice) : ''}</section>
          ${keyFactsMarkup(project)}
          <section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(offPlanText('locationArea'))}</h2><p class="mt-2 text-sm text-gray-600">${escapeHtml(projectLocation(project))}. ${escapeHtml(project.extra_fields?.map_precision === 'area_centroid' ? offPlanText('widerArea') : offPlanText('confirmTravel'))}</p><p class="mt-3 text-sm leading-6 text-gray-700">${escapeHtml(areaOverview)}</p><div class="mt-4">${mapMarkup(project)}</div><div class="mt-6"><h3 class="font-black text-gray-950">${escapeHtml(offPlanExperienceText('familyServices'))}</h3><p class="mt-1 text-xs text-gray-500">${escapeHtml(offPlanText('nearbyLive'))}</p><div id="off-plan-nearby-places" class="mt-4 space-y-5"></div></div></section>
          ${projectVideos.length ? `<section class="off-plan-panel"><h2 class="text-xl font-black text-gray-950">${escapeHtml(offPlanText('projectVideo'))}</h2><div class="off-plan-video-grid mt-4">${projectVideos.map(projectVideoMarkup).join('')}</div></section>` : ''}
          <section class="off-plan-risk-warning"><strong><i class="fas fa-triangle-exclamation mr-1"></i>${escapeHtml(offPlanText('disclaimerTitle'))}</strong><p class="mt-2">${escapeHtml(offPlanText('disclaimerBody'))}</p></section>
        </main>
        <aside class="off-plan-sticky-enquiry space-y-4"><div class="off-plan-panel shadow-[0_20px_60px_rgba(18,75,39,.12)]"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('pricesFrom'))}</span><strong class="block text-2xl text-gray-950 mt-1">${escapeHtml(formatMoney(primaryPrice.amount, primaryPrice.currency))}</strong>${overseas && firstPrice ? `<span class="block mt-1 text-xs text-gray-500">${escapeHtml(formatUgx(firstPrice))} · ${escapeHtml(overseasProjectText(project, 'indicativeFx'))}</span>` : ''}<p class="text-xs text-gray-500 mt-2">${escapeHtml(offPlanText('confirmPrice'))}</p><button type="button" onclick="openOffPlanContactModal('${escapeHtml(project.id)}','project_interest')" class="mt-5 w-full rounded-xl bg-green-700 hover:bg-green-600 text-white px-4 py-3 font-black"><i class="fab fa-whatsapp mr-2"></i>${escapeHtml(overseas ? overseasProjectText(project, 'contactMakaug') : offPlanText('enquireThis', { name: sourceName }))}</button><a href="/api/off-plan/${encodeURIComponent(project.slug)}/brochure.pdf?lang=${encodeURIComponent(offPlanLanguage())}${overseas ? `&country=${encodeURIComponent(project.country_code)}` : ''}" class="mt-2 flex items-center justify-center gap-2 w-full rounded-xl border border-green-200 text-green-800 px-4 py-3 font-black" download><i class="fas fa-file-pdf"></i>${escapeHtml(offPlanBrochureLabel())}</a></div><div class="off-plan-panel"><p class="text-xs font-black uppercase tracking-wide text-gray-500">${escapeHtml(offPlanText('shareProject'))}</p><div class="off-plan-share-row mt-3"><button onclick="shareOffPlan('native')" class="off-plan-share-button" aria-label="${escapeHtml(offPlanText('shareProject'))}"><i class="fas fa-share-nodes"></i><span>${escapeHtml(offPlanDynamicText('share'))}</span></button><button onclick="shareOffPlan('whatsapp')" class="off-plan-share-button is-whatsapp" aria-label="WhatsApp"><i class="fab fa-whatsapp"></i><span>WhatsApp</span></button><button onclick="shareOffPlan('x')" class="off-plan-share-button is-x" aria-label="Share on X"><span aria-hidden="true">𝕏</span></button></div></div>${documentsMarkup(project)}</aside>
      </div>`;
  }

  const nearbyGroupDefinitions = [
    { key: 'schools', types: ['school'], icon: 'fa-school' },
    { key: 'healthcare', types: ['hospital'], icon: 'fa-hospital' },
    { key: 'universities', types: ['university'], icon: 'fa-graduation-cap' },
    { key: 'shopping', types: ['shopping_mall', 'supermarket'], icon: 'fa-basket-shopping' },
    { key: 'dining', types: ['restaurant'], icon: 'fa-utensils' },
    { key: 'recreation', types: ['park', 'tourist_attraction'], icon: 'fa-tree' },
    { key: 'transport', types: ['airport'], icon: 'fa-plane' }
  ];

  function nearbyGroupKeyForPlace(place = {}) {
    const source = `${place.category || ''} ${(place.types || []).join(' ')}`.toLowerCase();
    if (/school|child|nursery|kindergarten/.test(source)) return 'schools';
    if (/hospital|clinic|health|medical/.test(source)) return 'healthcare';
    if (/university|college|tertiary/.test(source)) return 'universities';
    if (/market|shop|mall|supermarket|retail/.test(source)) return 'shopping';
    if (/dining|restaurant|food|cafe/.test(source)) return 'dining';
    if (/park|recreation|tourist|garden|wildlife|family/.test(source)) return 'recreation';
    if (/airport|transport|bus|ferry/.test(source)) return 'transport';
    return 'recreation';
  }

  function renderNearbyGroups(groups, project) {
    const target = document.getElementById('off-plan-nearby-places');
    if (!target) return;
    const populated = groups.filter((group) => Array.isArray(group.places) && group.places.length);
    if (!populated.length) { target.innerHTML = `<p class="text-sm text-gray-500">${escapeHtml(offPlanText('areaOverviewFallback'))}</p>`; return; }
    target.innerHTML = populated.map((group) => `<section class="off-plan-nearby-group"><h4><i class="fas ${escapeHtml(group.icon)}" aria-hidden="true"></i><span>${escapeHtml(offPlanExperienceText(group.key))}</span></h4><div class="off-plan-nearby-grid">${group.places.map((place) => {
      const mapsUrl = place.place_id ? `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(place.place_id)}&query=${encodeURIComponent(place.name || '')}` : (place.source_url || googleMapsLink(project));
      const note = place.vicinity || place.note || offPlanText('confirmTravel');
      const distance = formatDistanceLabel(distanceFromProject(place, project));
      return `<a class="off-plan-nearby-card" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(place.name || offPlanText('nearbyEssentials'))}</strong><span class="off-plan-distance"><i class="fas fa-route" aria-hidden="true"></i>${escapeHtml(distance)}</span><span>${escapeHtml(offPlanLanguage() === 'en' ? note : offPlanText('confirmTravel'))}</span>${place.source_url ? `<small>${escapeHtml(offPlanText('officialDetails'))}<i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></small>` : ''}</a>`;
    }).join('')}</div></section>`).join('');
  }

  function renderStoredNearbyPlaces(project) {
    const places = Array.isArray(project.nearby_places) ? project.nearby_places : [];
    renderNearbyGroups(nearbyGroupDefinitions.map((definition) => ({ ...definition, places: places.filter((place) => nearbyGroupKeyForPlace(place) === definition.key).slice(0, 4) })), project);
  }

  function renderLiveNearbyPlaces(groups, project) {
    if (!Array.isArray(groups) || !groups.some((group) => group.places?.length)) { renderStoredNearbyPlaces(project); return; }
    const stored = Array.isArray(project.nearby_places) ? project.nearby_places : [];
    const merged = nearbyGroupDefinitions.map((definition) => {
      const live = groups.find((group) => group.key === definition.key)?.places || [];
      const official = stored.filter((place) => nearbyGroupKeyForPlace(place) === definition.key);
      const places = [...official, ...live].reduce((rows, place) => {
        const key = clean(place.name).toLowerCase();
        const match = rows.find((item) => (item.place_id && item.place_id === place.place_id) || clean(item.name).toLowerCase() === key);
        if (!match) rows.push({ ...place });
        else if (!coordinatesForPlace(match) && coordinatesForPlace(place)) Object.assign(match, { geometry: place.geometry, latitude: place.latitude, longitude: place.longitude, place_id: place.place_id || match.place_id, vicinity: place.vicinity || match.vicinity });
        return rows;
      }, []).slice(0, 4);
      return { ...definition, places };
    });
    renderNearbyGroups(merged, project);
  }

  async function renderOffPlanDetailMap(project) {
    const container = document.getElementById('off-plan-detail-map');
    const lat = number(project.latitude); const lng = number(project.longitude);
    if (!container || lat == null || lng == null) { renderStoredNearbyPlaces(project); return; }
    try {
      const ready = await ensureOffPlanMaps();
      if (!ready || !document.body.contains(container)) throw new Error('Map unavailable');
      if (state.detailMap?.remove) { try { state.detailMap.remove(); } catch (_error) { /* already gone */ } }
      container.innerHTML = '';
      const position = [lat, lng];
      const map = window.L.map(container, { scrollWheelZoom: false }).setView(position, project.extra_fields?.map_precision === 'area_centroid' ? 13 : 16);
      offPlanTileLayer().addTo(map);
      const sourceId = clean(project.source_agent_public_path || project.source_agent_profile_id || project.source_agent_id);
      const mapPrice = primaryProjectPrice(project);
      const popupContent = `<div class="off-plan-map-popup" data-map-marker-popup="listing"><span class="off-plan-map-popup-label">${escapeHtml(offPlanExperienceText('offPlanProjectLabel'))}</span><a class="off-plan-map-popup-title" href="${escapeHtml(projectPublicPath(project))}">${escapeHtml(project.name)}</a><span>${escapeHtml(projectLocation(project))}</span><strong>${escapeHtml(formatMoney(mapPrice.amount, mapPrice.currency))}</strong>${sourceId && project.extra_fields?.contact_mode !== 'makaug_managed' ? `<a class="off-plan-map-popup-contact" href="${escapeHtml(agentProfileHref(sourceId))}">${escapeHtml(project.source_agent_name || project.source_display_name || offPlanText('projectContact'))}</a>` : `<span class="off-plan-map-popup-contact">${escapeHtml(overseasText('managedBy'))}</span>`}<a class="off-plan-map-popup-button" href="${escapeHtml(projectPublicPath(project))}">${escapeHtml(offPlanExperienceText('viewProject'))}</a></div>`;
      const marker = window.L.marker(position, { title: project.name }).addTo(map).bindPopup(popupContent, { maxWidth: 260 });
      marker.on('mouseover', () => marker.openPopup());
      state.detailMap = map;
      window.setTimeout(() => { try { map.invalidateSize(); } catch (_error) { /* map removed */ } }, 150);
      // Nearby places come from the project's stored list (Google Places is no longer used).
      renderStoredNearbyPlaces(project);
    } catch (_error) {
      container.innerHTML = `<div class="h-full grid place-items-center px-6 text-center text-sm text-gray-600"><span><i class="fas fa-map-location-dot text-3xl text-red-600 block mb-2"></i>${escapeHtml(offPlanText('mapUnavailable'))}</span></div>`;
      renderStoredNearbyPlaces(project);
    }
  }

  function mortgageProviderMarkup(provider, principal, requestedYears) {
    const rate = number(provider.residentialRate ?? provider.residential_rate);
    const deposits = provider.minDepositPct || {};
    const years = provider.maxYears || {};
    const deposit = number(deposits.residential ?? provider.min_deposit_residential);
    const term = number(years.residential ?? provider.max_years_residential);
    const name = provider.name || provider.provider_name || offPlanExperienceText('mortgageTitle');
    const logo = provider.logoUrl || provider.logo_url;
    const estimateYears = Math.min(number(requestedYears) || 20, term || number(requestedYears) || 20);
    const estimate = mortgageEstimate(principal, rate, estimateYears, provider.arrangementFeePct ?? provider.arrangement_fee_pct);
    const sourceNote = offPlanLanguage() === 'en' ? (provider.sourceNote || provider.source_note || offPlanExperienceText('lenderConfirm')) : offPlanExperienceText('lenderConfirm');
    return `<article class="off-plan-mortgage-card rounded-2xl border border-gray-200 bg-gray-50 p-4"><div class="off-plan-bank-heading">${logo ? `<img src="${escapeHtml(logo)}" alt="${escapeHtml(name)} logo" loading="lazy">` : ''}<strong>${escapeHtml(name)}</strong></div><dl class="mt-3 grid grid-cols-2 gap-3 text-xs"><div><dt class="text-gray-500">${escapeHtml(offPlanText('rate'))}</dt><dd class="mt-1 font-black text-gray-950">${rate == null ? escapeHtml(offPlanText('quoteRequired')) : `${rate}%`}</dd></div><div><dt class="text-gray-500">${escapeHtml(offPlanText('minDeposit'))}</dt><dd class="mt-1 font-black text-gray-950">${deposit == null ? escapeHtml(offPlanText('quoteRequired')) : `${deposit}%`}</dd></div><div><dt class="text-gray-500">${escapeHtml(offPlanText('term'))}</dt><dd class="mt-1 font-black text-gray-950">${term == null ? escapeHtml(offPlanText('quoteRequired')) : escapeHtml(offPlanText('years', { count: term }))}</dd></div></dl>${estimate ? `<section class="off-plan-mortgage-estimate"><h4>${escapeHtml(offPlanExperienceText('mortgageEstimate'))}</h4><dl><div><dt>${escapeHtml(offPlanExperienceText('monthlyRepayment'))}</dt><dd>${escapeHtml(formatUgx(estimate.monthly))}</dd></div><div><dt>${escapeHtml(offPlanExperienceText('totalInterest'))}</dt><dd>${escapeHtml(formatUgx(estimate.interest))}</dd></div><div><dt>${escapeHtml(offPlanExperienceText('arrangementFee'))}</dt><dd>${escapeHtml(formatUgx(estimate.arrangementFee))}</dd></div><div><dt>${escapeHtml(offPlanExperienceText('totalRepayment'))}</dt><dd>${escapeHtml(formatUgx(estimate.total))}</dd></div></dl>${number(requestedYears) > estimateYears ? `<p>${escapeHtml(offPlanExperienceText('termCapped').replace('{count}', estimateYears))}</p>` : ''}</section>` : ''}<p class="mt-3 text-[11px] leading-5 text-gray-500">${escapeHtml(sourceNote)}</p>${provider.sourceUrl || provider.source_url ? `<a class="mt-3 inline-flex items-center gap-1 text-xs font-black text-green-800 underline" href="${escapeHtml(provider.sourceUrl || provider.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(offPlanText('officialDetails'))}<i class="fas fa-arrow-up-right-from-square"></i></a>` : ''}</article>`;
  }

  function mortgageCalculationInputs() {
    return {
      principal: number(document.getElementById('off-plan-mortgage-amount')?.value),
      years: number(document.getElementById('off-plan-mortgage-years')?.value) || 20
    };
  }

  function renderOffPlanMortgageProviders() {
    const target = document.getElementById('off-plan-mortgage-results');
    if (!target) return;
    const preferred = state.activeProject?.extra_fields?.mortgage_provider_keys || ['stanbic', 'dfcu', 'kcb'];
    const providers = state.mortgageProviders.filter((provider) => preferred.includes(provider.key || provider.provider_key));
    const selected = (providers.length ? providers : state.mortgageProviders).slice(0, 3);
    const inputs = mortgageCalculationInputs();
    target.innerHTML = selected.length ? selected.map((provider) => mortgageProviderMarkup(provider, inputs.principal, inputs.years)).join('') : `<p class="md:col-span-3 text-sm text-gray-500">${escapeHtml(offPlanText('quoteRequired'))}</p>`;
  }

  function recalculateOffPlanMortgages() {
    if (!state.mortgageLoaded) { loadOffPlanMortgageProviders(); return; }
    renderOffPlanMortgageProviders();
  }

  async function loadOffPlanMortgageProviders() {
    const target = document.getElementById('off-plan-mortgage-results');
    if (!target) return;
    target.innerHTML = `<p class="md:col-span-3 text-sm text-gray-500">${escapeHtml(offPlanText('loadingProjects'))}</p>`;
    try {
      if (!state.mortgageLoaded) {
        const payload = await request('/api/mortgage-rates');
        state.mortgageProviders = payload.data?.providers || payload.providers || [];
        state.mortgageLoaded = true;
      }
      renderOffPlanMortgageProviders();
    } catch (error) { target.innerHTML = `<p class="md:col-span-3 rounded-xl bg-red-50 p-3 text-sm text-red-900">${escapeHtml(error.message)}</p>`; }
  }

  function toggleOffPlanMortgage() {
    const panel = document.getElementById('off-plan-mortgage-panel');
    const button = document.getElementById('off-plan-mortgage-toggle');
    if (!panel) return;
    const open = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !open);
    button?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) loadOffPlanMortgageProviders();
  }

  function changeOffPlanCalculatorCurrency(currency) {
    const code = clean(currency).toUpperCase() || 'UGX';
    const price = document.getElementById('off-plan-calc-price');
    const reservation = document.getElementById('off-plan-calc-reservation');
    const originalCurrency = clean(state.activeProject?.unit_types?.find((unit) => unit.price_original)?.price_original_currency || 'USD').toUpperCase();
    [price, reservation].forEach((input) => {
      if (!input) return;
      input.value = code === 'UGX' ? (input.dataset.ugxValue || '') : code === originalCurrency ? (input.dataset.originalValue || '') : '';
      input.placeholder = code === 'UGX' || code === originalCurrency ? '' : `${offPlanText('homePrice')} (${code})`;
    });
  }

  // Back from the 3D tour, the visitor returns to the homes section they left
  // from. The tour link leaves a note for this tab; it is used once, for the
  // same project, within half an hour. A page the browser kept whole (restored
  // exactly as it was) has no use for the note, so it is dropped.
  const TOUR_RETURN_KEY = 'makaugOffPlanTourReturn';
  function noteOffPlanTourVisit(slug) {
    try { window.sessionStorage.setItem(TOUR_RETURN_KEY, JSON.stringify({ slug: clean(slug), at: Date.now() })); } catch (error) { /* no session storage: the page simply opens at the top */ }
  }
  function returnFromOffPlanTour(project) {
    let note = null;
    try { note = JSON.parse(window.sessionStorage.getItem(TOUR_RETURN_KEY) || 'null'); window.sessionStorage.removeItem(TOUR_RETURN_KEY); } catch (error) { note = null; }
    if (!note || note.slug !== clean(project?.slug) || !(Date.now() - Number(note.at) < 30 * 60 * 1000)) return;
    const toHomes = () => {
      const section = document.getElementById('off-plan-walk-section');
      if (section) window.scrollTo({ top: Math.max(0, section.getBoundingClientRect().top + window.scrollY - 88) });
    };
    window.requestAnimationFrame(toHomes);
    window.setTimeout(toHomes, 700); // once more, after the pictures above have taken their place
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pageshow', (event) => { if (event.persisted) { try { window.sessionStorage.removeItem(TOUR_RETURN_KEY); } catch (error) { /* nothing to drop */ } } });
  }

  function hydrateOffPlanDetail(project) {
    renderOffPlanDetailMap(project);
    hydrateOffPlanExperience(project);
    returnFromOffPlanTour(project);
  }

  async function openOffPlanDetail(slug, options = {}) {
    const list = document.getElementById('off-plan-list-view'); const detail = document.getElementById('off-plan-detail-view'); const content = document.getElementById('off-plan-detail-content');
    if (!detail || !content) return;
    if (list) list.classList.add('hidden'); detail.classList.remove('hidden');
    content.innerHTML = '<div class="off-plan-skeleton"></div>';
    const detailPath = state.countryCode === 'UG' ? `/off-plan/${encodeURIComponent(slug)}` : `/off-plan/overseas/${encodeURIComponent(state.countrySlug)}/${encodeURIComponent(slug)}`;
    if (options.history !== false) history.pushState({ page: 'off-plan', slug, country: state.countryCode }, '', detailPath);
    try {
      const data = await request(`/api/off-plan/${encodeURIComponent(slug)}${publicApiSuffix()}`);
      state.activeProject = data.development;
      window.__offPlanActiveProject = data.development;
      track('off_plan_project_view', { slug: state.activeProject.slug, project_id: state.activeProject.id });
      content.innerHTML = detailMarkup(state.activeProject);
      hydrateOffPlanDetail(state.activeProject);
      document.title = `${state.activeProject.name} | Off Plan | makaug.com`;
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (error) {
      content.innerHTML = `<div class="rounded-2xl bg-red-50 border border-red-100 p-6 text-red-900"><h1 class="font-black text-xl">Project not available</h1><p class="text-sm mt-2">${escapeHtml(error.message)}</p><button onclick="returnToOffPlanList()" class="mt-4 underline font-black">View off-plan projects</button></div>`;
    }
  }

  function returnToOffPlanList(options = {}) {
    document.getElementById('off-plan-list-view')?.classList.remove('hidden');
    document.getElementById('off-plan-detail-view')?.classList.add('hidden');
    state.activeProject = null;
    const listPath = state.countryCode === 'UG' ? '/off-plan' : `/off-plan/overseas/${encodeURIComponent(state.countrySlug)}`;
    document.title = state.countryCode === 'UG' ? 'Off Plan Property in Uganda | makaug.com' : `New off-plan projects in ${state.activeMarket?.country_name || state.countryCode} | makaug.com`;
    if (options.history !== false) history.pushState({ page: 'off-plan', country: state.countryCode }, '', listPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (state.loaded) renderList();
    else if (!state.loading) loadProjects();
  }

  function selectOffPlanUnit(index) {
    const unitIndex = Number(index);
    const unit = state.activeProject?.unit_types?.[unitIndex];
    const input = document.getElementById('off-plan-calc-price');
    const unitSelect = document.getElementById('off-plan-calc-unit');
    const currency = clean(document.getElementById('off-plan-calc-currency')?.value || 'UGX').toUpperCase();
    if (unitSelect && Number.isInteger(unitIndex)) unitSelect.value = String(unitIndex);
    if (input && unit) {
      input.dataset.ugxValue = unit.price_ugx || '';
      input.dataset.originalValue = unit.price_original || '';
      input.value = currency === 'UGX' ? (unit.price_ugx || '') : currency === clean(unit.price_original_currency).toUpperCase() ? (unit.price_original || '') : '';
    }
    const mortgageAmount = document.getElementById('off-plan-mortgage-amount');
    if (mortgageAmount && number(unit?.price_ugx) != null) {
      mortgageAmount.value = unit.price_ugx;
      if (state.mortgageLoaded) renderOffPlanMortgageProviders();
    }
    document.getElementById('off-plan-calc-price')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function openOffPlanCustomPaymentBuilder() {
    const builder = document.getElementById('off-plan-custom-payment-builder');
    builder?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => document.getElementById('off-plan-calc-unit')?.focus() || document.getElementById('off-plan-calc-deposit')?.focus(), 350);
  }

  async function calculateOffPlanPayments() {
    const result = document.getElementById('off-plan-calculator-result');
    if (!result) return;
    result.innerHTML = `<p class="text-sm text-gray-500">${escapeHtml(offPlanText('calculating'))}</p>`;
    try {
      const currency = clean(document.getElementById('off-plan-calc-currency')?.value || 'UGX').toUpperCase();
      const data = await request('/api/off-plan/calculate', { method: 'POST', body: { price: document.getElementById('off-plan-calc-price')?.value, deposit_percent: document.getElementById('off-plan-calc-deposit')?.value, reservationFee: document.getElementById('off-plan-calc-reservation')?.value, months: document.getElementById('off-plan-calc-months')?.value, currency } });
      const schedule = data.schedule;
      track('off_plan_payment_calculated', { project_id: state.activeProject?.id || null, months: schedule.months, currency: schedule.currency, price: schedule.price });
      result.innerHTML = `<div class="grid sm:grid-cols-3 gap-3"><div class="rounded-xl bg-white border border-green-100 p-3"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('upfront'))}</span><strong class="block">${escapeHtml(formatMoney(schedule.upfront_amount, schedule.currency))}</strong></div><div class="rounded-xl bg-white border border-green-100 p-3"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('monthlyFrom'))}</span><strong class="block">${escapeHtml(formatMoney(schedule.monthly_amount, schedule.currency))}</strong></div><div class="rounded-xl bg-white border border-green-100 p-3"><span class="text-xs text-gray-500">${escapeHtml(offPlanText('finalDate'))}</span><strong class="block">${escapeHtml(schedule.instalments.at(-1)?.due_date || '—')}</strong></div></div><details class="mt-3 rounded-xl bg-white border border-green-100 p-3"><summary class="cursor-pointer font-black text-sm">${escapeHtml(offPlanText('viewPayments', { count: schedule.months }))}</summary><div class="mt-3 max-h-64 overflow-auto divide-y">${schedule.instalments.map((item) => `<div class="py-2 flex justify-between gap-4 text-xs"><span>${escapeHtml(item.due_date)}</span><strong>${escapeHtml(formatMoney(item.amount, schedule.currency))}</strong></div>`).join('')}</div></details><p class="mt-3 text-xs text-gray-500">${escapeHtml(offPlanText('calcDisclaimer'))}</p>`;
      if (schedule.currency === 'UGX') {
        const mortgageAmount = document.getElementById('off-plan-mortgage-amount');
        if (mortgageAmount) mortgageAmount.value = Math.max(0, number(schedule.price) - number(schedule.upfront_amount));
        if (state.mortgageLoaded) renderOffPlanMortgageProviders();
      }
    } catch (error) { result.innerHTML = `<p class="rounded-xl bg-red-50 p-3 text-sm text-red-900">${escapeHtml(error.message)}</p>`; }
  }

  function openOffPlanContactModal(developmentId = '', mode = 'listing_request') {
    state.contactDevelopmentId = developmentId || null; state.contactMode = mode || 'listing_request';
    const modal = document.getElementById('off-plan-contact-modal');
    const title = document.getElementById('off-plan-contact-title');
    if (title) title.textContent = state.contactMode === 'project_interest'
      ? offPlanText('enquireProject', { name: state.activeProject?.name || 'this project' })
      : offPlanText('listProject');
    document.getElementById('off-plan-listing-readiness')?.classList.toggle('hidden', state.contactMode !== 'listing_request');
    document.getElementById('off-plan-contact-details-wrap')?.classList.toggle('hidden', state.contactMode !== 'listing_request');
    document.getElementById('off-plan-contact-truth-wrap')?.classList.toggle('hidden', state.contactMode !== 'listing_request');
    document.getElementById('off-plan-contact-project-note')?.classList.toggle('hidden', state.contactMode !== 'project_interest');
    const truth = document.getElementById('off-plan-contact-truth');
    if (truth) { truth.required = state.contactMode === 'listing_request'; truth.checked = false; }
    const projectNote = document.getElementById('off-plan-contact-project-note');
    if (projectNote) projectNote.textContent = offPlanText('contactKaziNote', { name: clean(state.activeProject?.source_agent_name || state.activeProject?.source_display_name) || offPlanText('projectTeam') });
    if (modal) { modal.hidden = false; document.body.style.overflow = 'hidden'; }
    selectOffPlanContactChannel('whatsapp');
    track('off_plan_contact_opened', { mode: state.contactMode, development_id: state.contactDevelopmentId });
  }
  function closeOffPlanContactModal() { const modal = document.getElementById('off-plan-contact-modal'); if (modal) modal.hidden = true; document.body.style.overflow = ''; }
  function selectOffPlanContactChannel(channel) {
    const safe = ['whatsapp','email','call'].includes(channel) ? channel : 'whatsapp';
    const input = document.getElementById('off-plan-contact-channel'); if (input) input.value = safe;
    const phoneInput = document.getElementById('off-plan-contact-phone');
    const emailInput = document.getElementById('off-plan-contact-email');
    const callbackInput = document.getElementById('off-plan-contact-callback');
    if (phoneInput) phoneInput.required = safe === 'whatsapp' || safe === 'call';
    if (emailInput) emailInput.required = safe === 'email';
    if (callbackInput) callbackInput.required = safe === 'call';
    document.querySelectorAll('[data-off-plan-channel]').forEach((button) => button.setAttribute('aria-pressed', button.dataset.offPlanChannel === safe ? 'true' : 'false'));
    document.getElementById('off-plan-callback-wrap')?.classList.toggle('hidden', safe !== 'call');
    const button = document.getElementById('off-plan-contact-submit'); if (button) button.textContent = safe === 'whatsapp' ? offPlanText('submitWhatsApp') : safe === 'email' ? offPlanText('submitEmail') : offPlanText('submitCall');
  }

  async function submitOffPlanContact(event) {
    event.preventDefault();
    const channel = clean(document.getElementById('off-plan-contact-channel')?.value);
    const status = document.getElementById('off-plan-contact-status'); const button = document.getElementById('off-plan-contact-submit');
    if (status) status.className = 'hidden'; if (button) button.disabled = true;
    try {
      const suppliedDetails = clean(document.getElementById('off-plan-contact-details')?.value);
      const data = await request('/api/off-plan/enquiries', { method: 'POST', body: { development_id: state.contactDevelopmentId, enquiry_type: state.contactMode, preferred_contact_channel: channel, name: clean(document.getElementById('off-plan-contact-name')?.value), phone: clean(document.getElementById('off-plan-contact-phone')?.value), email: clean(document.getElementById('off-plan-contact-email')?.value), requested_callback_at: channel === 'call' ? clean(document.getElementById('off-plan-contact-callback')?.value) : null, message: state.contactMode === 'project_interest' ? `I would like to enquire about ${state.activeProject?.name || 'this off-plan project'}.` : `I would like to enquire about listing a new off-plan project.${suppliedDetails ? ` Project details supplied: ${suppliedDetails}` : ''}`, source_path: location.pathname, metadata: { truth_confirmed: state.contactMode === 'listing_request' ? Boolean(document.getElementById('off-plan-contact-truth')?.checked) : null, supplied_project_details: suppliedDetails || null, project_contact_name: state.activeProject?.extra_fields?.contact_mode === 'makaug_managed' ? 'makaug.com overseas team' : (state.activeProject?.source_agent_name || null), country_code: state.activeProject?.country_code || state.countryCode } } });
      if (status) { status.className = 'text-sm rounded-xl p-3 bg-green-50 text-green-900'; status.textContent = data.message; }
      if (channel === 'whatsapp' && data.whatsapp_url) window.open(data.whatsapp_url, '_blank', 'noopener,noreferrer');
      track('off_plan_enquiry_submitted', { channel, mode: state.contactMode, development_id: state.contactDevelopmentId });
      document.getElementById('off-plan-contact-form')?.reset(); selectOffPlanContactChannel(channel);
    } catch (error) { if (status) { status.className = 'text-sm rounded-xl p-3 bg-red-50 text-red-900'; status.textContent = error.message; } }
    finally { if (button) button.disabled = false; }
  }

  function shareOffPlan(channel) {
    const project = state.activeProject; if (!project) return;
    const url = `${location.origin}${projectPublicPath(project)}`; const text = `${project.name} — off-plan in ${projectLocation(project)} on makaug.com`;
    track('off_plan_project_shared', { channel, project_id: project.id });
    if (channel === 'native' && navigator.share) { navigator.share({ title: project.name, text, url }).catch(() => {}); return; }
    const target = channel === 'whatsapp' ? `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}` : `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    window.open(target, '_blank', 'noopener,noreferrer');
  }
  function openOffPlanGallery() {
    const dialog = document.getElementById('off-plan-gallery-dialog');
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    document.body.style.overflow = 'hidden';
  }
  function closeOffPlanGallery() {
    const dialog = document.getElementById('off-plan-gallery-dialog');
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    document.body.style.overflow = '';
  }

  // What a developer sent on WhatsApp for a project already on makaug: photos,
  // videos and a note, waiting for staff to put them on the page. Accepting
  // means adding the media to Images / Construction updates and saving; the
  // entry is then marked handled so the queue stays short.
  function developerUpdatesMarkup(project, role) {
    const updates = Array.isArray(project.extra_fields?.project_updates) ? project.extra_fields.project_updates.filter((item) => item && typeof item === 'object') : [];
    if (!updates.length) return '';
    const pending = updates.filter((item) => clean(item.status) !== 'handled');
    const rows = updates.slice().reverse().slice(0, 12).map((item) => {
      const media = Array.isArray(item.media) ? item.media.filter((entry) => /^https:\/\//i.test(clean(entry?.url))) : [];
      const when = item.received_at ? new Date(item.received_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      const handled = clean(item.status) === 'handled';
      return `<li class="rounded-lg border ${handled ? 'border-gray-200 bg-white text-gray-500' : 'border-amber-200 bg-amber-50'} px-3 py-2"><div class="flex flex-wrap items-center justify-between gap-2"><strong>${escapeHtml(clean(item.from) || 'Developer')}</strong><span>${escapeHtml(when)}${handled ? ' · handled' : ''}</span></div>${clean(item.caption) ? `<p class="mt-1 whitespace-pre-wrap">${escapeHtml(item.caption)}</p>` : ''}${media.length ? `<div class="mt-2 flex flex-wrap gap-2">${media.map((entry, index) => entry.kind === 'image' ? `<a href="${escapeHtml(entry.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(entry.url)}" alt="" class="h-16 w-16 rounded object-cover border"></a>` : `<a href="${escapeHtml(entry.url)}" target="_blank" rel="noopener" class="rounded border px-2 py-1 bg-white font-bold">${escapeHtml(entry.kind === 'video' ? 'Video' : 'File')} ${index + 1}</a>`).join('')}</div>` : ''}${!handled && item.id ? `<button type="button" onclick="markOffPlanProjectUpdate('${escapeHtml(project.id)}','${role}','${escapeHtml(item.id)}')" class="mt-2 rounded-lg border border-green-200 text-green-800 px-3 py-1 font-black">Mark handled</button>` : ''}</li>`;
    }).join('');
    return `<div class="mt-3 rounded-xl border border-amber-100 bg-white px-4 py-3 text-xs text-gray-900"><strong>Developer updates${pending.length ? ` · ${pending.length} waiting` : ''}</strong><p class="mt-1 text-gray-600">Sent on WhatsApp for this project. To put one on the page: copy the photo links into Images or the note and photos into a construction update (Extra fields JSON), save, then mark it handled.</p><ul class="mt-2 space-y-2">${rows}</ul></div>`;
  }

  async function markOffPlanProjectUpdate(id, role, updateId) {
    try {
      const base = `/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(id)}`;
      const current = await request(base, { headers: managementHeaders(role) });
      const project = current.development || {};
      const updates = (Array.isArray(project.extra_fields?.project_updates) ? project.extra_fields.project_updates : [])
        .map((item) => (item && item.id === updateId ? { ...item, status: 'handled', handled_at: new Date().toISOString() } : item));
      await request(base, { method: 'PATCH', headers: managementHeaders(role), body: { extra_fields: { ...(project.extra_fields || {}), project_updates: updates } } });
      await loadOffPlanManagement(role);
    } catch (error) { alert(error.message); }
  }

  function managementProjectCard(project, role) {
    const blockers = project.publication_blockers || [];
    const sourcedPreviewBlockers = project.sourced_preview_blockers || [];
    const canPublishSourcedPreview = project.status !== 'published'
      && project.country_code !== 'UG'
      && blockers.length > 0
      && sourcedPreviewBlockers.length === 0;
    const countryName = clean(project.extra_fields?.country_name) || (project.country_code === 'UG' ? 'Uganda' : project.country_code);
    const walkthroughLabels = { brief_ready: 'Brief ready · awaiting render', render_requested: 'Render requested', draft_ready: 'Draft video ready · approval needed', approved: 'Approved video ready', failed: 'Render failed', cancelled: 'Cancelled' };
    const walkthroughStatus = project.walkthrough_status ? (walkthroughLabels[project.walkthrough_status] || project.walkthrough_status.replace(/_/g, ' ')) : 'No walkthrough brief';
    const walkthroughControl = project.walkthrough_output_video_url
      ? `<button onclick="manageOffPlanWalkthrough('${escapeHtml(project.id)}','${escapeHtml(project.walkthrough_job_id || '')}','${role}','${escapeHtml(project.walkthrough_status || '')}','${escapeHtml(project.walkthrough_output_video_url)}')" class="rounded-lg border border-purple-200 text-purple-800 px-3 py-2 text-xs font-black"><i class="fas fa-play mr-1"></i>${project.walkthrough_status === 'approved' ? 'Play walkthrough' : 'Review draft'}</button>`
      : `<button onclick="manageOffPlanWalkthrough('${escapeHtml(project.id)}','${escapeHtml(project.walkthrough_job_id || '')}','${role}','${escapeHtml(project.walkthrough_status || '')}','')" class="rounded-lg border border-purple-200 text-purple-800 px-3 py-2 text-xs font-black"><i class="fas fa-person-walking-arrow-right mr-1"></i>${project.walkthrough_job_id ? 'Add rendered video' : 'Create walkthrough brief'}</button>`;
    const liveControl = project.status === 'published' ? `<a href="${projectPublicPath(project)}" target="_blank" rel="noopener" class="rounded-lg border border-green-200 text-green-800 px-3 py-2 text-xs font-black"><i class="fas fa-up-right-from-square mr-1"></i>View live</a>` : '';
    const deleteControl = project.status === 'archived' ? `<button onclick="deleteOffPlanProject('${escapeHtml(project.id)}','${role}','${escapeHtml(project.name)}')" class="rounded-lg border border-red-300 text-red-700 px-4 py-2 text-xs font-black"><i class="fas fa-trash-can mr-1"></i>Delete permanently</button>` : '';
    return `<details class="off-plan-dashboard-card" data-off-plan-managed-id="${escapeHtml(project.id)}"><summary class="flex items-center justify-between gap-4"><div class="min-w-0"><div class="flex flex-wrap gap-2"><span class="off-plan-pill ${project.status === 'published' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}">${escapeHtml(project.status.replace(/_/g,' '))}</span><span class="off-plan-pill bg-gray-100 text-gray-700">${escapeHtml(project.verification_status.replace(/_/g,' '))}</span><span class="off-plan-pill bg-blue-50 text-blue-800">${escapeHtml(countryName)}${project.country_code === 'UG' ? '' : ' · overseas'}</span></div><h4 class="mt-2 text-lg font-black text-gray-950">${escapeHtml(project.name)}</h4><p class="text-xs text-gray-500 mt-1">${escapeHtml(projectLocation(project))} · ${escapeHtml(walkthroughStatus)}</p></div><i class="off-plan-dashboard-chevron fas fa-chevron-down text-gray-500" aria-hidden="true"></i></summary><div class="mt-5 border-t border-gray-100 pt-5"><div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4"><div class="min-w-0"><p class="text-xs text-gray-500">Source ${escapeHtml(project.source_display_name || 'not recorded')}</p></div><div class="flex flex-wrap gap-2">${liveControl}<button onclick="uploadOffPlanMedia('${escapeHtml(project.id)}','${role}','images')" class="rounded-lg border border-blue-200 text-blue-800 px-3 py-2 text-xs font-black"><i class="fas fa-images mr-1"></i>Images</button><button onclick="uploadOffPlanMedia('${escapeHtml(project.id)}','${role}','floor-plans')" class="rounded-lg border border-purple-200 text-purple-800 px-3 py-2 text-xs font-black"><i class="fas fa-ruler-combined mr-1"></i>Floor plan</button><button onclick="downloadOffPlanBrochure('${escapeHtml(project.id)}','${role}','${escapeHtml(project.slug)}')" class="rounded-lg border border-gray-200 px-3 py-2 text-xs font-black"><i class="fas fa-file-pdf mr-1"></i>Brochure</button>${walkthroughControl}</div></div>
      <div class="grid md:grid-cols-4 gap-3 mt-4"><label class="text-xs font-bold">Completion %<input data-op-edit="construction_progress" value="${escapeHtml(project.construction_progress ?? '')}" type="number" min="0" max="100" class="mt-1 w-full rounded-lg border px-3 py-2"></label><label class="text-xs font-bold">Units total<input data-op-edit="units_total" value="${escapeHtml(project.units_total ?? '')}" type="number" min="0" class="mt-1 w-full rounded-lg border px-3 py-2"></label><label class="text-xs font-bold">Units sold<input data-op-edit="units_sold" value="${escapeHtml(project.units_sold ?? '')}" type="number" min="0" class="mt-1 w-full rounded-lg border px-3 py-2"></label><label class="text-xs font-bold">Expected completion<input data-op-edit="completion_date" value="${escapeHtml((project.completion_date || '').slice(0,10))}" type="date" class="mt-1 w-full rounded-lg border px-3 py-2"></label></div>
      <details class="mt-4 rounded-xl border border-gray-200 p-4"><summary class="cursor-pointer text-sm font-black text-gray-900">Project facts and publication fields</summary>
        <div class="grid md:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
          <label class="text-xs font-bold">Country code<input data-op-edit="country_code" value="${escapeHtml(project.country_code)}" maxlength="2" pattern="[A-Za-z]{2}" class="mt-1 w-full rounded-lg border px-3 py-2 uppercase"></label>
          <label class="text-xs font-bold">Project name<input data-op-edit="name" value="${escapeHtml(project.name)}" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Developer<input data-op-edit="developer_name" value="${escapeHtml(project.developer_name || '')}" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Source agent UUID<input data-op-edit="source_agent_id" value="${escapeHtml(project.source_agent_id || '')}" class="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-xs"></label>
          <label class="text-xs font-bold">Source display name<input data-op-edit="source_display_name" value="${escapeHtml(project.source_display_name || '')}" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Area<input data-op-edit="area" value="${escapeHtml(project.area || '')}" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">District<input data-op-edit="district" value="${escapeHtml(project.district || '')}" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Address<input data-op-edit="address" value="${escapeHtml(project.address || '')}" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Latitude<input data-op-edit="latitude" value="${escapeHtml(project.latitude ?? '')}" type="number" step="0.0000001" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Longitude<input data-op-edit="longitude" value="${escapeHtml(project.longitude ?? '')}" type="number" step="0.0000001" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Launch price UGX<input data-op-edit="launch_price_ugx" value="${escapeHtml(project.launch_price_ugx ?? '')}" type="number" min="0" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Original currency<input data-op-edit="original_currency" value="${escapeHtml(project.original_currency || 'USD')}" maxlength="3" class="mt-1 w-full rounded-lg border px-3 py-2 uppercase"></label>
          <label class="text-xs font-bold">Discount %<input data-op-edit="discount_percentage" value="${escapeHtml(project.discount_percentage ?? '')}" type="number" min="0" max="100" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Reservation fee UGX<input data-op-edit="reservation_fee_ugx" value="${escapeHtml(project.reservation_fee_ugx ?? '')}" type="number" min="0" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Payment months<input data-op-edit="payment_plan_months" value="${escapeHtml(project.payment_plan_months ?? '')}" type="number" min="1" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Promotion video URL<input data-op-video data-op-videos="${escapeHtml(JSON.stringify(Array.isArray(project.videos) ? project.videos : []))}" value="${escapeHtml(((project.videos || []).find((video) => clean(video?.kind) === 'promotion_video') || project.videos?.[0])?.url || '')}" type="url" class="mt-1 w-full rounded-lg border px-3 py-2"></label>
          <label class="text-xs font-bold">Verification<select data-op-edit="verification_status" class="mt-1 w-full rounded-lg border px-3 py-2"><option value="needs_verification" ${project.verification_status === 'needs_verification' ? 'selected' : ''}>Needs verification</option><option value="partially_verified" ${project.verification_status === 'partially_verified' ? 'selected' : ''}>Partially verified</option><option value="verified" ${project.verification_status === 'verified' ? 'selected' : ''}>Verified by staff</option></select></label>
        </div>
        <label class="block mt-3 text-xs font-bold">Description<textarea data-op-edit="description" rows="4" class="mt-1 w-full rounded-lg border px-3 py-2">${escapeHtml(project.description || '')}</textarea></label>
        <div class="grid lg:grid-cols-2 gap-3 mt-3">
          <label class="text-xs font-bold">Unit types (JSON)<textarea data-op-json="unit_types" rows="7" class="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-[11px]">${escapeHtml(JSON.stringify(project.unit_types || [], null, 2))}</textarea></label>
          <label class="text-xs font-bold">Payment plan (JSON)<textarea data-op-json="payment_plan" rows="7" class="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-[11px]">${escapeHtml(JSON.stringify(project.payment_plan || [], null, 2))}</textarea></label>
          <label class="text-xs font-bold">Nearby places (JSON)<textarea data-op-json="nearby_places" rows="7" class="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-[11px]">${escapeHtml(JSON.stringify(project.nearby_places || [], null, 2))}</textarea></label>
          <label class="text-xs font-bold">Amenities (JSON)<textarea data-op-json="amenities" rows="7" class="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-[11px]">${escapeHtml(JSON.stringify(project.amenities || [], null, 2))}</textarea></label>
          <label class="text-xs font-bold">Brochure settings (JSON)<textarea data-op-json="brochure_settings" data-op-json-default="object" rows="7" class="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-[11px]">${escapeHtml(JSON.stringify(project.brochure_settings || {}, null, 2))}</textarea></label>
          <label class="text-xs font-bold">Extra fields and area notes (JSON)<textarea data-op-json="extra_fields" data-op-json-default="object" rows="7" class="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-[11px]">${escapeHtml(JSON.stringify(project.extra_fields || {}, null, 2))}</textarea></label>
        </div>
      </details>
      ${developerUpdatesMarkup(project, role)}
      <div class="mt-3 rounded-xl border border-purple-100 bg-purple-50 px-4 py-3 text-xs text-purple-950"><strong>Walkthrough:</strong> ${escapeHtml(walkthroughStatus)}${project.walkthrough_error_message ? ` · ${escapeHtml(project.walkthrough_error_message)}` : ''}</div>
      <div class="mt-4 flex flex-col md:flex-row md:items-center justify-between gap-3"><div class="text-xs ${canPublishSourcedPreview || !blockers.length ? 'text-green-800' : 'text-amber-900'}"><strong>${canPublishSourcedPreview ? 'Ready for sourced public preview' : (blockers.length ? `${blockers.length} publication check${blockers.length === 1 ? '' : 's'} remaining` : 'Ready for explicit publication approval')}</strong>${canPublishSourcedPreview ? '<p class="mt-1">Current availability, sales and construction progress remain labelled for buyer verification.</p>' : (blockers.length ? `<details class="mt-1"><summary class="cursor-pointer">View checks</summary><ul class="list-disc pl-5 mt-1">${blockers.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : '')}</div><div class="flex flex-wrap gap-2"><button onclick="setOffPlanProjectStatus('${escapeHtml(project.id)}','${role}','changes_requested')" class="rounded-lg border border-amber-200 text-amber-800 px-4 py-2 text-xs font-black">Request changes</button>${!blockers.length && project.status !== 'published' ? `<button onclick="setOffPlanProjectStatus('${escapeHtml(project.id)}','${role}','published')" class="rounded-lg bg-green-700 text-white px-4 py-2 text-xs font-black">Publish verified project</button>` : ''}${canPublishSourcedPreview ? `<button onclick="setOffPlanProjectStatus('${escapeHtml(project.id)}','${role}','published','sourced_preview')" class="rounded-lg bg-green-700 text-white px-4 py-2 text-xs font-black">Publish sourced preview</button>` : ''}${project.status !== 'archived' ? `<button onclick="setOffPlanProjectStatus('${escapeHtml(project.id)}','${role}','archived')" class="rounded-lg border border-gray-300 text-gray-700 px-4 py-2 text-xs font-black">Archive</button>` : ''}${deleteControl}<button onclick="saveOffPlanProgress('${escapeHtml(project.id)}','${role}')" class="rounded-lg bg-slate-900 text-white px-4 py-2 text-xs font-black">Save project</button></div></div><p data-op-status-message class="hidden mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-800"></p></div></details>`;
  }

  async function loadOffPlanManagement(role = 'staff') {
    const container = document.getElementById(`${role}-off-plan-projects`); if (!container) return;
    const enquiryContainer = document.getElementById(`${role}-off-plan-enquiries`);
    container.innerHTML = '<p class="text-sm text-gray-500">Loading off-plan projects...</p>';
    try {
      const base = `/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan`;
      const headers = managementHeaders(role);
      const [data, enquiryData] = await Promise.all([request(`${base}/developments`, { headers }), request(`${base}/enquiries`, { headers })]);
      container.innerHTML = data.developments?.length ? data.developments.map((project) => managementProjectCard(project, role)).join('') : '<p class="text-sm text-gray-500">No off-plan projects are in the review queue.</p>';
      if (enquiryContainer) enquiryContainer.innerHTML = enquiryData.enquiries?.length ? enquiryData.enquiries.map((enquiry) => `<div class="rounded-xl border border-gray-200 p-3"><strong class="text-gray-950">${escapeHtml(enquiry.name)}</strong><span class="ml-2 off-plan-pill bg-gray-100 text-gray-700">${escapeHtml(enquiry.preferred_contact_channel)}</span><p class="mt-1 text-xs">${escapeHtml(enquiry.development_name || enquiry.enquiry_type.replace(/_/g,' '))} · ${escapeHtml(enquiry.phone || enquiry.email || 'contact not supplied')}</p><p class="mt-1 text-xs text-gray-500">${escapeHtml(enquiry.message || '')}</p></div>`).join('') : 'No new off-plan enquiries.';
      state.managementLoaded[role] = true;
    } catch (error) { container.innerHTML = `<p class="text-sm text-red-700">${escapeHtml(error.message)}</p>`; }
  }

  async function saveOffPlanProgress(id, role) {
    const card = document.querySelector(`[data-off-plan-managed-id="${CSS.escape(id)}"]`); if (!card) return;
    const body = {}; card.querySelectorAll('[data-op-edit]').forEach((input) => { body[input.dataset.opEdit] = input.value === '' ? null : input.value; });
    try { card.querySelectorAll('[data-op-json]').forEach((input) => { body[input.dataset.opJson] = JSON.parse(input.value || (input.dataset.opJsonDefault === 'object' ? '{}' : '[]')); }); }
    catch (_error) { alert('Project JSON fields must contain valid JSON.'); return; }
    // The promotion video is one of the project's videos, not all of them:
    // construction updates and developer interviews stay (Vanta House, 6 Nov
    // 2026, would have lost its site video and three interviews on Save).
    const videoInput = card.querySelector('[data-op-video]');
    const videoUrl = clean(videoInput?.value);
    let existingVideos = [];
    try { existingVideos = JSON.parse(videoInput?.dataset.opVideos || '[]'); } catch (_error) { existingVideos = []; }
    if (!Array.isArray(existingVideos)) existingVideos = [];
    const promotion = existingVideos.find((video) => clean(video?.url) === videoUrl);
    const others = existingVideos.filter((video) => clean(video?.url) && clean(video?.url) !== videoUrl && clean(video?.kind) !== 'promotion_video');
    body.videos = [...(videoUrl ? [promotion || { url: videoUrl, kind: 'promotion_video' }] : []), ...others];
    try { await request(`/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(id)}`, { method: 'PATCH', headers: managementHeaders(role), body }); await loadOffPlanManagement(role); }
    catch (error) { alert(error.message); }
  }

  function confirmOffPlanAction({ eyebrow = 'Confirm action', title, message, confirmLabel = 'Confirm', tone = 'green' }) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      const confirmClass = tone === 'red' ? 'bg-red-700' : 'bg-green-700';
      dialog.className = 'w-[min(560px,calc(100vw-28px))] rounded-2xl border-0 p-0 shadow-2xl backdrop:bg-slate-950/60';
      dialog.innerHTML = `<div class="p-6"><p class="text-xs font-black uppercase tracking-wide text-green-700">${escapeHtml(eyebrow)}</p><h3 class="mt-2 text-xl font-black text-gray-950">${escapeHtml(title)}</h3><p class="mt-3 text-sm leading-6 text-gray-600">${escapeHtml(message)}</p><div class="mt-6 flex justify-end gap-3"><button type="button" data-op-action-cancel class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-black text-gray-700">Cancel</button><button type="button" data-op-action-confirm class="rounded-lg ${confirmClass} px-4 py-2 text-sm font-black text-white">${escapeHtml(confirmLabel)}</button></div></div>`;
      const finish = (confirmed) => {
        dialog.close?.();
        dialog.remove();
        resolve(confirmed);
      };
      dialog.querySelector('[data-op-action-cancel]').addEventListener('click', () => finish(false));
      dialog.querySelector('[data-op-action-confirm]').addEventListener('click', () => finish(true));
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
      document.body.appendChild(dialog);
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
  }

  async function setOffPlanProjectStatus(id, role, status, publicationMode = '') {
    if (status === 'published' && publicationMode === 'sourced_preview' && !(await confirmOffPlanAction({ eyebrow: 'Public sourced preview', title: 'Publish this project now?', message: 'Developer materials, indicative prices, payment terms, location and images will become public. Current availability, sales and construction progress will remain clearly labelled for buyer verification.', confirmLabel: 'Publish sourced preview' }))) return;
    if (status === 'published' && publicationMode !== 'sourced_preview' && !(await confirmOffPlanAction({ eyebrow: 'Verified publication', title: 'Publish this verified project now?', message: 'This project will appear on the public Off Plan page.', confirmLabel: 'Publish verified project' }))) return;
    if (status === 'archived' && !(await confirmOffPlanAction({ eyebrow: 'Archive project', title: 'Archive this private project?', message: 'It will remain available to authorised staff but will never appear publicly.', confirmLabel: 'Archive project', tone: 'red' }))) return;
    const base = `/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(id)}`;
    const statusMessage = document.querySelector(`[data-off-plan-managed-id="${CSS.escape(id)}"] [data-op-status-message]`);
    if (statusMessage) { statusMessage.textContent = ''; statusMessage.classList.add('hidden'); }
    try { await request(`${base}/status`, { method: 'POST', headers: managementHeaders(role), body: { status, publication_mode: publicationMode || null } }); await loadOffPlanManagement(role); }
    catch (error) {
      const message = error.payload?.blockers?.join(' ') || error.message;
      if (statusMessage) { statusMessage.textContent = message; statusMessage.classList.remove('hidden'); }
      else alert(message);
    }
  }

  async function createOffPlanWalkthroughBrief(id, role, suppliedFloorPlanUrl = '') {
    const floorPlanUrl = suppliedFloorPlanUrl || prompt('Paste the reviewed floor-plan URL. No video is generated or published until staff approval.');
    if (!floorPlanUrl) return;
    try { await request(`/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(id)}/walkthroughs`, { method: 'POST', headers: managementHeaders(role), body: { floor_plan_url: floorPlanUrl } }); alert('Walkthrough brief created. Its card now shows “awaiting render”; no video exists until a hosted render is attached and approved.'); await loadOffPlanManagement(role); }
    catch (error) { alert(error.message); }
  }

  async function manageOffPlanWalkthrough(developmentId, jobId, role, status, outputVideoUrl) {
    if (!jobId) return createOffPlanWalkthroughBrief(developmentId, role);
    if (outputVideoUrl && status === 'approved') { window.open(outputVideoUrl, '_blank', 'noopener,noreferrer'); return; }
    if (outputVideoUrl && status === 'draft_ready') {
      if (!confirm('Approve this reviewed walkthrough video for the project?')) { window.open(outputVideoUrl, '_blank', 'noopener,noreferrer'); return; }
      try { await request(`/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/walkthroughs/${encodeURIComponent(jobId)}`, { method: 'PATCH', headers: managementHeaders(role), body: { status: 'approved', output_video_url: outputVideoUrl } }); await loadOffPlanManagement(role); }
      catch (error) { alert(error.message); }
      return;
    }
    const videoUrl = prompt('Paste the hosted rendered walkthrough video URL. It will remain a staff-review draft until explicitly approved.');
    if (!videoUrl) return;
    try { await request(`/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/walkthroughs/${encodeURIComponent(jobId)}`, { method: 'PATCH', headers: managementHeaders(role), body: { status: 'draft_ready', output_video_url: videoUrl } }); await loadOffPlanManagement(role); }
    catch (error) { alert(error.message); }
  }

  function dataUrlForFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('File could not be read'));
      reader.readAsDataURL(file);
    });
  }

  function confirmOffPlanMediaRights(kindLabel) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'w-[min(520px,calc(100vw-28px))] rounded-2xl border-0 p-0 shadow-2xl backdrop:bg-slate-950/60';
      dialog.innerHTML = `<div class="p-6"><p class="text-xs font-black uppercase tracking-wide text-green-700">Media permission</p><h3 class="mt-2 text-xl font-black text-gray-950">Confirm before choosing ${escapeHtml(kindLabel)}</h3><p class="mt-3 text-sm leading-6 text-gray-600">I confirm makaug.com has permission to use the selected ${escapeHtml(kindLabel)} for this project.</p><div class="mt-6 flex justify-end gap-3"><button type="button" data-op-media-cancel class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-black text-gray-700">Cancel</button><button type="button" data-op-media-confirm class="rounded-lg bg-green-700 px-4 py-2 text-sm font-black text-white">Confirm and choose files</button></div></div>`;
      const finish = (confirmed) => {
        dialog.close?.();
        dialog.remove();
        resolve(confirmed);
      };
      dialog.querySelector('[data-op-media-cancel]').addEventListener('click', () => finish(false));
      dialog.querySelector('[data-op-media-confirm]').addEventListener('click', () => finish(true));
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
      document.body.appendChild(dialog);
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
  }

  async function uploadOffPlanMedia(id, role, kind) {
    const isFloorPlan = kind === 'floor-plans';
    if (!(await confirmOffPlanMediaRights(isFloorPlan ? 'floor plan' : 'project images'))) return;
    const input = document.createElement('input'); input.type = 'file'; input.multiple = !isFloorPlan; input.accept = 'image/jpeg,image/png,image/webp';
    input.onchange = async () => {
      const files = Array.from(input.files || []).slice(0, 20); if (!files.length) return;
      try {
        const media = await Promise.all(files.map(async (file) => ({ url: await dataUrlForFile(file), filename: file.name, caption: file.name, kind: isFloorPlan ? 'floor_plan' : 'project_photo' })));
        const field = isFloorPlan ? 'floor_plans' : 'images';
        const data = await request(`/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(id)}/${kind}`, { method: 'POST', headers: managementHeaders(role), body: { confirm_rights: true, [field]: media } });
        await loadOffPlanManagement(role);
        if (isFloorPlan && data.floor_plans?.[0]?.url && confirm('Floor plan uploaded. Create a concept walkthrough brief now?')) await createOffPlanWalkthroughBrief(id, role, data.floor_plans[0].url);
      } catch (error) { alert(error.message); }
    };
    input.click();
  }

  async function downloadOffPlanBrochure(id, role, slug = 'off-plan-project') {
    try {
      const language = offPlanLanguage();
      const path = `/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(id)}/brochure.pdf?lang=${encodeURIComponent(language)}`;
      const response = await fetch(path, { credentials: 'same-origin', headers: managementHeaders(role) });
      if (!response.ok) throw new Error(`Brochure preview failed (${response.status})`);
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${slug}-${language}-makaug-review-brochure.pdf`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) { alert(error.message); }
  }

  async function deleteOffPlanProject(id, role, name = 'this project') {
    const confirmed = confirm(`Permanently delete the archived off-plan project “${name}”? This cannot be undone.`);
    if (!confirmed) return;
    try {
      await request(`/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(id)}`, { method: 'DELETE', headers: managementHeaders(role) });
      await loadOffPlanManagement(role);
    } catch (error) { alert(error.message); }
  }

  function openOffPlanCreateModal(role = 'staff') {
    const modal = document.getElementById('off-plan-create-modal');
    const roleInput = document.getElementById('off-plan-create-role');
    if (roleInput) roleInput.value = role === 'admin' ? 'admin' : 'staff';
    if (modal) { modal.hidden = false; modal.closest('.page')?.style.setProperty('display', 'block'); document.body.style.overflow = 'hidden'; }
  }

  function closeOffPlanCreateModal() {
    const modal = document.getElementById('off-plan-create-modal');
    if (modal) { modal.hidden = true; modal.closest('.page')?.style.removeProperty('display'); }
    document.body.style.overflow = '';
  }

  function renderOverseasLanding() {
    const target = document.getElementById('off-plan-overseas-view');
    if (!target) return;
    document.getElementById('off-plan-list-view')?.classList.add('hidden');
    document.getElementById('off-plan-detail-view')?.classList.add('hidden');
    target.classList.remove('hidden');
    const markets = state.markets || [];
    const heroImage = markets.find((market) => market.hero_image_url)?.hero_image_url || '/assets/off-plan/spectre-westlands/nairobi-skyline.jpg';
    const cards = markets.length
      ? markets.map((market) => `<a class="off-plan-destination-card" href="/off-plan/overseas/${encodeURIComponent(market.country_slug)}"><img src="${escapeHtml(market.hero_image_url || heroImage)}" alt="${escapeHtml(market.country_name)}"><div><span class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15"><i class="fas fa-map-location-dot"></i></span><h3 class="mt-3 text-3xl font-black">${escapeHtml(market.country_name)}</h3><p class="mt-1 text-sm text-white/80">${escapeHtml(market.summary || `${market.project_count} off-plan project${market.project_count === 1 ? '' : 's'}`)}</p><strong class="mt-4 inline-flex items-center gap-2 text-sm">Explore ${escapeHtml(market.country_name)}<i class="fas fa-arrow-right"></i></strong></div></a>`).join('')
      : `<div class="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-600">${state.marketsLoaded ? 'No overseas projects are public yet.' : 'Loading available countries…'}</div>`;
    target.innerHTML = `<header class="off-plan-overseas-hero"><img src="${escapeHtml(heroImage)}" alt="Overseas off-plan projects" fetchpriority="high"><div class="max-w-7xl mx-auto px-4 w-full"><span class="inline-flex rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-black uppercase tracking-widest">${escapeHtml(overseasText('overseas'))}</span><h1 class="mt-5 max-w-3xl text-4xl md:text-6xl font-black leading-tight">${escapeHtml(overseasText('title'))}</h1><p class="mt-4 max-w-2xl text-base md:text-lg leading-7 text-white/85">${escapeHtml(overseasText('subtitle'))}</p></div></header><main class="max-w-7xl mx-auto px-4 py-12"><section><p class="text-xs font-black uppercase tracking-widest text-red-600">${escapeHtml(overseasText('overseas'))}</p><h2 class="mt-2 text-3xl font-black text-gray-950">Available countries</h2><p class="mt-2 text-gray-600">Only countries with a reviewed public project appear here.</p><div class="off-plan-destination-grid mt-6">${cards}</div></section></main>`;
    document.title = `${overseasText('title')} | makaug.com`;
    track('off_plan_overseas_landing_view', { language: offPlanLanguage() });
  }

  async function loadPublicMarkets() {
    try {
      const data = await request('/api/off-plan/markets');
      state.markets = data.markets || [];
    } catch (_error) { state.markets = []; }
    state.marketsLoaded = true;
    renderOverseasLanding();
  }

  async function resolvePublicMarket(context) {
    if (!context.countrySlug || context.countryCode) return context;
    const data = await request(`/api/off-plan/markets/${encodeURIComponent(context.countrySlug)}`);
    state.activeMarket = data.market;
    context.countryCode = data.market.country_code;
    return context;
  }

  function applyRegionalDirectoryCopy() {
    const overseas = state.countryCode !== 'UG';
    const title = document.getElementById('off-plan-title');
    const subtitle = title?.nextElementSibling;
    const back = document.getElementById('off-plan-country-back');
    if (overseas) {
      const countryName = state.activeMarket?.country_name || (state.countryCode === 'KE' ? overseasText('kenya') : state.countryCode);
      if (title) title.textContent = state.countryCode === 'KE' ? overseasText('kenyaTitle') : `New off-plan projects in ${countryName}`;
      if (subtitle) subtitle.textContent = state.countryCode === 'KE' ? overseasText('kenyaSubtitle') : `Compare homes and ask makaug.com to coordinate your ${countryName} buying journey.`;
      if (back) { back.classList.remove('hidden'); const span = back.querySelector('span'); if (span) span.textContent = overseasText('backOverseas'); }
    } else {
      if (title) title.textContent = offPlanText('heroTitle');
      if (subtitle) subtitle.textContent = offPlanText('heroSubtitle');
      back?.classList.add('hidden');
    }
  }

  async function submitOffPlanProject(event) {
    event.preventDefault();
    const role = document.getElementById('off-plan-create-role')?.value === 'admin' ? 'admin' : 'staff';
    const status = document.getElementById('off-plan-create-status');
    try {
      const imageInput = document.getElementById('off-plan-create-images');
      const imageFiles = Array.from(imageInput?.files || []).slice(0, 20);
      const brochure = document.getElementById('off-plan-create-brochure')?.files?.[0] || null;
      const imageRights = Boolean(document.getElementById('off-plan-create-image-rights')?.checked);
      const brochureRights = Boolean(document.getElementById('off-plan-create-brochure-rights')?.checked);
      if (imageFiles.length && !imageRights) throw new Error('Confirm that makaug.com has permission to use the selected project images.');
      if (brochure && !brochureRights) throw new Error('Confirm that makaug.com has permission to store and review the selected brochure.');
      const countryCode = clean(document.getElementById('off-plan-create-country')?.value || 'UG').toUpperCase();
      if (!/^[A-Z]{2}$/.test(countryCode)) throw new Error('Use a two-letter country code such as UG, KE, or AE.');
      const countryName = clean(document.getElementById('off-plan-create-country-name')?.value) || countryCode;
      const region = clean(document.getElementById('off-plan-create-region')?.value) || (countryCode === 'UG' ? 'Africa' : 'Overseas');
      const projectName = clean(document.getElementById('off-plan-create-name')?.value);
      const endpoint = `/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments`;
      let data;
      if (brochure) {
        const headers = { ...managementHeaders(role), 'Content-Type': 'application/pdf', 'x-confirm-rights': 'true', 'x-file-name': encodeURIComponent(brochure.name), 'x-off-plan-country-code': countryCode, 'x-off-plan-country-name': encodeURIComponent(countryName), 'x-off-plan-country-slug': countryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 'x-off-plan-region': encodeURIComponent(region), 'x-off-plan-project-name': encodeURIComponent(projectName), 'x-off-plan-source-name': encodeURIComponent(clean(document.getElementById('off-plan-create-source')?.value) || 'Developer brochure') };
        const response = await fetch(`${endpoint}/import-brochure`, { method: 'POST', credentials: 'same-origin', headers, body: brochure });
        data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Brochure import failed (${response.status})`);
      } else {
        if (!projectName) throw new Error('Enter a project name or select a developer brochure.');
        data = await request(endpoint, { method: 'POST', headers: managementHeaders(role), body: { country_code: countryCode, name: projectName, area: clean(document.getElementById('off-plan-create-area')?.value), district: clean(document.getElementById('off-plan-create-district')?.value), source_display_name: clean(document.getElementById('off-plan-create-source')?.value), source_agent_id: clean(document.getElementById('off-plan-create-source-id')?.value) || null, project_type: clean(document.getElementById('off-plan-create-type')?.value) || 'development', completion_date: clean(document.getElementById('off-plan-create-completion')?.value) || null, latitude: clean(document.getElementById('off-plan-create-latitude')?.value) || null, longitude: clean(document.getElementById('off-plan-create-longitude')?.value) || null, description: clean(document.getElementById('off-plan-create-description')?.value), status: 'pending_review', verification_status: 'needs_verification', extra_fields: { contact_mode: countryCode === 'UG' ? 'listing_request' : 'makaug_managed', country_name: countryName, country_slug: countryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), region, source_documents_verified: false } } });
      }
      let uploadedCount = 0;
      let uploadWarning = '';
      if (imageFiles.length) {
        try {
          const images = await Promise.all(imageFiles.map(async (file) => ({ url: await dataUrlForFile(file), filename: file.name, caption: file.name, kind: 'project_photo' })));
          const uploaded = await request(`/api/${role === 'admin' ? 'admin' : 'staff'}/off-plan/developments/${encodeURIComponent(data.development.id)}/images`, { method: 'POST', headers: managementHeaders(role), body: { confirm_rights: true, images } });
          uploadedCount = uploaded.images?.length || imageFiles.length;
        } catch (error) {
          uploadWarning = ` The private project was saved, but its images need retrying: ${error.message}`;
        }
      }
      if (status) {
        status.className = `rounded-xl p-3 text-sm ${uploadWarning ? 'bg-amber-50 text-amber-950' : 'bg-green-50 text-green-900'}`;
        status.textContent = `${data.development.name} was created in private staff review.${brochure ? ` Brochure extraction: ${String(data.extraction_status || 'stored').replace(/_/g, ' ')}.` : ''}${data.extraction_warning ? ` ${data.extraction_warning}` : ''}${uploadedCount ? ` ${uploadedCount} image${uploadedCount === 1 ? '' : 's'} uploaded for review.` : ''}${uploadWarning}`;
      }
      event.target.reset();
      await loadOffPlanManagement(role);
    } catch (error) { if (status) { status.className = 'rounded-xl p-3 text-sm bg-red-50 text-red-900'; status.textContent = error.message; } }
  }

  async function initializeOffPlanPage() {
    track('off_plan_page_view', { path: location.pathname });
    const context = offPlanRouteContext();
    try { await resolvePublicMarket(context); }
    catch (_error) { if (context.mode !== 'overseas') context.countryCode = 'UG'; }
    applyRouteContext(context);
    applyOffPlanLanguageUI();
    if (context.mode === 'overseas') { renderOverseasLanding(); await loadPublicMarkets(); return; }
    document.getElementById('off-plan-overseas-view')?.classList.add('hidden');
    document.getElementById('off-plan-list-view')?.classList.remove('hidden');
    applyRegionalDirectoryCopy();
    wireOffPlanDirectoryControls();
    prepopulateOffPlanSearch();
    const chips = document.getElementById('off-plan-location-chips'); if (chips) chips.dataset.loaded = '';
    loadLocations();
    state.loaded = false;
    if (context.mode === 'detail') openOffPlanDetail(context.slug, { history: false });
    else returnToOffPlanList({ history: false });
  }

  Object.assign(window, { applyOffPlanLanguageUI, closeOffPlanWalkaround, offPlanVideoFullscreen, offPlanWalkaroundReset, offPlanWalkaroundTour, openOffPlanWalkaround, renderOffPlanFloorPrices, markOffPlanProjectUpdate, noteOffPlanTourVisit, calculateOffPlanPayments, changeOffPlanCalculatorCurrency, clearOffPlanFilters, closeOffPlanContactModal, closeOffPlanCreateModal, closeOffPlanGallery, createOffPlanWalkthroughBrief, deleteOffPlanProject, downloadOffPlanBrochure, handleOffPlanListingAiPrompt, initializeOffPlanPage, loadOffPlanManagement, manageOffPlanWalkthrough, openOffPlanContactModal, openOffPlanCreateModal, openOffPlanCustomPaymentBuilder, openOffPlanDetail, openOffPlanFromHero, openOffPlanGallery, recalculateOffPlanMortgages, returnToOffPlanList, saveOffPlanProgress, searchOffPlan, selectOffPlanContactChannel, selectOffPlanUnit, setOffPlanProjectStatus, shareOffPlan, submitOffPlanContact, submitOffPlanProject, toggleOffPlanAi, toggleOffPlanFilters, toggleOffPlanMap, toggleOffPlanMortgage, uploadOffPlanMedia });
  if (/^\/off-plan(?:\/|$)/i.test(location.pathname)) initializeOffPlanPage();
  if (/^\/off-plan\/savanna-rise\/?$/i.test(location.pathname) && !document.querySelector('script[data-off-plan-unit-viewer]')) { const viewerScript = document.createElement('script'); viewerScript.src = '/assets/off-plan-unit-viewer.js?v=3'; viewerScript.defer = true; viewerScript.dataset.offPlanUnitViewer = '1'; document.head.appendChild(viewerScript); }
  if (document.getElementById('page-staff-dashboard')?.classList.contains('active')) loadOffPlanManagement('staff');
  if (document.getElementById('page-admin-dashboard')?.classList.contains('active')) loadOffPlanManagement('admin');
})();
