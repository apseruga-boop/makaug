function rows(names, district, town = '') {
  return names.map((name) => ({
    name,
    district,
    town: town || name,
    level: 'area',
    aliases: [name],
    source: 'makaug_verified_location_override'
  }));
}

// These rows close known source ambiguities and listing-heavy gaps. They are
// deliberately small; the nationwide parish/subcounty coverage comes from the
// generated administrative gazetteer, not from hand-maintained UI lists.
const CURATED_UGANDA_LOCATION_OVERRIDES = [
  {
    // 10 Oct 2026: the place is spelled Bujuuko. Bujjuko and Bujuko stay as
    // aliases so captions and rows already saved under the old spelling still
    // resolve. Bare "Akright" stays on the Akright City node.
    name: 'Bujuuko', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Bujuuko', 'Bujjuko', 'Bujuko', 'Bujuuko Akright', 'Bujjuko Akright'],
    // On Mityana road, between Buloba and Muduuma (OpenStreetMap). It was 5 km
    // north of the road until 1 Jan 2027 (utils/formerAreaCentres.js).
    lat: 0.332, lng: 32.374,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kakiri', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Kakiri', 'Kakiri Masulita Hoima Road'], lat: 0.409, lng: 32.38,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kalagi', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: ['Kalagi', 'Kalagi Town', 'Kalagi Trading Centre', 'Kalagi Trading Center'],
    lat: 0.531, lng: 32.743,
    source: 'makaug_verified_location_override'
  },
  {
    // 4 Oct 2026: "NALYA 4 RENTAL UNITS APARTMENT BLOCK OF 3 BEDROOMS EACH …
    // SELLING UGX 1.1BILLION" was refused for "exact area and district". Naalya
    // is a well-known suburb on the Northern Bypass, but the administrative
    // gazetteer is built from UBOS parish names and carries only Nalyankanja, in
    // Mityana and Mubende. Agents write it both ways, so both spellings resolve.
    // Wakiso District, Kira Municipality, per the Naalya article on Wikipedia.
    name: 'Naalya', district: 'Wakiso', town: 'Kira', level: 'area',
    aliases: ['Naalya', 'Nalya', 'Naalya Estate', 'Naalya Housing Estate'],
    lat: 0.37, lng: 32.64,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kololo', district: 'Kampala', town: 'Kampala', level: 'area',
    // Kololo hill, not Ntinda's centre (0.356, 32.612 until 8 Dec 2026).
    aliases: ['Kololo', 'Kisementi', 'Kisementi Kololo', 'Acacia Mall', 'Acacia Place'], lat: 0.33, lng: 32.595,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Banda', district: 'Kampala', town: 'Kampala', level: 'area',
    aliases: ['Banda'],
    source: 'makaug_verified_parent_mapping'
  },
  {
    name: 'Bala', district: 'Kole', town: 'Bala', level: 'town',
    aliases: ['Bala'], lat: 2.166111, lng: 32.755,
    source: 'openstreetmap_verified_override'
  },
  {
    name: 'Aber', district: 'Oyam', town: 'Aber', level: 'town',
    aliases: ['Aber'], lat: 2.193181, lng: 32.345454,
    source: 'openstreetmap_verified_override'
  },
  {
    name: 'Kapir', district: 'Ngora', town: 'Kapir', level: 'town',
    aliases: ['Kapir'], lat: 1.6537334, lng: 33.7865097,
    source: 'openstreetmap_verified_override'
  },
  ...rows(['Bunya'], 'Mayuge', 'Bunya'),
  ...rows(['Sanga'], 'Kiruhura', 'Sanga'),
  ...rows(['Kuru'], 'Yumbe', 'Kuru'),
  ...rows(['Ngoma'], 'Nakaseke', 'Ngoma'),
  ...rows(['Bugongi'], 'Sheema', 'Bugongi'),
  ...rows(['Senior Quarters'], 'Gulu', 'Gulu'),
  {
    name: 'Kassanda', district: 'Kassanda', town: 'Kassanda', level: 'district',
    aliases: ['Kassanda', 'Kasanda', 'Kassanda District', 'Kasanda District'],
    source: 'makaug_verified_spelling_alias'
  },
  {
    name: 'Namasuba', district: 'Wakiso', town: 'Makindye-Ssabagabo', level: 'area',
    aliases: ['Namasuba', 'Namasuba Ndejje', 'Ndejje Namasuba'], lat: 0.258, lng: 32.558,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Nakawa', district: 'Kampala', town: 'Kampala', level: 'area',
    aliases: ['Nakawa', 'MUBS', 'Makerere University Business School'],
    source: 'makaug_verified_location_override'
  },
  {
    // 12 Nov 2026: Entebbe Road Akright City is at Bwebajja, not the Kirinnya
    // Akright Estate (way/303073186, 0.3303, 32.677). Approximate pin at the
    // Bwebajja catalogue point. Bare "Akright" stays on this node. The
    // Kirinnya estate is a separate place below.
    name: 'Akright City', district: 'Wakiso', town: 'Bwebajja', level: 'area',
    aliases: [
      'Akright', 'Arkright', 'Akright City', 'Arkright City', 'Akright Estate',
      'Arkright Estate', 'Akright-Bwebajja', 'Akright Bwebajja',
      'Entebbe Road Akright City', 'Entebbe Rd Akright City'
    ],
    lat: 0.179, lng: 32.541,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kirinnya Akright Estate', district: 'Wakiso', town: 'Kira', level: 'neighborhood',
    aliases: ['Kirinnya Akright Estate', 'Kirinnya Akright', 'Akright Estate Kirinnya'],
    lat: 0.3303, lng: 32.677,
    source: 'makaug_verified_location_override'
  },
  {
    // Kikwatamigo is on the Kyentale–Buhanika–Butebere–Kikwatamigo Road in
    // Hoima City. It is not in OSM/Nominatim. Approximate pin slightly east of
    // the Kyentale catalogue point (1.441, 31.337) toward Butebere North
    // (OSM node 9753989780, 1.435, 31.421).
    name: 'Kikwatamigo', district: 'Hoima', town: 'Hoima Town', level: 'neighborhood',
    aliases: ['Kikwatamigo', 'Kikwatamigo Hoima', 'Hoima Kikwatamigo'],
    lat: 1.439, lng: 31.352,
    source: 'makaug_verified_location_override'
  },
  {
    // Makindye Lusaka, Kampala. Approximate pin 0.2876, 32.5870 (staff report
    // 12 Nov 2026). Distinct from the Lusaka that is in Zambia.
    name: 'Lusaka', district: 'Kampala', town: 'Makindye', level: 'neighborhood',
    aliases: ['Lusaka', 'Makindye Lusaka', 'Lusaka Makindye'],
    lat: 0.2876, lng: 32.587,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Ndejje', district: 'Wakiso', town: 'Makindye-Ssabagabo', level: 'area',
    aliases: ['Ndejje', 'Ndejje Lubugumu'], lat: 0.244, lng: 32.553,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kireka', district: 'Wakiso', town: 'Kira', level: 'area',
    aliases: ['Kireka', 'Kireka Namugongo Road', 'Kireka-Namugongo Road'],
    lat: 0.347, lng: 32.649,
    source: 'makaug_verified_location_override'
  },
  // Nabusugwe is in Goma Division, Mukono Municipality (Daily Monitor,
  // "Nabusugwe, a residential area oozing new money"), reached from Namugongo:
  // 30 Dec 2026, "20 Decimals In Nabusugwe Jomayi Estate" was filed under
  // Wakiso, with Namugongo's own point. The point is the middle of the
  // estate, between Nsasa, Sonde and Bukerere, to the nearest kilometre or so.
  {
    name: 'Nabusugwe', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: ['Nabusugwe', 'Namugongo Nabusugwe', 'Nabusugwe Namugongo', 'Nabusugwe Jomayi Estate', 'Jomayi Nabusugwe'],
    lat: 0.404, lng: 32.690,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Ssenge', district: 'Wakiso', town: 'Nansana', level: 'area',
    aliases: ['Ssenge', 'Senge'], lat: 0.4167, lng: 32.5167,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Nalumunye', district: 'Wakiso', town: 'Kyengera', level: 'area',
    aliases: ['Nalumunye'],
    source: 'wakiso_district_verified_marketplace_override'
  },
  {
    // 10 Oct 2026: staff pick the plain town "Makindye-Ssabagabo". The county
    // node below keeps the long municipality name. This city node wins an
    // exact lookup of the plain name (city outranks county).
    name: 'Makindye-Ssabagabo', district: 'Wakiso', town: 'Makindye-Ssabagabo', level: 'city',
    aliases: ['Makindye-Ssabagabo', 'Makindye Ssabagabo', 'Makindye Sabagabo', 'Makindye-Sabagabo'],
    source: 'makaug_verified_location_override_20261010'
  },
  {
    // 8 Oct 2026: "House in Lubowa, Makindye-Ssabagabo" raised "points to
    // Kampala" because only the UBOS county "Makindye-Ssabagabo Municipality"
    // existed, so the bare name fell through to the Kampala division Makindye.
    // Wakiso District municipality (UBOS NPHC 2024 county layer).
    name: 'Makindye-Ssabagabo Municipality', district: 'Wakiso', town: 'Makindye-Ssabagabo', level: 'county',
    aliases: [
      'Makindye-Ssabagabo Municipality', 'Makindye-Ssabagabo', 'Makindye Ssabagabo', 'Makindye Sabagabo',
      'Makindye-Sabagabo', 'Makindye Ssabagabo Municipality'
    ],
    source: 'ubos_nphc_2024_county_with_verified_aliases'
  },
  {
    // Busiika Town Council, Luweero District (UBOS NPHC 2024 census
    // dashboard: district 104 Luweero, county 1041 Bamunanika, subcounty
    // 104102 Busiika Town Council). Missing from the generated gazetteer, so a
    // typed area did not stick and Find snapped to Gayaza (Wakiso). No
    // coordinates are recorded until a cited point (e.g. OSM) is added.
    // 1 Dec 2026: an agent's plot "located at Busika town council" was asked
    // "Luwero or Kyankwanzi?". Spelt with one i it is a village in each; the
    // town council is this one.
    name: 'Busiika', district: 'Luwero', town: 'Busiika', level: 'area',
    // 1 Jan 2027: "Busika" had a second entry of its own in Luwero, so a search
    // for one spelling missed the listings under the other (6 and 10). Every
    // one of the 16 is this town: Kalagala, Vumba, the Gayaza-Zirobwe road.
    // Vumba is beside it ("Busiika Vvumba", 0.5997, 32.6951 in an advert).
    aliases: [
      'Busiika', 'Busiika Town', 'Busiika Town Council', 'Busiika TC', 'Busika', 'Busika Town', 'Busika Town Council', 'Busika TC',
      'Busiika Kalagala', 'Busika Kalagala', 'Vumba', 'Vvumba', 'Busiika Vumba', 'Busika Vumba', 'Vumba Gayaza Road'
    ],
    source: 'ubos_nphc_2024_census_dashboard_subcounty_104102'
  },
  {
    name: 'Kitiko', district: 'Wakiso', town: 'Makindye-Ssabagabo', level: 'area',
    aliases: ['Kitiko', 'Mutungo Kitiko'],
    source: 'makindye_ssabagabo_verified_marketplace_override'
  },
  {
    // The village on Kigo Road (OSM node 9651787410). Plain "Mutungo" is the
    // hill in Nakawa, Kampala: "Apartment block for sale in Mutungo Hill" was
    // filed under Wakiso, and staff could not move it (16 Nov 2026).
    name: 'Mutungo', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Mutungo', 'Mutungo Kigo', 'Mutungo Kigo Road', 'Kigo Mutungo', 'Mutungo Wakiso'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Mutungo', district: 'Kampala', town: 'Nakawa', level: 'area',
    aliases: ['Mutungo', 'Mutungo Hill', 'Mutungo Nakawa', 'Mutungo Kampala'],
    source: 'makaug_verified_location_override'
  },

  {
    // "1 Arce for sale at Mutundwe top hill" (26 Dec 2026) resolved to Kasese's
    // "Top Hill" ward because two-word "top hill" outranked "Mutundwe".
    name: 'Mutundwe', district: 'Kampala', town: 'Rubaga', level: 'area',
    aliases: ['Mutundwe', 'Mutundwe Hill', 'Mutundwe Top Hill', 'Mutundwe Kampala'],
    source: 'makaug_verified_location_override'
  },
  ...rows([
    'Najjanankumbi', 'Bukasa', 'Kitintale', 'Mbuya', 'Luzira',
    'Kyambogo', 'Kibuli', 'Nsooba', 'Kabuusu', 'Kawaala',
    'Nakulabye', 'Kavule', 'Namungoona', 'Kitebi', 'Lubya', 'Nabulagala',
    'Wankulukuku', 'Gangu', 'Kulambiro', 'Kisugu', 'Namuwongo',
    'Wabigalo', 'Kagugube', 'Bakuli', 'Lusaze', 'Kabusu', 'Katanga', 'Kivulu',
    'Kisenyi', 'Nakivubo', 'Kinawataka', 'Butabika', 'Kalinabiri'
  ], 'Kampala', 'Kampala'),
  {
    // The Baha'i temple is on Kikaya hill, off Gayaza road, and people say
    // "Bahai road" or "near the temple" for where they are (1 Jan 2027: "House
    // for sale in bahia road" was asked twice which district Bahia is in).
    name: 'Kikaya', district: 'Kampala', town: 'Kampala', level: 'area',
    aliases: ['Kikaya', 'Kikaaya', 'Kikaya Hill', 'Kikaaya Hill', 'Kikaya Bahai', 'Bahai Road', 'Bahia Road', "Baha'i Road", 'Bahai Temple', 'Bahia Temple', "Baha'i Temple", 'Bahai', 'Bahia'],
    source: 'makaug_verified_location_override'
  },

  ...rows([
    'Ssabagabo', 'Maganjo', 'Kawanda', 'Namulonge', 'Bunamwaya', 'Kiwenda',
    'Sentema', 'Kirinya', 'Katalemwa',
    'Kabojja', 'Nkumba', 'Nyanama', 'Wampewo', 'Kitala', 'Bulenga',
    'Buwambo', 'Kabubbu', 'Busabala', 'Busukuma',
    'Kigungu', 'Nakawuka', 'Bwerenga', 'Nsamizi'
  ], 'Wakiso', 'Wakiso'),

  // "I need rentals to buy budget 40million masaja / Kibiri / Gangu / Salama"
  // (30 Dec 2026, a broker's buyer): only Gangu was read as a place. Kibiri
  // trading centre is on the Busabala road; the census's only Kibiri is a
  // parish in Kasese, which "Kibiri, Kasese" still finds. A bare "Salama" is
  // also a greeting, so it is Salaama only with its road (and in a list of
  // places, see namedSearchPlaces).
  {
    name: 'Salaama', district: 'Kampala', town: 'Kampala', level: 'area',
    aliases: ['Salaama', 'Salaama Road', 'Salama Road'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Masajja', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Masajja', 'Masaja'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kibiri', district: 'Wakiso', town: 'Makindye-Ssabagabo', level: 'area',
    aliases: ['Kibiri', 'Kibiri Town', 'Kibiri Trading Centre', 'Kibiri Busabala Road', 'Kibiri Wakiso'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Buwaate', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Buwaate', 'Buwate'],
    source: 'openstreetmap_verified_override'
  },
  {
    name: 'Lweza', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Lweza', 'Lweeza', 'Upper Lweza'],
    source: 'makaug_verified_spelling_alias'
  },
  // 13 Dec 2026: Fisher held a 155M plot because the card said "Sisa", the
  // single-s spelling, and only "Ssisa" was known, so Approve returned
  // "Canonical location confirmation is required before approval". Same key
  // (wakiso:ssisa) as the bulk Wakiso row it replaces, so one entry; town
  // stays Wakiso and no pin is added, as before. OpenStreetMap village node
  // 2229127978 "Ssisa" (Entebbe City, Wakiso District) carries alt_name "Sisa".
  {
    name: 'Ssisa', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Ssisa', 'Sisa', 'Sissa'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Nakwero', 'Nsaggu'], 'Wakiso', 'Wakiso'),
  // C11 (10 Oct 2026, Fisher): places staff couldn't find in the Town and
  // Neighbourhood dropdowns. Kyaliwajjala and Mbalwa are in Kira Municipality.
  ...rows(['Kungu', 'Kiwologoma', 'Kitukutwe', 'Kyaliwajjala'], 'Wakiso', 'Kira'),
  // Named in live titles and on no list (31 Dec 2026): "50 by 100 ft plots for
  // sale in Kijjabijo" (an agent's, near Kitukutwe), "Plot on sale in mukono
  // mbalala" (on the Jinja road), and Bulabakulu, beside Wakiso town, which an
  // agent and five other sellers name. No pins. "Wakiso Kaliti estate" is Kaliiti.
  {
    name: 'Bulabakulu', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Bulabakulu', 'Bulabakulu Estate', 'Bulabukula', 'Wakiso Bulabakulu'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kijjabijo', district: 'Wakiso', town: 'Kira', level: 'area',
    aliases: ['Kijjabijo', 'Kijabijo', 'Kira Kijabijo'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kaliiti', district: 'Wakiso', town: 'Mende', level: 'parish',
    aliases: ['Kaliiti', 'Kaliti', 'Wakiso Kaliti', 'Kaliti Estate'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Mbalala', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: ['Mbalala', 'Mukono Mbalala', 'Mbalala Mukono'],
    source: 'makaug_verified_location_override'
  },
  {
    // Mbalwa sits on the Namugongo side of Kira Municipality.
    name: 'Mbalwa', district: 'Wakiso', town: 'Kira', level: 'area',
    aliases: ['Mbalwa'],
    source: 'makaug_verified_location_override_20261010'
  },
  {
    // Hoima Road. Moderators pick Nkoowe itself as the town, not only as a
    // neighbourhood under Wakiso Town Council.
    name: 'Nkoowe', district: 'Wakiso', town: 'Nkoowe', level: 'town',
    aliases: ['Nkoowe', 'Nkowe', 'Nkoowe Town'],
    source: 'makaug_verified_location_override_20261020'
  },
  {
    // Housing estate in Kira, not a parish. No coordinates until a cited point.
    name: 'Shimoni Estate', district: 'Wakiso', town: 'Kira', level: 'area',
    aliases: ['Shimoni Estate', 'Shimoni', 'Kira Shimoni'],
    source: 'makaug_verified_location_override_20261010'
  },
  {
    // North of Gayaza. Not in the UBOS gazetteer. No coordinates until cited.
    name: 'Manyangwa', district: 'Wakiso', town: 'Gayaza', level: 'area',
    aliases: ['Manyangwa'],
    source: 'makaug_verified_location_override_20261010'
  },
  {
    // 28 Nov 2026: "Flat house for sale 330m kasangat jokorelera" came in
    // from staff and was held for "exact area and district". Kasangati is
    // often written without its last letter.
    name: 'Kasangati', district: 'Wakiso', town: 'Kasangati', level: 'town',
    aliases: ['Kasangati', 'Kasangat', 'Kasangati Town', 'Kasangati Town Council'],
    source: 'makaug_verified_location_override_20261128'
  },
  {
    // UBOS files Masooli as a Kasangati Town Council ward.
    name: 'Masooli', district: 'Wakiso', town: 'Kasangati', level: 'area',
    aliases: ['Masooli', 'Masoli'],
    source: 'makaug_verified_location_override_20261010'
  },
  {
    name: 'Maya', district: 'Wakiso', town: 'Nsangi', level: 'area',
    aliases: ['Maya', 'Maya Nsangi'], source: 'makaug_verified_location_override'
  },
  {
    // Keeps the existing kampala:kigowa key; "Kigoowa" is the common spelling.
    name: 'Kigowa', district: 'Kampala', town: 'Nakawa', level: 'area',
    aliases: ['Kigowa', 'Kigoowa'], source: 'makaug_verified_location_override'
  },
  {
    // 27 Oct 2026: two Mukono listings (MK-…3F73F8, MK-…B9466B) could not be
    // saved because "Kisowera" was not a known place. It is a village in Mpoma
    // parish, Nama sub-county, Mukono District (OSM schools near 0.4175,
    // 32.770). Town stays Mukono; Nama is the sub-county the Town dropdown
    // must also offer. No coordinates yet: map pins are a separate decision.
    name: 'Kisowera', district: 'Mukono', town: 'Mukono', level: 'area', subcounty: 'Nama',
    aliases: ['Kisowera'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Kigunga'], 'Mukono', 'Mukono'),
  ...rows(['Mayangayanga'], 'Mukono', 'Mukono'),

  // These names have more than one verified Uganda parent. Keeping one node
  // per parent makes an unqualified exact lookup ambiguous by construction;
  // a supplied district can still select the intended canonical node.
  {
    // Gobero sits in Kakiri sub-county. The search result is still "Gobero,
    // Wakiso": town stays Wakiso, and Kakiri is the sub-county the Town
    // dropdown must also offer.
    name: 'Gobero', district: 'Wakiso', town: 'Wakiso', level: 'area', subcounty: 'Kakiri',
    aliases: ['Gobero'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Gobero'], 'Mukono', 'Mukono'),
  ...rows(['Nakasajja'], 'Wakiso', 'Wakiso'),
  ...rows(['Nakasajja'], 'Mukono', 'Mukono'),
  ...rows(['Busika'], 'Kyankwanzi', 'Kyankwanzi'),
  ...rows(['Lugogo'], 'Kampala', 'Kampala'),
  ...rows(['Lugogo'], 'Nakasongola', 'Nakasongola'),

  // Dave's 1,019-place audit exposed five aliases for which the UBOS import
  // contained only one district instance. List every verified parent here so
  // the bare name is disambiguated instead of silently selecting one region.
  {
    name: 'Mateete', district: 'Kyenjojo', town: 'Butunduzi', level: 'parish',
    aliases: ['Mateete'], source: 'ubos_and_openstreetmap_verified_override'
  },
  {
    name: 'Mateete', district: 'Sembabule', town: 'Mateete', level: 'town',
    aliases: ['Mateete'], source: 'ubos_and_openstreetmap_verified_override'
  },
  {
    name: 'Migyera', district: 'Isingiro', town: 'Ruhiira', level: 'neighborhood',
    aliases: ['Migyera'], source: 'ubos_and_openstreetmap_verified_override'
  },
  {
    name: 'Migyera', district: 'Nakasongola', town: 'Migyera', level: 'town',
    aliases: ['Migyera', 'Migeera'], source: 'ubos_and_openstreetmap_verified_override'
  },
  {
    name: 'Labongo', district: 'Masindi', town: 'Labongo', level: 'parish',
    aliases: ['Labongo'], source: 'ubos_and_openstreetmap_verified_override'
  },
  {
    name: 'Kafu', district: 'Masindi', town: 'Kafu', level: 'area',
    aliases: ['Kafu', 'Kaffu', 'Masindi Kafu', 'Masindi Kaffu'],
    source: 'masindi_district_verified_override'
  },
  {
    name: 'Labongo', district: 'Kitgum', town: 'Kitgum', level: 'area',
    aliases: ['Labongo'], source: 'ubos_and_openstreetmap_verified_override'
  },
  {
    name: 'Labongo', district: 'Pader', town: 'Pader', level: 'area',
    aliases: ['Labongo'], source: 'openstreetmap_verified_override'
  },
  {
    name: 'Bukuuku', district: 'Nakaseke', town: 'Kaasangombe', level: 'parish',
    aliases: ['Bukuuku'], source: 'ubos_and_openstreetmap_verified_override'
  },
  {
    name: 'Bukuuku', district: 'Kabarole', town: 'Fort Portal', level: 'area',
    aliases: ['Bukuuku'], source: 'openstreetmap_verified_override'
  },
  {
    name: 'Kyeeya', district: 'Kamuli', town: 'Namwendwa', level: 'parish',
    aliases: ['Kyeeya'], source: 'ubos_verified_override'
  },
  {
    name: 'Kyeeya', district: 'Kyenjojo', town: 'Kyenjojo', level: 'area',
    aliases: ['Kyeeya'], source: 'openstreetmap_verified_override'
  },
  {
    name: 'Bushenyi-Ishaka', district: 'Bushenyi', town: 'Bushenyi-Ishaka', level: 'city',
    aliases: ['Bushenyi-Ishaka', 'Bushenyi Ishaka', 'Bushenyi-Ishaka Municipality'],
    source: 'ubos_verified_municipality_alias'
  },

  ...rows([
    'Kyampisi', 'Bukerere', 'Namilyango', 'Namataba',
    'Kasenge', 'Kabembe', 'Kojja', 'Kibuye'
  ], 'Mukono', 'Mukono'),

  // The census file this list is built from has no Luwero rows at all, so a
  // Luwero village was matched to its namesake elsewhere: two acres at
  // "Kikyusa town council, village Wabusana" went live under Lyantonde on
  // 15 Nov 2026. Kikyusa town council is in Bamunanika county, Luwero.
  ...rows(['Kikyusa', 'Wabusana'], 'Luwero', 'Kikyusa'),
  // 22 Nov 2026: land "via Kasana Luwero" was saved in King as Kasana,
  // Kayunga, the only Kasana the list knew. Kasana is Luwero's main town.
  ...rows(['Kasana'], 'Luwero', 'Luwero'),

  {
    // Written "Budo" as often as "Buddo" (King's College Budo).
    name: 'Buddo', district: 'Wakiso', town: 'Kyengera', level: 'neighborhood',
    aliases: ['Buddo', 'Budo', 'BUDDO WARD'],
    source: 'makaug_verified_location_override'
  },

  {
    // On the Bombo road between Maganjo and Kawanda, and not in the census
    // list. Kept at parish level: with the census Kagomas in Jinja, Kikuube
    // and Mubende the name on its own is still asked about, never guessed,
    // and now the right answer is one of those offered.
    name: 'Kagoma', district: 'Wakiso', town: 'Wakiso', level: 'parish',
    aliases: ['Kagoma'],
    source: 'makaug_verified_location_override'
  },

  ...rows(['Mpumudde', 'Walukuba', 'Kimaka', 'Mafubira'], 'Jinja', 'Jinja'),
  ...rows(['Nkoma', 'Malukhu', 'Namakwekwe', 'Wanale'], 'Mbale', 'Mbale'),
  ...rows(['Laroo'], 'Gulu', 'Gulu'),
  ...rows(['Oli', 'Mvara'], 'Arua', 'Arua'),
  ...rows(['Ojwina'], 'Lira', 'Lira'),
  ...rows(['Kamukuzi', 'Kakiika', 'Nyamityobora'], 'Mbarara', 'Mbarara'),
  ...rows(['Mpanga', 'Kagote'], 'Kabarole', 'Fort Portal'),
  ...rows(['Kahoora'], 'Hoima', 'Hoima'),

  ...rows(['Bombo', 'Wobulenzi'], 'Luwero'),
  ...rows(['Gombe'], 'Butambala'),
  ...rows(['Kalisizo', 'Mutukula'], 'Kyotera'),
  ...rows(['Kyazanga'], 'Lwengo'),
  ...rows(['Lukaya'], 'Kalungu'),
  ...rows(['Namayumba'], 'Wakiso'),
  ...rows(['Nkokonjeru'], 'Buikwe'),
  ...rows(['Kakira', 'Buwenge'], 'Jinja'),
  ...rows(['Mpondwe', 'Bwera'], 'Kasese'),
  ...rows(['Paidha'], 'Zombo'),
  ...rows(['Kihiihi'], 'Kanungu'),
  ...rows(['Kabuyanda'], 'Isingiro'),
  ...rows(['Kibingo'], 'Sheema'),
  ...rows(['Rwimi'], 'Bunyangabu'),
  ...rows(['Kyarusozi'], 'Kyenjojo'),
  ...rows(['Elegu'], 'Amuru'),
  ...rows(['Kalongo'], 'Agago'),

  ...rows(['Bughendera'], 'Bundibugyo'),
  ...rows(['Budiope East', 'Budiope West'], 'Buyende'),
  ...rows(['Aswa', 'Cereleno'], 'Gulu'),
  ...rows(['Bugahya', 'Buhaguzi'], 'Hoima'),
  ...rows(['Burahya'], 'Kabarole'),
  ...rows(['Bukonzo'], 'Kasese'),
  ...rows(['Buruuli', 'Budyebo'], 'Nakasongola'),
  ...rows(['Jonam'], 'Pakwach'),
  ...rows(['Rujumbura'], 'Rukungiri'),
  ...rows(['West Budama'], 'Tororo'),
  ...rows(['Kirombo'], 'Arua'),
  ...rows(['Myene'], 'Oyam'),
  ...rows(['Kicuumu'], 'Rwampara'),
  ...rows(['Kibinge'], 'Bukomansimbi'),

  // UBOS legacy spellings and worklist shorthand. The nationwide data remains
  // generated; these aliases reconcile names whose 2024 label has changed or
  // whose source probe omitted a county/division suffix.
  ...rows(['Bunyole'], 'Butaleja'),
  ...rows(['Kinkiizi'], 'Kanungu'),
  ...rows(['Chua'], 'Kitgum'),
  ...rows(['Kyaka'], 'Kyegegwa'),
  ...rows(['Bamunanika', 'Butuntumula', 'Kamira', 'Nyimbwa', 'Makulubita'], 'Luwero'),
  ...rows(['Kashari', 'Rwebikoona', 'Bwizibwera'], 'Mbarara'),
  ...rows(['Lwemiyaga', 'Mawogola', 'Ntuusi', 'Lugusulu', 'Lwebitakuli'], 'Sembabule'),
  ...rows(['Busembatya'], 'Bugweri'),
  ...rows(['Kikagati'], 'Isingiro'),
  ...rows(['Kichinjaji'], 'Soroti'),
  ...rows(['Ewuata', 'Dadamu', 'Manibe', 'Adumi', 'Pajulu', 'Oluko'], 'Arua'),
  ...rows(['Kabundaire'], 'Fort Portal City', 'Fort Portal'),
  ...rows(['Tula', 'Kanjokya', 'Kabega'], 'Kampala', 'Kampala'),
  ...rows(['Lunya', 'Nasuuti', 'Namumira', 'Nabbaale', 'Kome'], 'Mukono', 'Mukono'),
  ...rows(['Kyanamukaaka', 'Kabonera', 'Mukungwe'], 'Masaka'),
  ...rows(['Mukujju'], 'Tororo'),
  ...rows(['Ngetta'], 'Lira'),
  ...rows(['Nyaravur'], 'Nebbi'),
  ...rows(['Acholibur'], 'Pader'),
  ...rows(['Galiraaya'], 'Kayunga'),
  ...rows(['Kkingo'], 'Lwengo'),
  ...rows(['Bageza'], 'Mubende'),
  ...rows(['Nawaningi'], 'Iganga'),
  ...rows(['Cegere'], 'Apac'),
  ...rows(['Chawente'], 'Kwania'),
  ...rows(['Sidok'], 'Kaabong'),
  ...rows(['Lotuke'], 'Abim'),
  ...rows(['Kitholhu'], 'Kasese'),
  ...rows(['Rwentobo'], 'Ntungamo'),

  // 8 Oct 2026: "10 acres on sale at watuba … 17m each acre" was held because
  // "watuba" matched nothing. The place was never missing — the registry
  // carries it as *Wattuba*, in three districts, and agents write it with one
  // t as often as two. Nothing resolved, so the listing sat unsaved.
  //
  // These rows add the one-t spelling to the Wattuba entries that already
  // exist. They deliberately do NOT pick a district: there really are several
  // Wattubas, and the right behaviour is for intake to ask which one, not for
  // us to decide on an agent's behalf and put a property in the wrong part of
  // the country.
  //
  //   Wakiso    — Nangabo, Kyadondo; on Bombo road, ~2.5km from Kawanda and
  //               3km from Matugga. Coordinates verified against mapcarta and
  //               mindat; the gazetteer row had none.
  //   Kyankwanzi— the one older maps file under Kiboga, which Kyankwanzi was
  //               carved out of in 2010. Left without coordinates rather than
  //               borrowing Kiboga's, since the boundary is the whole question.
  //   Mityana   — Wattuba parish, Kikandwa.
  {
    name: 'Wattuba', district: 'Wakiso', town: 'Kasangati', level: 'neighborhood',
    aliases: ['Wattuba', 'Watuba', 'Watuuba', 'WATTUBA WARD'],
    lat: 0.43999, lng: 32.54015,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Wattuba', district: 'Kyankwanzi', town: 'Wattuba', level: 'neighborhood',
    aliases: ['Wattuba', 'Watuba', 'Watuuba', 'WATTUBA WARD'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Wattuba', district: 'Mityana', town: 'Kikandwa', level: 'parish',
    aliases: ['Wattuba', 'Watuba', 'Watuuba', 'WATTUBA'],
    source: 'makaug_verified_location_override'
  },

  // 20 Nov 2026: a pending land listing at "Kamuvobe, Mityana, Central" could
  // not be approved. Find set a pin, but the review desk said the location was
  // not recognised and blocked approval ("Canonical location confirmation is
  // required"). The UBOS parish/subcounty gazetteer never carried this village.
  // Coordinates are the GeoNames populated-place record 11551822
  // (0.42815, 32.11308), in Mityana District, Central Region. Agents also
  // write Kamuvoobe (the spelling on a nearby school address). The town is
  // Busimbi, the municipal division east of Mityana town, which this point sits
  // in / beside.
  {
    name: 'Kamuvobe', district: 'Mityana', town: 'Busimbi', level: 'neighborhood',
    aliases: ['Kamuvobe', 'Kamuvoobe', 'Kamuvobe Mityana', 'Kamuvoobe Mityana'],
    lat: 0.42815, lng: 32.11308,
    source: 'geonames_11551822'
  },

  // Same day: common Mityana spellings that the census writes with a doubled
  // letter, so a caption or a typed Find of the everyday form fell through to
  // the district and could not be auto-filled.
  {
    name: 'Kalangaalo', district: 'Mityana', town: 'Kalangaalo', level: 'parish',
    aliases: ['Kalangaalo', 'KALANGAALO', 'Kalangalo', 'Kalangalo Subcounty', 'Kalangalo Sub County'],
    source: 'makaug_verified_spelling_alias'
  },
  {
    // Keep the existing area pin from the detailed list (0.43, 32.09).
    name: 'Ttamu', district: 'Mityana', town: 'Mityana Town', level: 'area',
    aliases: ['Ttamu', 'Tamu', 'Tamu Division', 'Ttamu Division'],
    lat: 0.43, lng: 32.09,
    source: 'makaug_verified_spelling_alias'
  },
  {
    name: 'Ssekanyonyi', district: 'Mityana', town: 'Ssekanyonyi', level: 'neighborhood',
    aliases: ['Ssekanyonyi', 'SSEKANYONYI WARD', 'Sekanyonyi', 'Sekanyonyi Town'],
    source: 'makaug_verified_spelling_alias'
  },
  {
    // "Banda, Mityana" is Bbanda in Mityana, not Banda in Kampala.
    name: 'Bbanda', district: 'Mityana', town: 'Bbanda', level: 'neighborhood',
    aliases: ['Bbanda', 'BBANDA WARD', 'Banda', 'Banda Mityana'],
    source: 'makaug_verified_spelling_alias'
  },

  // 20 Nov 2026: a pasted Entebbe-road land advert said "Entebbe Kawuku"
  // and "Kawuku Entebbe" without a comma. Kawuku is already in the
  // catalogue (Wakiso, on the Entebbe Road corridor near Kisubi and
  // Nkumba). These aliases let the unpunctuated forms resolve. Town stays
  // Wakiso so existing rows are not re-parented; Entebbe is the nearby
  // municipality on the same road.
  {
    name: 'Kawuku', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Kawuku', 'Kawuku Entebbe', 'Entebbe Kawuku', 'Kawuku Bugiri', 'Bugiri Entebbe Road'],
    source: 'makaug_verified_spelling_alias'
  },
  {
    // The gazetteer already has Bussi (a Wakiso subcounty). Agents write
    // "Bussi Island". Coordinates are the GeoNames island record 234034
    // (0.04917, 32.32667), the same point Mapcarta and mindat use.
    name: 'Bussi', district: 'Wakiso', town: 'Bussi', level: 'subcounty',
    aliases: ['Bussi', 'BUSSI', 'Bussi Island'],
    lat: 0.04917, lng: 32.32667,
    source: 'geonames_234034'
  },

  // 30 Nov 2026: Fisher could not pin about 14 held cards because some
  // well-known places were missing from the neighbourhood list, or were in
  // it under the wrong town and with no coordinates (so the pin fell back
  // to the district headquarters).
  //
  // Kasawo, Nakifuma and Zirobwe were already in this file, but the bulk
  // helper parented the Mukono ones under town Mukono and none had a pin.
  // Coordinates: Wikipedia town articles, checked against OpenStreetMap
  // Nominatim (2026-11-30). Ziroobwe is the Luganda spelling used on the
  // Wikipedia article and on the Gayaza–Ziroobwe road.
  {
    name: 'Kasawo', district: 'Mukono', town: 'Kasawo', level: 'town',
    aliases: ['Kasawo', 'KASAWO', 'KASAWO WARD', 'KASAWO TOWN COUNCIL', 'Kasawo Town'],
    lat: 0.6800, lng: 32.8250,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Nakifuma', district: 'Mukono', town: 'Nakifuma', level: 'town',
    aliases: ['Nakifuma', 'NAKIFUMA', 'NAKIFUMA WARD', 'Nakifuma Town'],
    lat: 0.5408, lng: 32.7900,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Zirobwe', district: 'Luwero', town: 'Zirobwe', level: 'town',
    aliases: ['Zirobwe', 'Ziroobwe', 'ZIROBWE', 'Zirobwe Town', 'Ziroobwe Town'],
    lat: 0.6831, lng: 32.7011,
    source: 'makaug_verified_location_override'
  },

  // Kayunga the district headquarters cannot be saved as a neighbourhood
  // under the key kayunga:kayunga — that key is the district node. The
  // gazetteer already has Kayunga Central (the town-council ward). Give it
  // a pin and the everyday "Kayunga Town" spellings so staff can pick it.
  // Coordinates: Wikipedia "Kayunga", checked against Nominatim (0.7012,
  // 32.9035) on 2026-11-30.
  {
    name: 'Kayunga Central', district: 'Kayunga', town: 'Kayunga', level: 'neighborhood',
    aliases: [
      'Kayunga Central', 'KAYUNGA CENTRAL WARD',
      'Kayunga Town', 'Kayunga Town Council', 'Kayunga TC'
    ],
    lat: 0.7033, lng: 32.9036,
    source: 'makaug_verified_location_override'
  },

  // Village on the Mukono–Kayunga road, about 13 km north of Mukono town.
  // Not in the UBOS gazetteer under Mukono (other Kiyungas are in Kaliro,
  // Kamuli and Luuka). Coordinates: OpenStreetMap Nominatim village
  // "Kiyunga, Mukono" (0.4677, 32.7510) on 2026-11-30.
  {
    name: 'Kiyunga', district: 'Mukono', town: 'Kiyunga', level: 'area',
    aliases: ['Kiyunga', 'Kiyunga Mukono', 'Mukono Kiyunga', 'Mukono-Kiyunga'],
    lat: 0.4677, lng: 32.7510,
    source: 'makaug_verified_location_override'
  },

  // A different Kayunga: the settlement on the Nansana–Busunju / Hoima
  // Road approach, just before Wakiso town ("Kayunga - Before Wakiso
  // Town"). Bare "Kayunga" without a district still resolves to Kayunga
  // district, not this village. Coordinates: OpenStreetMap Nominatim
  // town "Kayunga, Wakiso" (0.3966, 32.4987) on 2026-11-30.
  {
    name: 'Kayunga', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: [
      'Kayunga', 'Kayunga Wakiso', 'Kayunga before Wakiso',
      'Kayunga Before Wakiso Town', 'Kayunga Kumbuzi'
    ],
    lat: 0.3966, lng: 32.4987,
    source: 'makaug_verified_location_override'
  },

  // 30 Nov 2026: Fisher held three cards because these places were missing
  // from the neighbourhood list, or the everyday spelling did not resolve.
  //
  // Kigumbya is the spelling staff used. OpenStreetMap records the same
  // Mukono villages as Kigombya North and Kigombya South, just east of
  // Mukono town on the Jinja–Kampala / Kigombya–Seeta road (Mukono District
  // DDP). There is no Nominatim or GeoNames settlement named Kigumbya in
  // Mukono or along Kayunga Road. Pin: midpoint of the two OSM village
  // nodes, Nominatim 2026-11-30 — Kigombya North node 9430864149
  // (0.3527965, 32.7740443) and Kigombya South node 9430864150
  // (0.3484617, 32.7798983).
  {
    name: 'Kigumbya', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: [
      'Kigumbya', 'Kigombya', 'Kigombya North', 'Kigombya South',
      'Kigumbya Mukono', 'Kigombya Mukono', 'Mukono Kigumbya', 'Mukono Kigombya'
    ],
    lat: 0.3506, lng: 32.7770,
    source: 'makaug_verified_location_override'
  },

  // Busiisi already existed in the detailed list under Hoima Town, but only
  // under the official double-i spelling, so "Busisi" (the everyday
  // spelling on held cards) did not resolve. Pin: midpoint of the two OSM
  // village nodes, Nominatim 2026-11-30 — Busisi East node 9755455623
  // (1.4138259, 31.3422182) and Busiisi West node 9755455627
  // (1.4213776, 31.3367458). This is the settlement, not Hoima district
  // headquarters (1.434, 31.352) and not the wider Busiisi Division
  // centroid.
  {
    name: 'Busisi', district: 'Hoima', town: 'Hoima Town', level: 'area',
    aliases: [
      'Busisi', 'Busiisi', 'Busisi East', 'Busiisi West', 'Busisi West',
      'Busiisi East', 'Busiisi Division', 'Busisi Division', 'Busisi Hoima',
      'Busiisi Hoima'
    ],
    lat: 1.4176, lng: 31.3395,
    source: 'makaug_verified_location_override'
  },

  // Lake Kyaninga area, just north of Fort Portal in Kabarole. Pin: OSM
  // Nominatim centroid of way 139189970 "Lake Kyaninga" (0.7015420,
  // 30.2971242) on 2026-11-30, checked against GeoNames 230401
  // (0.70074, 30.29746). Not Fort Portal headquarters (0.671, 30.254).
  {
    name: 'Kyaninga', district: 'Kabarole', town: 'Fort Portal', level: 'area',
    aliases: [
      'Kyaninga', 'Lake Kyaninga', 'Kyaninga Lodge', 'Kyaninga Fort Portal',
      'Fort Portal Kyaninga'
    ],
    lat: 0.7015, lng: 30.2971,
    source: 'makaug_verified_location_override'
  },

  // 1 Dec 2026: Fisher held MK-…345FEA (Kalagala Estate plots, UGX 30M per
  // plot) because Kalagala was missing under Mukono, so Approve returned
  // "Canonical location confirmation is required before approval" and the
  // caption facts panel resolved the name to Masaka's Kalagala. Pin: OSM
  // Nominatim village node 9413099011 "Kalagala, Mukono, Central Region,
  // Uganda" (0.4674874, 32.7030045) on 2026-12-01, ISO3166-2 UG-108 (Mukono
  // District). Not Kasangati in Wakiso (0.434, 32.61) and not the Kalagala
  // wards in Masaka or Buikwe.
  {
    name: 'Kalagala', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: [
      'Kalagala', 'Kalagala Estate', 'Kalagala Mukono', 'Mukono Kalagala',
      'Kalagala Estate Mukono', 'Kalagala, Mukono'
    ],
    lat: 0.4675, lng: 32.7030,
    source: 'makaug_verified_location_override'
  },

  // 5 Dec 2026 (MC-10): Fisher held listings because these places were
  // missing, or the everyday spelling did not resolve, so Approve returned
  // "Canonical location confirmation is required before approval". Pins come
  // from OpenStreetMap Nominatim on 2026-12-05 where OSM has the place. Where
  // OSM has no node for the place the pin is the parent town centre, so the
  // map shows the right town and staff can move it when the exact spot is known.

  // Karungi (10 acres, Nakasongola). No OSM node in Nakasongola (the only
  // Karungi in OSM is in Kibaale), so the pin is Nakasongola town, OSM node
  // 1655924498 (1.3165, 32.4652).
  {
    name: 'Karungi', district: 'Nakasongola', town: 'Nakasongola', level: 'area',
    aliases: ['Karungi', 'Karungi Nakasongola', 'Nakasongola Karungi'],
    lat: 1.3165, lng: 32.4652,
    source: 'makaug_verified_location_override'
  },
  // Bulaamu estate along Mityana Road. No OSM node; pin is Mityana town.
  {
    name: 'Bulaamu', district: 'Mityana', town: 'Mityana', level: 'area',
    aliases: ['Bulaamu', 'Bulaamu Estate', 'Bulaamu Mityana', 'Mityana Bulaamu', 'Bulaamu Mityana Road'],
    lat: 0.568, lng: 32.21,
    source: 'makaug_verified_location_override'
  },
  // Kyesiga in Hoima city. OSM only has Kyesiga A and B in Kyegegwa, not
  // Hoima, so the pin is Hoima town centre.
  {
    name: 'Kyesiga', district: 'Hoima', town: 'Hoima Town', level: 'area',
    aliases: ['Kyesiga', 'Kyesiga Hoima', 'Hoima Kyesiga', 'Kyesiga Hoima City'],
    lat: 1.434, lng: 31.352,
    source: 'makaug_verified_location_override'
  },
  // Butiki, Jinja. Pin: OSM village node 9435910796 "Butiki-mataala LC I",
  // Jinja City (0.4810471, 33.1847149), on the Jinja-Kamuli road.
  {
    name: 'Butiki', district: 'Jinja', town: 'Jinja Town', level: 'area',
    aliases: ['Butiki', 'Butiki Jinja', 'Jinja Butiki', 'Butiki Mataala', 'Butiki-Mataala', 'Butiki Kyekidde'],
    lat: 0.4810, lng: 33.1847,
    source: 'makaug_verified_location_override'
  },
  // Luunga estate, "LUUNGA - WAKISO". Wakiso district's only Luunga in OSM is
  // the village in Entebbe (Entebbe Municipality is in Wakiso district): node
  // 2229118200 (0.1370237, 32.5869164). The other Luunga in OSM is in Masaka.
  {
    name: 'Luunga', district: 'Wakiso', town: 'Entebbe', level: 'area',
    aliases: ['Luunga', 'Luunga Estate', 'Luunga Wakiso', 'Wakiso Luunga', 'Luunga Entebbe', 'Luunga Estate Wakiso'],
    lat: 0.1370, lng: 32.5869,
    source: 'makaug_verified_location_override'
  },
  // Mukono-Kayunga road, north of Mukono. Kitwe: OSM village node
  // 9417498197 "Kitwe, Mukono" (0.6430274, 32.8016415), next to Kasawo.
  // Lusanje and Kyamujumbi have no OSM node, so their pin is Kasawo town.
  {
    name: 'Kitwe', district: 'Mukono', town: 'Kasawo', level: 'area',
    aliases: ['Kitwe', 'Kitwe Mukono', 'Mukono Kitwe', 'Kitwe Kayunga Road', 'Kitwe Mukono Kayunga Road'],
    lat: 0.6430, lng: 32.8016,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Lusanje', district: 'Mukono', town: 'Kasawo', level: 'area',
    aliases: ['Lusanje', 'Lusanje Mukono', 'Mukono Lusanje', 'Lusanje Kayunga Road'],
    lat: 0.68, lng: 32.825,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kyamujumbi', district: 'Mukono', town: 'Kasawo', level: 'area',
    aliases: ['Kyamujumbi', 'Kyamujumbi Mukono', 'Mukono Kyamujumbi', 'Kyamujumbi Kayunga Road'],
    lat: 0.68, lng: 32.825,
    source: 'makaug_verified_location_override'
  },
  // Namalili is a spelling of the existing Namaliri parish under Kasawo in
  // Mukono. Same key (mukono:namaliri), so no duplicate row. Pin: OSM village
  // node 9417498215 "Namaliri, Mukono" (0.6313929, 32.8385063).
  {
    name: 'Namaliri', district: 'Mukono', town: 'Kasawo', level: 'parish',
    aliases: ['Namaliri', 'NAMALIRI', 'Namalili', 'Namalili Mukono', 'Mukono Namalili', 'Namaliri Mukono'],
    lat: 0.6314, lng: 32.8385,
    source: 'makaug_verified_location_override'
  },
  // "Jeza, Mityana Road" is spelt Jjeza in the official list (Muduma parish,
  // Mpigi district; OSM village node 9658394244 "Jjeza B", 0.3605090,
  // 32.2769710, about 5 km off Mityana Road). Same key (mpigi:jjeza), so one
  // row with Jeza as an alias. No source puts a Jeza inside Mityana district.
  // "along mityana road jezza" (17 Dec 2026): Jezza is how agents spell it too.
  {
    name: 'Jjeza', district: 'Mpigi', town: 'Muduma', level: 'parish',
    aliases: ['Jjeza', 'JJEZA', 'Jeza', 'Jezza', 'Jjezza', 'Jeza Mpigi', 'Jjeza Mpigi', 'Jezza Mpigi', 'Jeza Mityana Road', 'Jjeza Mityana Road', 'Jezza Mityana Road'],
    lat: 0.3605, lng: 32.2770,
    source: 'makaug_verified_location_override'
  },
  // Kampala CBD is the Central Division. Same key (kampala:kampala central).
  {
    name: 'Kampala Central', district: 'Kampala', town: 'Central', level: 'town',
    aliases: ['Kampala Central', 'Kampala CBD', 'CBD', 'Kampala Central Business District', 'Central Business District', 'Kampala Central Division', 'Kampala Central Division'],
    lat: 0.3136, lng: 32.5811,
    source: 'makaug_verified_location_override'
  },
  // 5 Dec 2026: Nakirebe, off Masaka Road beside Maya. OSM village node
  // 9660234439 (0.2559836, 32.4117345) is in Mpigi District. Maya is Wakiso.
  // Town is Mpigi Town (Masaka Road, just before Mpigi town centre). It is
  // also listed under Nkozi in the staff dropdowns (subcounty), because that
  // is the town Fisher files it under. The first ship put town: 'Mpigi', which
  // is a different dropdown from 'Mpigi Town', so staff could not find it.
  {
    name: 'Nakirebe', district: 'Mpigi', town: 'Mpigi Town', subcounty: 'Nkozi', level: 'area',
    aliases: ['Nakirebe', 'Nakirebe Mpigi', 'Mpigi Nakirebe', 'Nakirebe Maya', 'Maya Nakirebe', 'Nakirebe Masaka Road', 'Nakirebe Nkozi'],
    lat: 0.2560, lng: 32.4117,
    source: 'makaug_verified_location_override'
  },

  // 13 Dec 2026: Fisher held listing ...2D8BDF because Kigumbya was only known
  // in Mukono. There is also a Kigumbya village in Kamira Sub-County, Luwero
  // District (Uganda Police Force, 1 Apr 2026: "Kigumbya Village, Kamira
  // Sub-County, Luwero District"; the schools list files KIGUMBYA P.S under
  // LUWERO / BAMUNANIKA / KAMIRA). The Mukono entry stays as it is, so a bare
  // "Kigumbya" with no district still resolves to Mukono. OpenStreetMap and
  // GeoNames have no node for the Luwero village, so the pin is Kamira
  // village, OSM node 3315059248 "Kamira, Luweero" (0.9553629, 32.6804325).
  {
    name: 'Kigumbya', district: 'Luwero', town: 'Kamira', level: 'area',
    aliases: [
      'Kigumbya', 'Kigombya', 'Kigumbya Luwero', 'Kigombya Luwero',
      'Luwero Kigumbya', 'Kigumbya Luweero', 'Kigumbya Kamira', 'Kamira Kigumbya'
    ],
    lat: 0.9554, lng: 32.6804,
    source: 'makaug_verified_location_override'
  },

  // 30 Dec 2026: Kabunyata is in Kamira, Luwero District. GeoNames 232939
  // places the settlement at 1.05000, 32.71667.
  {
    name: 'Kabunyata', district: 'Luwero', town: 'Kamira', level: 'area',
    aliases: [
      'Kabunyata', 'Kabunyata Luwero', 'Luwero Kabunyata', 'Kabunyata Luweero',
      'Luweero Kabunyata', 'Kabunyata Kamira', 'Kamira Kabunyata'
    ],
    lat: 1.0500, lng: 32.7167,
    source: 'makaug_verified_location_override'
  },

  // Adverts commonly say "Buvuma Island". Reuse the existing county location
  // and offer it under the default Buvuma town as well as its previous town.
  {
    name: 'Buvuma Islands', district: 'Buvuma', town: 'Buvuma', subcounty: 'Buvuma Islands', level: 'county',
    aliases: [
      'Buvuma Islands', 'BUVUMA ISLANDS COUNTY', 'Buvuma Island',
      'Buvuma Island Buvuma', 'Buvuma Islands Buvuma', 'Buvuma Main Island', 'Bavuma Island', 'Buvuma Island Mukono'
    ],
    // The middle of the main island, for the map.
    lat: 0.2160, lng: 33.2947,
    source: 'makaug_verified_location_override'
  },

  // OpenStreetMap node 639120175: Konge is a suburb in Makindye, Kampala.
  {
    name: 'Konge', district: 'Kampala', town: 'Makindye', level: 'area',
    aliases: [
      'Konge', 'Konge Hill', 'Upper Konge', 'Upper Konge (Konge Hill)',
      'Lower Konge', 'Konge Kampala', 'Konge Makindye'
    ],
    lat: 0.2682646, lng: 32.6058578,
    source: 'openstreetmap_verified_override'
  },

  // 31 Dec 2026: Koranorya is a neighbourhood (and ward) of Kakiika Division,
  // Mbarara City, named after Koranorya Market (Wikipedia, "Kakiika Division").
  // It sits beside Migamba and Rwemigyina. Filed with Kakiika under the
  // Mbarara town, like the Kakiika override above. MK-20261231-E3C872 was
  // rejected because the place could not be picked.
  {
    name: 'Koranorya', district: 'Mbarara', town: 'Mbarara', level: 'area',
    aliases: [
      'Koranorya', 'Koranorya Market', 'Koranorya Ward', 'Koranonya', 'Koranora',
      'Koranorya Mbarara', 'Mbarara Koranorya', 'Koranorya Mbarara City'
    ],
    source: 'makaug_verified_location_override'
  },

  // 31 Dec 2026: "Mile 1, Mbarara City" is used as a place name in adverts
  // (MK-20261231-160BDD, "3 bedroom house for sale ... at Mile 1, Mbarara
  // City"). Mbarara names roadside places by mile, like Mile 3 at Ruharo and
  // Mile 12 on the Ibanda road. Filed under the Mbarara town.
  {
    name: 'Mile 1', district: 'Mbarara', town: 'Mbarara', level: 'area',
    aliases: [
      'Mile 1', 'Mile One', 'Mile-1', 'Mile1',
      'Mile 1 Mbarara', 'Mbarara Mile 1', 'Mile 1 Mbarara City', 'Mile One Mbarara'
    ],
    source: 'makaug_verified_location_override'
  },

  // ---------------------------------------------------------------------
  // 1 Jan 2027: places our own adverts name and the site did not know. King
  // refuses an area that is not on this list, so those listings stayed on
  // "Wakiso" or "Jinja", or went to a village of the same name in another
  // district: "Wakiso Bulondo, kyapa mu ngalo" was live in Kyapa, Kasese.
  // Each is in the district its adverts give. No point where nobody gave one.
  // ---------------------------------------------------------------------
  {
    name: 'Namulanda', district: 'Wakiso', town: 'Kajjansi', level: 'area',
    aliases: ['Namulanda', 'Namulanda Lutembe', 'Lutembe Namulanda'],
    source: 'makaug_verified_location_override'
  },
  {
    // By the lake below Namulanda, and written on its own: "plots at Lutembe next
    // to Ebony Shores". It keeps its own name.
    name: 'Lutembe', district: 'Wakiso', town: 'Kajjansi', level: 'area',
    aliases: ['Lutembe', 'Lutembe Estate', 'Lutembe Beach', 'Lutembe Bay', 'Lutembe Wakiso'],
    source: 'makaug_verified_location_override'
  },
  {
    // The Banda off Hoima Road beside Wakiso town ("Wakiso Banda estate, 1.5km
    // from the main Hoima road", "Bbanda Katubwe"): Bbanda parish, Mende. Ten
    // adverts for it were live in Banda, Kampala. A bare "Banda" stays Kampala's.
    name: 'Bbanda', district: 'Wakiso', town: 'Mende', level: 'area',
    aliases: [
      'Bbanda', 'Wakiso Bbanda', 'Bbanda Wakiso', 'Wakiso Banda', 'Banda Wakiso', 'Banda Katubwe', 'Bbanda Katubwe',
      'Wakiso Town Banda', 'Banda Bugga', 'Banda Namusera Estate'
    ],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Baka', district: 'Wakiso', town: 'Mende', level: 'area',
    aliases: ['Baka', 'Bakka', 'Baaka', 'Wakiso Baka', 'Wakiso Bakka', 'Baka Wakiso', 'Bakka Wakiso'],
    source: 'makaug_verified_location_override'
  },
  {
    // Bukasa on Ssentema Road, beside Temangalo. A bare "Bukasa" stays the one
    // in Makindye, Kampala (six of these were live there).
    name: 'Bukasa', district: 'Wakiso', town: 'Wakiso', level: 'parish',
    aliases: [
      'Bukasa', 'Bukasa Wakiso', 'Wakiso Bukasa', 'Bukasa Sentema Road', 'Bukasa Ssentema Road', 'Bukasa Ssentema',
      'Bukasa Sentema', 'Bukasa Temangalo', 'Bukasa Temangalo Estate', 'Temangalo', 'Temangalo Bukasa'
    ],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Lukwanga', district: 'Wakiso', town: 'Wakiso', level: 'parish',
    aliases: ['Lukwanga', 'Lukwanga Gimbo', 'Gimbo', 'Gimbo Estate', 'Wakiso Gimbo'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Bulondo', 'Namasanga', 'Mubango', 'Kikokiro', 'Kasaje'], 'Wakiso', 'Wakiso'),
  {
    // "Kona" alone is also Luganda for a corner ("kona plot"), so the name is
    // only read together with Wakiso.
    name: 'Wakiso Kona', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Wakiso Kona', 'Kona Wakiso', 'Wakiso Koona', 'Koona Wakiso', 'Kona Hoima Road'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Buyera', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: ['Buyera', 'Wakiso Buyera', 'Buyera Temangalo'],
    source: 'makaug_verified_location_override'
  },
  {
    // Four other districts have a Kakunyu, so the bare name is still asked about.
    name: 'Kakunyu', district: 'Wakiso', town: 'Wakiso', level: 'parish',
    aliases: ['Kakunyu', 'Wakiso Kakunyu', 'Kakunyu Wakiso', 'Namusera Kakunyu', 'Kakunyu Namusera', 'Kakunyu Musisi'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Nakuwadde', district: 'Wakiso', town: 'Wakiso', level: 'area',
    aliases: [
      'Nakuwadde', 'Nankuwadde', 'Nakuwade', 'Nnakuwadde', 'Bulenga Nakuwadde', 'Nakuwadde Bulenga',
      'Nakuwadde Ssentema Road', 'Nankuwadde Ssentema Road'
    ],
    source: 'makaug_verified_location_override'
  },
  {
    // On the Masaka road after Nsangi. An agent's flat there could not be
    // found by its place, and two houses were live in Kampala and Masaka.
    name: 'Namagoma', district: 'Wakiso', town: 'Kyengera', level: 'area',
    aliases: ['Namagoma', 'Namagoma Town', 'Namagoma Masaka Road', 'Namagoma Nsangi', 'Nsangi Namagoma'],
    source: 'makaug_verified_location_override'
  },
  {
    // "40 decimals, Kasangati road, Namavundu" was live in Namavundu, Namutumba.
    name: 'Namavundu', district: 'Wakiso', town: 'Kasangati', level: 'area',
    aliases: ['Namavundu', 'Kasangati Namavundu', 'Namavundu Kasangati', 'Namavundu Gayaza'],
    source: 'makaug_verified_location_override'
  },
  {
    // Off Entebbe road between Kitende and Akright City, not the parish of
    // that name in Kiringente, Mpigi, where all four adverts for it were.
    name: 'Sekiwunga', district: 'Wakiso', town: 'Kajjansi', level: 'area',
    aliases: [
      'Sekiwunga', 'Ssekiwunga', 'Kitende Sekiwunga', 'Bwebajja Sekiwunga', 'Sekiwunga Bwebajja',
      'Sekiwunga Entebbe Road', 'Sekiwunga Akright'
    ],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Katooke', district: 'Wakiso', town: 'Nansana', level: 'area',
    aliases: ['Katooke', 'Nansana Katooke', 'Katooke Nansana', 'Katooke Nabweru', 'Kisimu Katooke', 'Katooke Wakiso'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kitovu', district: 'Wakiso', town: 'Kajjansi', level: 'parish',
    aliases: [
      'Kitovu', 'Kitovu Entebbe Road', 'Kitovu Nalubudde', 'Kitovu Nalubude', 'Nalubudde', 'Nalubude',
      'Entebbe Road Kitovu', 'Entebbe Road Nalubude'
    ],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Ziru', district: 'Wakiso', town: 'Kajjansi', level: 'area',
    aliases: ['Ziru', 'Ziiru', 'Ziru Bukasa', 'Ziiru Bukasa', 'Ziiru Bukasa Estate'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kibuye', district: 'Kampala', town: 'Makindye', level: 'area',
    aliases: ['Kibuye', 'Kibuye Kampala', 'Kibuye Ndeeba', 'Kibuye Ndeba', 'Kibuye Roundabout'],
    lat: 0.2936, lng: 32.5757,
    source: 'makaug_verified_location_override'
  },
  {
    // In Busabala parish, off the Salaama and Busabala roads: the Monitor's page on
    // renting there puts it in Wakiso, 13 km from the centre of Kampala.
    name: 'Kabuuma', district: 'Wakiso', town: 'Makindye Ssabagabo', level: 'area',
    aliases: ['Kabuuma', 'Kabuuma Busabala', 'Kabuuma Zone', 'Kabuuma Wakiso'],
    source: 'makaug_verified_location_override'
  },

  // Mukono
  {
    // The town on the Katosi road. Three adverts that said "Mukono Kisoga,
    // along Katosi Rd" were live in Kisoga, Gomba.
    name: 'Kisoga', district: 'Mukono', town: 'Ntenjeru-Kisoga', level: 'town',
    aliases: ['Kisoga', 'KISOGA WARD', 'Kisoga Town', 'Mukono Kisoga', 'Kisoga Mukono', 'Kisoga Katosi Road', 'Kisoga Kalagala', 'Kisoga Ntanzi'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kyetume', district: 'Mukono', town: 'Nakisunga', level: 'area',
    aliases: ['Kyetume', 'Kyetume Town', 'Mukono Kyetume', 'Kyetume Mukono', 'Kyetume Katosi Road'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Nsambwe', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: ['Nsambwe', 'Nsambwe Estate', 'Mukono Nsambwe', 'Mukono Nsambye', 'Nsambye Mukono'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Ndeese', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: ['Ndeese', 'Ndese', 'Ndeese Town', 'Ndese Town', 'Mukono Ndeese'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kyungu', district: 'Mukono', town: 'Mukono', level: 'area',
    aliases: ['Kyungu', 'Mukono Kyungu', 'Kyungu Mukono', 'Kyungu Estate'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Wantoni', 'Ngandu'], 'Mukono', 'Mukono'),

  // Luwero
  {
    // Kalagala on the Gayaza-Zirobwe road, beside Busiika. A bare "Kalagala"
    // stays the one in Mukono.
    name: 'Kalagala', district: 'Luwero', town: 'Busiika', level: 'parish',
    aliases: ['Kalagala', 'Kalagala Luwero', 'Kalagala Luweero', 'Kalagala Gayaza Road', 'Kalagala Zirobwe Road', 'Kalagala Zirobwe'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Nambeere', 'Buzibwera', 'Bukalasa', 'Kalukoma'], 'Luwero', 'Luwero'),

  // Jinja
  {
    // Budondo is in Jinja City's northern division ("Budondo Sub County,
    // Mafubira Sub County and Bugembe Town Council formed the Northern
    // Division", Jinja district plan III). A Nile-side advert for it was live
    // in the Budondo parish in Luuka.
    name: 'Budondo', district: 'Jinja', town: 'Jinja North', level: 'area',
    aliases: ['Budondo', 'Budondo Jinja', 'Jinja Budondo', 'Budondo Jinja City'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Wakalenge', 'Nakabango', 'Kyamagwa', 'Kivubuka', 'Wabulenga', 'Muguluka', 'Nsenga'], 'Jinja', 'Jinja North'),

  // Mbarara. "Nkokonjeru" alone stays the town in Buikwe.
  {
    name: 'Nkokonjeru', district: 'Mbarara', town: 'Mbarara', level: 'neighborhood',
    aliases: ['Nkokonjeru', 'Nkokonjeru Mbarara', 'Mbarara Nkokonjeru', 'Nkokonjeru Mbarara City', 'Nkokojeru Estate', 'Mbarara Nkokojeru'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kijungu', district: 'Mbarara', town: 'Mbarara', level: 'neighborhood',
    aliases: ['Kijungu', 'Omukijungu', 'Kijungu Mbarara', 'Kijungu Calvary', 'Omukijungu Calvary'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Nyakisharara', 'Rwobuyenje'], 'Mbarara', 'Mbarara'),

  // Hoima and Kikuube
  {
    name: 'Kijungu', district: 'Hoima', town: 'Hoima Town', level: 'neighborhood',
    aliases: ['Kijungu', 'Kijungu Hoima', 'Hoima Kijungu'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Hohwa'], 'Hoima', 'Hoima Town'),
  {
    name: 'Kizinga', district: 'Kikuube', town: 'Kikuube', level: 'neighborhood',
    aliases: ['Kizinga', 'Kizinga Cell', 'Kizinga Kikuube', 'Kikuube Kizinga'],
    source: 'makaug_verified_location_override'
  },

  // Mpigi and Mityana
  {
    // One place with two spellings and two entries: the census writes Muduma,
    // the road signs and the adverts Muduuma. On the Mityana road before Jjeza.
    name: 'Muduuma', district: 'Mpigi', town: 'Mpigi Town', level: 'area',
    aliases: ['Muduuma', 'Muduma', 'Muduma Town', 'Muduuma Town', 'Muduma Mityana Road', 'Muduuma Mityana Road', 'Mpigi Muduma'],
    lat: 0.346, lng: 32.305,
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Kampiringisa', district: 'Mpigi', town: 'Kammengo', level: 'area',
    aliases: ['Kampiringisa', 'Kampilingisa', 'Kammengo Kampiringisa', 'Kamengo Kampilingisa', 'Mpigi Kampiringisa'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Bubuule'], 'Mpigi', 'Mpigi Town'),
  ...rows(['Buwalula'], 'Mityana', 'Mityana'),

  // Further out
  {
    name: 'Busajjabwankuba', district: 'Mbale', town: 'Mbale', level: 'area',
    aliases: ['Busajjabwankuba', 'Busajabwankuba', 'Busajjabwankuba Mbale'],
    source: 'makaug_verified_location_override'
  },
  {
    name: 'Musita', district: 'Mayuge', town: 'Mayuge', level: 'area',
    aliases: ['Musita', 'Musita Lugolole', 'Musita Mayuge', 'Musita Trading Centre'],
    source: 'makaug_verified_location_override'
  },
  ...rows(['Pajengo'], 'Nwoya', 'Nwoya')
];

module.exports = {
  CURATED_UGANDA_LOCATION_OVERRIDES
};
