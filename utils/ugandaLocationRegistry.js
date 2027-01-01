const { DISTRICTS } = require('./constants');
const administrativeGazetteer = require('./ugandaLocationGazetteer.generated.json');
const { CURATED_UGANDA_LOCATION_OVERRIDES } = require('./ugandaLocationOverrides');
const { kampalaTownFor } = require('./kampalaDivisions');
const { UGANDA_AREA_CENTROIDS } = require('./ugandaAreaCentroids');
const {
  freeTextLocationQueryAttempts: sharedFreeTextLocationQueryAttempts,
  isRoadOrPremiseNoisePart,
  locationQueryAttempts: sharedLocationQueryAttempts,
  normalizeLocationQueryCandidates: sharedNormalizeLocationQueryCandidates
} = require('./locationQueryNormalization');

// A hand-typed centre that turns out to be wrong is corrected here, and its
// old point goes into utils/formerAreaCentres.js, so that listings pinned on
// it are moved and a new one is not put back there. 1 Jan 2027: fourteen were
// 1.5 to 5 km out (Namugongo on Naalya, Muyenga and Buziga towards Makindye,
// Najjera on Kungu, Nsangi and Bujuuko off their roads).
const DETAILED_LOCATIONS = [
  { name: 'Kampala', district: 'Kampala', level: 'district', lat: 0.3476, lng: 32.5825, aliases: ['Kampala', 'Kampala City', 'Central Kampala'] },
  { name: 'Nakasero', district: 'Kampala', lat: 0.318, lng: 32.582 },
  // Kololo's own centre (Kololo hill). Until 8 Dec 2026 this was 0.356, 32.612,
  // Ntinda's: 37 Kololo listings sat on Ntinda on the map, and two Kololo
  // offices were offered as "100 m from Ntinda".
  { name: 'Kololo', district: 'Kampala', lat: 0.33, lng: 32.595 },
  { name: 'Old Kampala', district: 'Kampala', lat: 0.313, lng: 32.569 },
  { name: 'Makerere', district: 'Kampala', lat: 0.335, lng: 32.568 },
  { name: 'Wandegeya', district: 'Kampala', lat: 0.336, lng: 32.57 },
  { name: 'Nakawa', district: 'Kampala', lat: 0.334, lng: 32.61 },
  { name: 'Ntinda', district: 'Kampala', lat: 0.357, lng: 32.612 },
  { name: 'Naguru', district: 'Kampala', lat: 0.338, lng: 32.611 },
  { name: 'Bukoto', district: 'Kampala', lat: 0.346, lng: 32.591, aliases: ['Bukoto', 'Bukotto'] },
  { name: 'Kisaasi', district: 'Kampala', lat: 0.364, lng: 32.589, aliases: ['Kisaasi', 'Kisasi'] },
  { name: 'Kyanja', district: 'Kampala', lat: 0.384, lng: 32.596, aliases: ['Kyanja', 'Komamboga Kyanja'] },
  // "Plot for sale in komambaga", on a broker's video (31 Dec 2026).
  { name: 'Komamboga', district: 'Kampala', lat: 0.394, lng: 32.598, aliases: ['Komamboga', 'Komambaga', 'Komambogo'] },
  { name: 'Kiwatule', district: 'Kampala', lat: 0.372, lng: 32.625 },
  { name: 'Bugolobi', district: 'Kampala', lat: 0.317, lng: 32.612 },
  { name: 'Makindye', district: 'Kampala', lat: 0.2792, lng: 32.5864 },
  // Approximate area pin at Kizungu Secondary School (Makindye, Kampala).
  { name: 'Kizungu', district: 'Kampala', town: 'Makindye', level: 'neighborhood', lat: 0.276, lng: 32.590, aliases: ['Kizungu', 'Makindye Kizungu', 'Kizungu Makindye'] },
  { name: 'Muyenga', district: 'Kampala', lat: 0.2939, lng: 32.6114 },
  { name: 'Ggaba', district: 'Kampala', lat: 0.2564, lng: 32.6361, aliases: ['Ggaba', 'Gaba'] },
  // "Muyenga, kasanga, Nsambya and Makindye" (23 Dec 2026): Kansanga, as it is often typed.
  { name: 'Kansanga', district: 'Kampala', lat: 0.289, lng: 32.607, aliases: ['Kansanga', 'Kasanga'] },
  { name: 'Buziga', district: 'Kampala', lat: 0.2551, lng: 32.6149 },
  { name: 'Bunga', district: 'Kampala', lat: 0.262, lng: 32.623 },
  { name: 'Kabalagala', district: 'Kampala', lat: 0.298, lng: 32.603 },
  // "This one in Munyoyo 7 bedrooms" (10 Dec 2026) was asked which district Munyoyo is in.
  { name: 'Munyonyo', district: 'Kampala', lat: 0.236, lng: 32.623, aliases: ['Munyonyo', 'Munyonjo', 'Munyoyo'] },
  { name: 'Rubaga', district: 'Kampala', lat: 0.298, lng: 32.545, aliases: ['Rubaga', 'Lubaga'] },
  { name: 'Nateete', district: 'Kampala', lat: 0.2983, lng: 32.535 },
  // Approximate area pin at Masanafu Senior School (Rubaga, Kampala). 9 Dec
  // 2026: "Plot for sale masanafu 40m" was not placed, the agent was asked for
  // the area twice, and the plot went live as "Land for sale in Rubaga".
  { name: 'Masanafu', district: 'Kampala', town: 'Rubaga', level: 'neighborhood', lat: 0.33, lng: 32.532, aliases: ['Masanafu', 'Masanaafu', 'Masanafu Rubaga', 'Masanafu Lubaga'] },
  // Lugala, one of Rubaga Division's neighbourhoods (Wikipedia's list of
  // them). Approximate pin amid Masanafu, Lungujja, Busega and Namungoona.
  // 18 Dec 2026: "Siz self contained singles … Location: Lugala Kampala
  // district" went live in Buikwe, the only Lugala we knew of.
  { name: 'Lugala', district: 'Kampala', town: 'Rubaga', level: 'neighborhood', lat: 0.32, lng: 32.532, aliases: ['Lugala', 'Lugala Rubaga', 'Lugala Lubaga', 'Lugala Kampala'] },
  { name: 'Mengo', district: 'Kampala', lat: 0.306, lng: 32.557, aliases: ['Mengo', 'Mmengo'] },
  { name: 'Lungujja', district: 'Kampala', lat: 0.302, lng: 32.548 },
  { name: 'Kasubi', district: 'Kampala', lat: 0.333, lng: 32.555 },
  { name: 'Kikoni', district: 'Kampala', lat: 0.333, lng: 32.565 },
  { name: 'Ndeeba', district: 'Kampala', lat: 0.29, lng: 32.565 },
  { name: 'Kikuubo', district: 'Kampala', lat: 0.314, lng: 32.576 },
  { name: 'Kawempe', district: 'Kampala', level: 'city', lat: 0.379, lng: 32.557, aliases: ['Kawempe', 'Kawempe Division'] },
  { name: 'Bwaise', district: 'Kampala', lat: 0.36, lng: 32.557 },
  { name: 'Kalerwe', district: 'Kampala', lat: 0.352, lng: 32.572 },
  { name: 'Mulago', district: 'Kampala', lat: 0.34, lng: 32.577 },
  { name: 'Kanyanya', district: 'Kampala', lat: 0.389, lng: 32.578 },
  { name: 'Mpererwe', district: 'Kampala', lat: 0.3819, lng: 32.5753 },
  { name: 'Kyebando', district: 'Kampala', lat: 0.365, lng: 32.574 },
  { name: 'Kamwokya', district: 'Kampala', lat: 0.349, lng: 32.598 },
  { name: 'Nsambya', district: 'Kampala', lat: 0.303, lng: 32.589 },
  { name: 'Katwe', district: 'Kampala', lat: 0.305, lng: 32.574 },
  { name: 'Namirembe', district: 'Kampala', lat: 0.315, lng: 32.559 },
  { name: 'Kabowa', district: 'Kampala', lat: 0.285, lng: 32.54 },
  { name: 'Bukesa', district: 'Kampala', lat: 0.325, lng: 32.567 },
  { name: 'Busega', district: 'Kampala', lat: 0.309, lng: 32.526 },

  { name: 'Wakiso', district: 'Wakiso', level: 'district', lat: 0.4044, lng: 32.4594, aliases: ['Wakiso', 'Wakiso District'] },
  // Wakiso Town Council is a real town inside Wakiso District. It used to be
  // only an alias of the district node, so saving the area "Wakiso Town"
  // collapsed to the district and was rejected as not specific enough.
  // The town group name stays "Wakiso" (see CANONICAL_TOWN_NAMES) so the
  // dropdown does not grow a second "Wakiso Town" town.
  { name: 'Wakiso Town', district: 'Wakiso', town: 'Wakiso', level: 'town', lat: 0.4044, lng: 32.4594, aliases: ['Wakiso Town', 'Wakiso Town Council'] },
  { name: 'Entebbe', district: 'Wakiso', level: 'city', lat: 0.0512, lng: 32.4637, aliases: ['Entebbe', 'Entebbe Town', 'Entebbe Municipality'] },
  { name: 'Kitoro', district: 'Wakiso', lat: 0.055, lng: 32.464 },
  { name: 'Nakiwogo', district: 'Wakiso', lat: 0.061, lng: 32.458 },
  { name: 'Bugonga', district: 'Wakiso', lat: 0.045, lng: 32.453 },
  { name: 'Katabi', district: 'Wakiso', lat: 0.071, lng: 32.499 },
  { name: 'Abayita Ababiri', district: 'Wakiso', lat: 0.106, lng: 32.525, aliases: ['Abayita Ababiri', 'Abaita Ababiri'] },
  { name: 'Kitende', district: 'Wakiso', town: 'Kajjansi', lat: 0.198, lng: 32.533 },
  { name: 'Kajjansi', district: 'Wakiso', town: 'Kajjansi', level: 'town', lat: 0.208, lng: 32.552, aliases: ['Kajjansi', 'Kajansi', 'Kajjansi Town Council'] },
  { name: 'Bwebajja', district: 'Wakiso', town: 'Makindye-Ssabagabo', lat: 0.179, lng: 32.541 },
  { name: 'Kigo', district: 'Wakiso', town: 'Makindye-Ssabagabo', lat: 0.2052, lng: 32.5967 },
  { name: 'Lubowa', district: 'Wakiso', town: 'Makindye-Ssabagabo', lat: 0.237, lng: 32.576, aliases: ['Lubowa', 'Lubowa Estate'] },
  { name: 'Namasuba', district: 'Wakiso', lat: 0.258, lng: 32.558, aliases: ['Namasuba', 'Namasuba Ndejje', 'Ndejje Namasuba'] },
  { name: 'Ndejje', district: 'Wakiso', lat: 0.244, lng: 32.553 },
  { name: 'Lubugumu', district: 'Wakiso', lat: 0.239, lng: 32.554 },
  // "10UNITS!! 4M MONTHLY SSEGUKUKATALE ON 12DECIMALS" (17 Dec 2026): Seguku
  // Katale, the trading centre, written as one word.
  { name: 'Seguku', district: 'Wakiso', lat: 0.247, lng: 32.555, aliases: ['Seguku', 'Sseguku', 'Seguku Katale', 'Sseguku Katale', 'Segukukatale', 'Ssegukukatale'] },
  { name: 'Kira', district: 'Wakiso', level: 'city', lat: 0.3978, lng: 32.6414, aliases: ['Kira', 'Kiira', 'Kira Town', 'Kiira Town', 'Kira Municipality'] },
  { name: 'Namugongo', district: 'Wakiso', lat: 0.3853, lng: 32.6514 },
  { name: 'Kireka', district: 'Wakiso', lat: 0.347, lng: 32.649 },
  { name: 'Bweyogerere', district: 'Wakiso', lat: 0.351, lng: 32.676 },
  { name: 'Kyaliwajjala', district: 'Wakiso', town: 'Kira', lat: 0.377, lng: 32.639 },
  { name: 'Naalya', district: 'Wakiso', lat: 0.366, lng: 32.636, aliases: ['Naalya', 'Naalya Estate'] },
  { name: 'Najjera', district: 'Wakiso', town: 'Kira', lat: 0.385, lng: 32.6255, aliases: ['Najjera', 'Najjeera', 'Najeera'] },
  { name: 'Bulindo', district: 'Wakiso', lat: 0.418, lng: 32.633 },
  // "Kira, Namugongo, Ssonde, Seeta" (26 Dec 2026): Sonde, as it is also spelled.
  { name: 'Sonde', district: 'Wakiso', lat: 0.395, lng: 32.6867, aliases: ['Sonde', 'Ssonde'] },
  { name: 'Kira-Mulawa', district: 'Wakiso', town: 'Kira', lat: 0.412, lng: 32.65, aliases: ['Kira-Mulawa', 'Kira Mulawa', 'Mulawa'] },
  { name: 'Kira-Nsasa', district: 'Wakiso', town: 'Kira', lat: 0.428, lng: 32.665, aliases: ['Kira-Nsasa', 'Kira Nsasa', 'Nsasa'] },
  // "Nansna" (12 Dec 2026, an agent's 3-bedroom) was not placed, and staff
  // could not change anything on the listing until its area was one we know.
  { name: 'Nansana', district: 'Wakiso', level: 'city', lat: 0.364, lng: 32.52, aliases: ['Nansana', 'Nansana Town', 'Nansana Municipality', 'Nansna'] },
  // OpenStreetMap's Mabombwe (Nominatim osm:43213304), the pin King confirmed
  // for "a brand new house for sale in wakiso mabombwe" on 12 Dec 2026. Until
  // then the area was not one we knew, and the listing could not be edited.
  { name: 'Mabombwe', district: 'Wakiso', level: 'neighborhood', lat: 0.376, lng: 32.456, aliases: ['Mabombwe', 'Wakiso Mabombwe', 'Mabombwe Wakiso', 'Mabombwe Town Council', 'Mabombwe Sanda', 'Mabombwe Ssanda', 'Wakiso Sanda', 'Wakiso Ssanda'] },
  // Buyala trading centre on Mityana road, by OpenStreetMap's Buyala schools
  // (16 Dec 2026). "11 decimals in Buyala trading centre mityana road" was
  // filed under Bugiri, the census's only Buyala, at the other end of Uganda.
  // "Buyala, Bugiri" still finds that one. It is in Mpigi, Muduma sub-county
  // (21 Dec 2026): the agent who sells there said so, and KCCA's notices on
  // the Buyala landfill put it in Muduma and Kiringente, Mpigi district.
  { name: 'Buyala', district: 'Mpigi', level: 'neighborhood', lat: 0.327, lng: 32.407, aliases: ['Buyala', 'Buyala Town', 'Buyala trading centre', 'Buyala Mityana road', 'Buyala Mpigi', 'Buyala Muduma'] },
  // Buwaya by the lake, Kasanje, Wakiso (23 Dec 2026). "Land for sale in
  // Buwaya" near the lake went live in Manafwa, the census's only Buwaya, at
  // the other end of Uganda. "Buwaya, Manafwa" still finds that one. No pin
  // of our own yet: staff place it.
  { name: 'Buwaya', district: 'Wakiso', town: 'Kasanje', level: 'neighborhood', aliases: ['Buwaya', 'Buwaya Kasanje', 'Buwaya Wakiso', 'Buwaya beach', 'Buwaya landing site', 'Buwaya Entebbe road'] },
  // Katende on the Masaka road, Mpigi (26 Dec 2026). "Country Home for sale …
  // Katende, 2.5km off tarmac Masaka Rd." went live in Jinja, the census's
  // only Katende (a ward of Jinja North). "Katende, Jinja" still finds that
  // one. No pin until one is checked.
  { name: 'Katende', district: 'Mpigi', level: 'town', aliases: ['Katende', 'Katende Town', 'Katende Town Council', 'Katende Mpigi', 'Katende Masaka road'] },
  // Bulaga, beyond Bulenga on the Mityana road (26 Dec 2026: "12 decimals in
  // bulaga mitiyina road"). No pin until one is checked.
  { name: 'Bulaga', district: 'Wakiso', aliases: ['Bulaga', 'Bulaga Mityana road', 'Bulaga Wakiso'] },
  // Kyambazi, Nsangi (23 Dec 2026, a seller: "eri nsangi kyambazi"). No pin.
  { name: 'Kyambazi', district: 'Wakiso', town: 'Nsangi', aliases: ['Kyambazi', 'Nsangi Kyambazi'] },
  // Kitemu on the Masaka road, Nsangi (27 Dec 2026: "2 bedroom house ... for
  // sale kitemu masaka road wakiso district at only 60m" was asked for its
  // area twice, then went live in Wakiso Central, 20 km away). The census only
  // has the Kitemu in Mityana; a bare "Kitemu" is the trading centre on the
  // Masaka road. No pin.
  { name: 'Kitemu', district: 'Wakiso', town: 'Nsangi', level: 'area', aliases: ['Kitemu', 'Kitemu Nsangi', 'Kitemu Masaka road', 'Kitemu Wakiso'] },
  // Kabulengwa, Nansana (29 Dec 2026: "95M . 3Bedrooms . Kabulengwa." was
  // asked for its area, and "For sale at Nansana kabulengwa" went live in
  // Nansana, then in Najjera). No pin until one is checked.
  { name: 'Kabulengwa', district: 'Wakiso', town: 'Nansana', level: 'area', aliases: ['Kabulengwa', 'Kabulengwa Nansana', 'Nansana Kabulengwa', 'Kabulengwa Wakiso'] },
  // Kyebando in Nansana (31 Dec 2026: "Nansana kyebando, Kabaka land, school"
  // went live in Kampala's Kyebando, near Kalerwe, which a bare "Kyebando"
  // still finds). Other sellers call it "Nansana, Kyebando town". No pin.
  { name: 'Kyebando Nansana', district: 'Wakiso', town: 'Nansana', level: 'area', aliases: ['Kyebando Nansana', 'Nansana Kyebando', 'Kyebando Town Nansana', 'Nansana Kyebando Town'] },
  { name: 'Nabweru', district: 'Wakiso', lat: 0.378, lng: 32.525 },
  { name: 'Wamala', district: 'Wakiso', lat: 0.373, lng: 32.506 },
  { name: 'Gganda', district: 'Wakiso', town: 'Nansana', lat: 0.352, lng: 32.536 },
  { name: 'Wakiso Central', district: 'Wakiso', lat: 0.404, lng: 32.459 },
  { name: 'Kakiri', district: 'Wakiso', lat: 0.409, lng: 32.38 },
  { name: 'Bujuuko', district: 'Wakiso', town: 'Wakiso', lat: 0.332, lng: 32.374, aliases: ['Bujuuko', 'Bujjuko', 'Bujuko', 'Bujuuko Akright', 'Bujjuko Akright'] },
  { name: 'Masulita', district: 'Wakiso', lat: 0.51, lng: 32.46 },
  { name: 'Kasanje', district: 'Wakiso', lat: 0.217, lng: 32.383 },
  { name: 'Kasangati', district: 'Wakiso', town: 'Kasangati', level: 'town', lat: 0.434, lng: 32.61, aliases: ['Kasangati', 'Kasagati', 'Kasangati Town', 'Kasangati Town Council'] },
  // Kiti, on the road between Kira and Kasangati (1 Jan 2027: "THIS SCHOOL IN
  // KASAGATI KITI ... Just few km from kasangati" went live in Kalungu, the
  // census's only Kiti, 110 km away; another agent writes "Kira Kasangati
  // kiti"). "Kiti, Kalungu" still finds that one. No pin until one is checked.
  { name: 'Kiti', district: 'Wakiso', town: 'Kasangati', level: 'area', aliases: ['Kiti', 'Kiti Kasangati', 'Kasangati Kiti', 'Kira Kiti', 'Kiti Wakiso'] },
  // Kitetika on the Gayaza road (1 Jan 2027: "A plot for sale in Kitetika.
  // Gayaza road" was asked which district Kitetika is in). No pin.
  { name: 'Kitetika', district: 'Wakiso', town: 'Kasangati', level: 'area', aliases: ['Kitetika', 'Kitetikka', 'Kiteetikka', 'Kitetika Gayaza Road', 'Kitetika Wakiso', 'Kitetika Kumbuzi', 'Kumbuzi Kitetika', 'Kumbuzi Gayaza Road', 'Gayaza Road Kumbuzi'] },
  { name: 'Gayaza', district: 'Wakiso', level: 'city', lat: 0.452, lng: 32.606, aliases: ['Gayaza', 'Gayaza Town'] },
  // "Matuga" had an entry of its own from 24 Oct 2026, as if it were another
  // place on the Entebbe road. All four listings under it say Bombo road or
  // Semuto road, and a search for Matugga missed them (1 Jan 2027).
  { name: 'Matugga', district: 'Wakiso', town: 'Gombe', lat: 0.463, lng: 32.525, aliases: ['Matugga', 'Matuga', 'Mattuga', 'Mattugga', 'Matugga Town', 'Matuga Town', 'Matuga Wakiso'] },
  { name: 'Maya', district: 'Wakiso', town: 'Nsangi', lat: 0.253, lng: 32.418 },
  // Written in Luganda as "GGALUUGA KUNYANJA": Garuga, by the lake (30 Dec 2026).
  { name: 'Garuga', district: 'Wakiso', lat: 0.09, lng: 32.543, aliases: ['Garuga', 'Ggaluuga', 'Galuuga', 'Ggaruga', 'Galuga', 'Garuga Kunyanja', 'Ggaluuga Kunyanja'] },
  { name: 'Buloba', district: 'Wakiso', level: 'city', lat: 0.328, lng: 32.444, aliases: ['Buloba', 'Buloba Town'] },
  { name: 'Nsangi', district: 'Wakiso', town: 'Nsangi', level: 'town', lat: 0.2842, lng: 32.455 },
  { name: 'Zana', district: 'Wakiso', lat: 0.251, lng: 32.56 },
  { name: 'Kisubi', district: 'Wakiso', lat: 0.119, lng: 32.533 },
  { name: 'Nabbingo', district: 'Wakiso', lat: 0.295, lng: 32.477, aliases: ['Nabbingo', 'Nabingo'] },
  // "Along masaka road after kyengela" (an agent's rentals, 17 Dec 2026) was
  // filed under Masaka district, 120 km away, from the road's name.
  { name: 'Kyengera', district: 'Wakiso', level: 'city', lat: 0.294, lng: 32.501, aliases: ['Kyengera', 'Kyengera Town', 'Kyengela', 'Kyengela Town'] },

  { name: 'Semuto', district: 'Nakaseke', level: 'town', lat: 0.6201, lng: 32.3298, aliases: ['Semuto', 'Semuto Town', 'Semuto Town Council'] },

  { name: 'Kalagi', district: 'Mukono', lat: 0.531, lng: 32.743, aliases: ['Kalagi', 'Kalagi Town', 'Kalagi Trading Centre', 'Kalagi Trading Center'] },

  { name: 'Mukono', district: 'Mukono', level: 'district', lat: 0.353, lng: 32.753, aliases: ['Mukono', 'Mukono District'] },
  // Mukono Town is the town, not the district. 0.3533°N, 32.7553°E.
  { name: 'Mukono Town', district: 'Mukono', town: 'Mukono', level: 'town', lat: 0.3533, lng: 32.7553, aliases: ['Mukono Town', 'Mukono Town Council'] },
  { name: 'Seeta', district: 'Mukono', lat: 0.361, lng: 32.705 },
  { name: 'Goma', district: 'Mukono', lat: 0.383, lng: 32.742 },
  // "2 acres of land for sale in Namanve industrial area" went to Mbale's Industrial Area.
  { name: 'Namanve', district: 'Mukono', lat: 0.348, lng: 32.697, aliases: ['Namanve', 'Namanve Industrial Area', 'Namanve Industrial Park'] },
  { name: 'Bajjo', district: 'Mukono', lat: 0.333, lng: 32.741 },
  { name: 'Katosi', district: 'Mukono', lat: 0.152, lng: 32.8001, aliases: ['Katosi', 'Mpunge', 'Mpungwe', 'Katosi Mpunge'] },

  { name: 'Jinja', district: 'Jinja', level: 'district', lat: 0.424, lng: 33.204, aliases: ['Jinja', 'Jinja Central'] },
  // Jinja City is the city inside Jinja, not a second copy of the district.
  // 0.4244°N, 33.2041°E. Town group stays "Jinja Town" with the other Jinja areas.
  { name: 'Jinja City', district: 'Jinja', town: 'Jinja Town', level: 'city', lat: 0.4244, lng: 33.2041, aliases: ['Jinja City', 'Jinja Town'] },
  { name: 'Masese', district: 'Jinja', lat: 0.45, lng: 33.2333 },
  { name: 'Nalufenya', district: 'Jinja', lat: 0.427, lng: 33.222 },
  { name: 'Bugembe', district: 'Jinja', lat: 0.457, lng: 33.231 },

  { name: 'Mbarara', district: 'Mbarara', level: 'district', lat: -0.607, lng: 30.654, aliases: ['Mbarara', 'Mbarara City', 'Mbarara Town'] },
  { name: 'Nyamitanga', district: 'Mbarara', lat: -0.62, lng: 30.646 },
  { name: 'Kakoba', district: 'Mbarara', lat: -0.605, lng: 30.664 },
  { name: 'Ruti', district: 'Mbarara', lat: -0.633, lng: 30.654 },
  { name: 'Biharwe', district: 'Mbarara', lat: -0.556, lng: 30.643 },

  { name: 'Gulu', district: 'Gulu', level: 'district', lat: 2.775, lng: 32.299, aliases: ['Gulu', 'Gulu City', 'Gulu Central'] },
  { name: 'Pece', district: 'Gulu', lat: 2.789, lng: 32.293 },
  { name: 'Layibi', district: 'Gulu', lat: 2.767, lng: 32.292 },
  { name: 'Bardege', district: 'Gulu', lat: 2.787, lng: 32.315 },
  { name: 'Kanyagoga', district: 'Gulu', lat: 2.755, lng: 32.301 },

  { name: 'Mbale', district: 'Mbale', level: 'district', lat: 1.062, lng: 34.175, aliases: ['Mbale', 'Mbale City', 'Mbale Town', 'Mbale Central'] },
  { name: 'Industrial Area', district: 'Mbale', lat: 1.061, lng: 34.186 },
  { name: 'Namatala', district: 'Mbale', lat: 1.08, lng: 34.19 },
  { name: 'Senior Quarters Mbale', district: 'Mbale', lat: 1.055, lng: 34.17, aliases: ['Senior Quarters Mbale'] },

  { name: 'Lira', district: 'Lira', level: 'district', lat: 2.249, lng: 32.899, aliases: ['Lira', 'Lira City', 'Lira Central'] },
  { name: 'Adyel', district: 'Lira', lat: 2.268, lng: 32.895 },
  { name: 'Barapwo', district: 'Lira', lat: 2.234, lng: 32.887 },
  { name: 'Ireda', district: 'Lira', lat: 2.241, lng: 32.912 },

  { name: 'Arua', district: 'Arua', level: 'district', lat: 3.02, lng: 30.91, aliases: ['Arua', 'Arua City', 'Arua Central'] },
  { name: 'Olua', district: 'Arua', lat: 3.037, lng: 30.912 },
  { name: 'Awindiri', district: 'Arua', lat: 3.006, lng: 30.89 },
  { name: 'Pokea', district: 'Arua', lat: 3.028, lng: 30.932 },

  { name: 'Luwero', district: 'Luwero', level: 'district', lat: 0.8492, lng: 32.4731, aliases: ['Luwero', 'Luweero', 'Luwero Town', 'Luweero Town'] },
  // Bugema trading centre, Kalagala, Luweero, beside Bugema University.
  // Campus point published by the university: 0°34'11.0"N, 32°38'31.0"E.
  { name: 'Bugema', district: 'Luwero', town: 'Bugema', level: 'town', lat: 0.569722, lng: 32.641944, aliases: ['Bugema', 'Bugema University', 'Bugema Trading Centre', 'Bugema Trading Center'] },
  { name: 'Ndibulungi', district: 'Luwero', aliases: ['Ndibulungi', 'Luwero Ndibulungi', 'Luweero Ndibulungi'] },
  // 23 Dec 2026: "20 acres of land for sale in luweero ngogoro just 8km from
  // the tarmac guru highway" waited for "which area of Luwero it is in".
  // "5 acres in Ngogolo Greater Luwero" (24 Dec 2026): l and r are one sound in Luganda.
  { name: 'Ngogoro', district: 'Luwero', aliases: ['Ngogoro', 'Luwero Ngogoro', 'Luweero Ngogoro', 'Ngogolo', 'Luwero Ngogolo', 'Luweero Ngogolo'] },
  // The census writes Wakyato; agents write "wakyaato" (23 Dec 2026: "50 acres
  // on sale wakyaato in nakaseke district" waited for the area of Nakaseke).
  { name: 'Wakyato', district: 'Nakaseke', town: 'Wakyato', level: 'subcounty', aliases: ['Wakyato', 'Wakyaato', 'Wakyatto', 'WAKYATO'] },

  { name: 'Fort Portal', district: 'Kabarole', level: 'city', lat: 0.671, lng: 30.254, aliases: ['Fort Portal', 'Fort Portal City', 'Fort Portal Central'] },
  { name: 'Kijura', district: 'Kabarole', lat: 0.679, lng: 30.272 },
  { name: 'Boma', district: 'Kabarole', lat: 0.675, lng: 30.248 },
  { name: 'Rwengoma', district: 'Kabarole', lat: 0.665, lng: 30.243 },

  { name: 'Hoima', district: 'Hoima', level: 'district', lat: 1.434, lng: 31.352, aliases: ['Hoima', 'Hoima City', 'Hoima Central'] },
  { name: 'Kasingo', district: 'Hoima', lat: 1.446, lng: 31.361 },
  { name: 'Busiisi', district: 'Hoima', lat: 1.419, lng: 31.344 },
  { name: 'Kyentale', district: 'Hoima', lat: 1.441, lng: 31.337 },

  { name: 'Masindi', district: 'Masindi', level: 'district', lat: 1.683, lng: 31.715, aliases: ['Masindi', 'Masindi Town', 'Masindi Municipality', 'Masindi Central'] },
  { name: 'Kijura', district: 'Masindi', lat: 1.69, lng: 31.72 },
  { name: 'Kisanja', district: 'Masindi', lat: 1.676, lng: 31.711 },
  { name: 'Nyangahya', district: 'Masindi', lat: 1.704, lng: 31.725 },
  { name: 'Kigulya', district: 'Masindi', lat: 1.697, lng: 31.706 },

  { name: 'Masaka', district: 'Masaka', level: 'district', lat: -0.333, lng: 31.733, aliases: ['Masaka', 'Masaka City', 'Masaka Central'] },
  { name: 'Nyendo', district: 'Masaka', lat: -0.343, lng: 31.725 },
  { name: 'Ssenyange', district: 'Masaka', lat: -0.326, lng: 31.737 },
  { name: 'Kimaanya', district: 'Masaka', lat: -0.325, lng: 31.724, aliases: ['Kimaanya', 'Kimanya', 'Kimanya A', 'Kimanya B', 'Kimaanya A', 'Kimaanya B', 'Kimanya Masaka'] },

  { name: 'Kabale', district: 'Kabale', level: 'district', lat: -1.249, lng: 29.989, aliases: ['Kabale', 'Kabale Town', 'Kabale Municipality', 'Kabale Central'] },
  { name: 'Rutooma', district: 'Kabale', lat: -1.257, lng: 29.996 },
  { name: 'Kekubo', district: 'Kabale', lat: -1.241, lng: 29.981 },
  { name: 'Butobere', district: 'Kabale', lat: -1.253, lng: 30.001 },

  // Canonical coverage for districts that have appeared in marketplace inventory.
  // These are real towns/sub-counties, never generated "Central/East/West" placeholders.
  { name: 'Njeru', district: 'Buikwe', level: 'city', lat: 0.449, lng: 33.177 },
  { name: 'Lugazi', district: 'Buikwe', level: 'city', lat: 0.378, lng: 32.924 },
  { name: 'Najjembe', district: 'Buikwe', lat: 0.423, lng: 32.99 },
  { name: 'Buwama', district: 'Mpigi', level: 'city', lat: 0.057, lng: 32.096 },
  // "KAMENGO MASAKA ROAD BUSHENYI", then "Kamengo, Mpigi" (30 Dec 2026): agents
  // write the trading centre on the Masaka road with one m, and it was asked
  // for again and again.
  { name: 'Kammengo', district: 'Mpigi', lat: 0.16, lng: 32.2, aliases: ['Kammengo', 'Kamengo', 'Kammengo Mpigi', 'Kamengo Mpigi', 'Kammengo Masaka Road', 'Kamengo Masaka Road'] },
  { name: 'Muduuma', district: 'Mpigi', lat: 0.31, lng: 32.25 },
  { name: 'Busunju', district: 'Mityana', level: 'city', lat: 0.568, lng: 32.21 },
  { name: 'Zigoti', district: 'Mityana', lat: 0.48, lng: 32.18 },
  { name: 'Ttamu', district: 'Mityana', lat: 0.43, lng: 32.09 },
  // "Location: kamuvobi mityaana municipality" (an agent's three acres and a
  // house, 17 Dec 2026) was asked for its area and district again and again.
  // Only the two-word spellings: "mityaana road" stays a road.
  { name: 'Mityana Municipality', district: 'Mityana', level: 'city', lat: 0.4175, lng: 32.0228, aliases: ['Mityana Municipality', 'Mityaana Municipality', 'Mityana Town', 'Mityaana Town', 'Mityana Town Council', 'Mityaana Town Council'] },
  { name: 'Kangulumira', district: 'Kayunga', lat: 0.516, lng: 32.75 },
  { name: 'Nazigo', district: 'Kayunga', lat: 0.538, lng: 32.82 },
  { name: 'Bbaale', district: 'Kayunga', lat: 1.01, lng: 32.88 },
  { name: 'Bugulumbya', district: 'Kamuli', lat: 0.95, lng: 33.12 },
  { name: 'Namwendwa', district: 'Kamuli', lat: 1.08, lng: 33.16 },
  { name: 'Mbulamuti', district: 'Kamuli', lat: 0.74, lng: 33.14 },
  { name: 'Busei', district: 'Iganga', lat: 0.62, lng: 33.47 },
  { name: 'Nakalama', district: 'Iganga', lat: 0.66, lng: 33.48 },
  { name: 'Nambale', district: 'Iganga', lat: 0.56, lng: 33.52 },
  { name: 'Dabani', district: 'Busia', lat: 0.5, lng: 34.0 },
  { name: 'Masafu', district: 'Busia', lat: 0.45, lng: 34.02 },
  { name: 'Lumino', district: 'Busia', lat: 0.33, lng: 33.98 },
  { name: 'Malaba', district: 'Tororo', level: 'city', lat: 0.6407, lng: 34.263 },
  { name: 'Nagongera', district: 'Tororo', lat: 0.77, lng: 34.02 },
  { name: 'Osukuru', district: 'Tororo', lat: 0.67, lng: 34.12 },
  { name: 'Madera', district: 'Soroti', lat: 1.72, lng: 33.61 },
  { name: 'Nakatunya', district: 'Soroti', lat: 1.69, lng: 33.62 },
  { name: 'Pamba', district: 'Soroti', lat: 1.71, lng: 33.6 },
  { name: 'Nyamwamba', district: 'Kasese', lat: 0.18, lng: 30.08 },
  { name: 'Kilembe', district: 'Kasese', lat: 0.2, lng: 30.02 },
  { name: 'Hima', district: 'Kasese', level: 'city', lat: 0.29, lng: 30.18 },
  { name: 'Ishaka', district: 'Bushenyi', level: 'city', lat: -0.54, lng: 30.14 },
  { name: 'Nyakabirizi', district: 'Bushenyi', lat: -0.56, lng: 30.19 },
  { name: 'Ruharo', district: 'Bushenyi', lat: -0.53, lng: 30.21 },
  { name: 'Rubaare', district: 'Ntungamo', lat: -0.79, lng: 30.26 },
  { name: 'Rwashamaire', district: 'Ntungamo', lat: -0.76, lng: 30.31 },
  { name: 'Itojo', district: 'Ntungamo', lat: -0.93, lng: 30.25 },
  { name: 'Buyanja', district: 'Rukungiri', lat: -0.79, lng: 29.93 },
  { name: 'Kebisoni', district: 'Rukungiri', lat: -0.73, lng: 29.98 },
  { name: 'Nyakagyeme', district: 'Rukungiri', lat: -0.84, lng: 29.96 },
  { name: 'Kabwohe', district: 'Sheema', level: 'city', lat: -0.58, lng: 30.38 },
  { name: 'Itendero', district: 'Sheema', lat: -0.55, lng: 30.35 },
  { name: 'Kigarama', district: 'Sheema', lat: -0.62, lng: 30.33 },
  { name: 'Kacheera', district: 'Rakai', lat: -0.94, lng: 31.05 },
  { name: 'Ddwaniro', district: 'Rakai', lat: -0.76, lng: 31.16 },
  { name: 'Lwamaggwa', district: 'Rakai', lat: -0.88, lng: 31.18 }
];

const EXCLUDED_LOCATION_ONLY_PATTERNS = [
  /\b(?:lake victoria|victoria lake|lake albert|lake kyoga|lake edward|lake george)\b/i,
  /\b(?:central|eastern|northern|western|greater kampala metropolitan)\s+region\b/i,
  /\b(?:road|rd|street|st|avenue|ave|highway|bypass|expressway)\b/i
];
const ROAD_LOCATION_NOISE_PATTERN = /\b(?:road|rd|street|st|avenue|ave|highway|bypass|expressway)\b/i;

function normalizeLocationKey(value = '') {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function locationQueryAttempts(value = '') {
  return sharedLocationQueryAttempts(value, {
    countryCode: 'UG',
    countryCodes: ['UG', 'ZA'],
    normalizeKey: normalizeLocationKey
  });
}

function normalizeLocationQueryCandidates(value = '') {
  return sharedNormalizeLocationQueryCandidates(value, {
    countryCode: 'UG',
    countryCodes: ['UG', 'ZA'],
    normalizeKey: normalizeLocationKey
  });
}

function freeTextLocationQueryAttempts(value = '') {
  return sharedFreeTextLocationQueryAttempts(value, {
    countryCode: 'UG',
    countryCodes: ['UG', 'ZA'],
    normalizeKey: normalizeLocationKey
  });
}

const canonicalDistrictByKey = new Map();
DISTRICTS.forEach((district) => {
  const normalized = normalizeLocationKey(district).replace(/\s+city$/, '');
  if (!canonicalDistrictByKey.has(normalized)) {
    canonicalDistrictByKey.set(normalized, district.replace(/\s+City$/, ''));
  }
});
canonicalDistrictByKey.set('fort portal', 'Kabarole');
canonicalDistrictByKey.set('luweero', 'Luwero');

function normalizeDistrict(value = '') {
  const key = normalizeLocationKey(value)
    .replace(/\s+(?:district|city|municipality)$/, '')
    .trim();
  return canonicalDistrictByKey.get(key) || '';
}

// The census lists a town and the parish round it under one name, and only the
// first of them is kept. Kakooge town in Nakasongola was kept as a sub-county,
// so a bare "Kakooge" was Buyende's parish of that name; Bukomero (Kiboga) and
// Kigumba (Kiryandongo) went the same way (1 Jan 2027).
const CENSUS_TOWN_KEYS = new Set((administrativeGazetteer.locations || [])
  .filter((entry) => entry.level === 'town' || entry.level === 'city')
  .map((entry) => `${normalizeLocationKey(normalizeDistrict(entry.district) || entry.district)}:${normalizeLocationKey(entry.name)}`));

const overrideAliasKeysByDistrict = new Map();
CURATED_UGANDA_LOCATION_OVERRIDES.forEach((entry) => {
  const district = normalizeDistrict(entry.district) || String(entry.district || '').trim();
  if (!district) return;
  if (!overrideAliasKeysByDistrict.has(district)) overrideAliasKeysByDistrict.set(district, new Set());
  [entry.name, ...(entry.aliases || [])]
    .map(normalizeLocationKey)
    .filter(Boolean)
    .forEach((aliasKey) => overrideAliasKeysByDistrict.get(district).add(aliasKey));
});

const sourceLocations = [
  ...CURATED_UGANDA_LOCATION_OVERRIDES,
  ...DETAILED_LOCATIONS,
  ...(administrativeGazetteer.locations || [])
];

// Wakiso's municipalities are the towns staff pick. The UBOS county node
// ("Kira Municipality") and the city node ("Kira") share one town group,
// using the plain name that overrides and saved listings already use.
const CANONICAL_TOWN_NAMES = new Map([
  ['wakiso:kira municipality', 'Kira'],
  ['wakiso:makindye ssabagabo municipality', 'Makindye-Ssabagabo'],
  ['wakiso:nansana municipality', 'Nansana'],
  ['wakiso:entebbe municipality', 'Entebbe'],
  // C11: "Wakiso Town" / "Mukono Town" was the generated bucket for places with
  // no town, a twin of the "Wakiso" / "Mukono" town groups. One town-group
  // name each. The towns themselves are separate area entries above.
  ['wakiso:wakiso town', 'Wakiso'],
  ['mukono:mukono town', 'Mukono']
]);

function canonicalTownName(district, town, name = '') {
  const cleanTown = String(town || '').trim();
  // Kampala: the five divisions are the towns (utils/kampalaDivisions.js).
  if (district === 'Kampala') return kampalaTownFor(name, cleanTown);
  const mapped = CANONICAL_TOWN_NAMES.get(`${normalizeLocationKey(district)}:${normalizeLocationKey(cleanTown)}`);
  if (mapped) return mapped;
  return cleanTown;
}

// Curated overrides win on name, aliases and town, but most carry no centroid,
// so they hid the centroid the detailed list (or the OSM centroid table) has for
// the same place. Pin-based lookups need it: "Kira Junior School" geocodes to
// a village (Jjanda) that is not in the catalogue, and only the nearest known
// area centroid can name the area (26 Oct 2026).
const centroidByKey = new Map();
[...DETAILED_LOCATIONS, ...UGANDA_AREA_CENTROIDS].forEach((entry) => {
  const district = normalizeDistrict(entry.district) || String(entry.district || '').trim();
  const lat = Number(entry.lat);
  const lng = Number(entry.lng);
  if (!entry.name || !district || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const key = `${normalizeLocationKey(district)}:${normalizeLocationKey(entry.name)}`;
  if (!centroidByKey.has(key)) centroidByKey.set(key, { lat, lng });
});

const borrowedCentroidByKey = new Map();
const registryByKey = new Map();
sourceLocations.forEach((entry, index) => {
  const name = String(entry.name || '').trim();
  const district = normalizeDistrict(entry.district) || String(entry.district || '').trim();
  if (!name || !DISTRICTS.includes(district)) return;
  const isOverride = index < CURATED_UGANDA_LOCATION_OVERRIDES.length;
  const sourceAliasKeys = [name, ...(entry.aliases || [])].map(normalizeLocationKey).filter(Boolean);
  const sameDistrictOverrideAliases = overrideAliasKeysByDistrict.get(district) || new Set();
  if (!isOverride && sourceAliasKeys.some((aliasKey) => sameDistrictOverrideAliases.has(aliasKey))) return;
  const key = `${normalizeLocationKey(district)}:${normalizeLocationKey(name)}`;
  if (registryByKey.has(key)) return;
  // Borrowed centroids stay internal (pin lookups only): the public
  // latitude/longitude of a catalogue place does not change.
  const centroid = Number.isFinite(entry.lat) && Number.isFinite(entry.lng) ? null : centroidByKey.get(key);
  if (centroid) borrowedCentroidByKey.set(key, centroid);
  registryByKey.set(key, {
    ...entry,
    name,
    district,
    town: canonicalTownName(district, String(entry.town || '').trim()
      || (entry.level === 'city' ? name : `${district} Town`), name),
    level: entry.level || 'area',
    aliases: Array.from(new Set([name, ...(entry.aliases || [])])).filter(Boolean),
    key
  });
});

const registry = Array.from(registryByKey.values());

// Every valid Uganda district is a searchable canonical node, including
// districts whose neighborhood centroids have not been mapped yet.
Array.from(new Set(canonicalDistrictByKey.values())).forEach((district) => {
  const key = `${normalizeLocationKey(district)}:${normalizeLocationKey(district)}`;
  const existingIndex = registry.findIndex((entry) => entry.key === key);
  if (existingIndex >= 0 && registry[existingIndex].level === 'district') return;
  if (existingIndex >= 0) registry.splice(existingIndex, 1);
  const representative = registry.find((entry) => entry.district === district && entry.level === 'city')
    || registry.find((entry) => entry.district === district);
  registry.push({
    name: district,
    district,
    level: 'district',
    lat: Number.isFinite(representative?.lat) ? representative.lat : null,
    lng: Number.isFinite(representative?.lng) ? representative.lng : null,
    aliases: [district, `${district} District`],
    key
  });
});

// The registry is fixed from here on. Key and district indexes keep lookups
// O(1): a linear find over ~11.5k entries, run per location in the SEO
// snapshot, blocked the event loop for 5-10 s every few minutes.
const registryIndexByKey = new Map();
const registryEntriesByDistrict = new Map();
registry.forEach((entry) => {
  if (!registryIndexByKey.has(entry.key)) registryIndexByKey.set(entry.key, entry);
  if (!registryEntriesByDistrict.has(entry.district)) registryEntriesByDistrict.set(entry.district, []);
  registryEntriesByDistrict.get(entry.district).push(entry);
});

const aliasRows = registry
  .flatMap((entry) => entry.aliases.map((alias) => ({
    alias,
    aliasKey: normalizeLocationKey(alias),
    entry
  })))
  .filter((row) => row.aliasKey)
  .sort((a, b) => b.aliasKey.length - a.aliasKey.length);

function isExcludedLocationOnly(value = '') {
  const clean = String(value || '').trim();
  return EXCLUDED_LOCATION_ONLY_PATTERNS.some((pattern) => pattern.test(clean));
}

function aliasAppearsInValue(aliasKey, valueKey) {
  if (aliasKey === valueKey) return true;
  return (` ${valueKey} `).includes(` ${aliasKey} `);
}

const ROAD_WORDS = new Set(['road', 'rd', 'highway', 'hwy', 'street', 'avenue', 'ave', 'bypass', 'expressway']);

// The place appears at least once as itself, not as the name of a road.
function aliasNamesPlaceNotRoad(aliasKey, valueKey) {
  const words = ` ${valueKey} `;
  let at = words.indexOf(` ${aliasKey} `);
  while (at >= 0) {
    const after = words.slice(at + aliasKey.length + 2).split(' ')[0];
    if (!ROAD_WORDS.has(after)) return true;
    at = words.indexOf(` ${aliasKey} `, at + 1);
  }
  return false;
}

const LOCATION_LEVEL_PRIORITY = Object.freeze({
  city: 90,
  town: 80,
  area: 70,
  neighborhood: 50,
  parish: 40,
  subcounty: 30,
  county: 20,
  district: 10,
  region: 0
});

const CENSUS_TOWN_PRIORITY = 60;

// Free-form source captions should prefer the most specific place mentioned
// (for example Kigo over the broader Entebbe city wording). Exact duplicate
// aliases are ranked separately by selectProminentCandidate below.
const TEXT_LOCATION_LEVEL_PRIORITY = Object.freeze({
  neighborhood: 7,
  area: 7,
  parish: 7,
  town: 6,
  city: 6,
  subcounty: 5,
  county: 4,
  district: 1,
  region: 0
});

const KNOWN_MAJOR_LOCALITY_BY_ALIAS = new Map(Object.entries({
  nakasero: 'kampala:nakasero',
  muyenga: 'kampala:muyenga',
  ndeeba: 'kampala:ndeeba',
  mengo: 'kampala:mengo',
  mmengo: 'kampala:mengo',
  katwe: 'kampala:katwe',
  nsambya: 'kampala:nsambya',
  wandegeya: 'kampala:wandegeya',
  bunga: 'kampala:bunga',
  mutungo: 'kampala:mutungo',
  kasubi: 'kampala:kasubi',
  bukesa: 'kampala:bukesa',
  kabowa: 'kampala:kabowa',
  kyanja: 'kampala:kyanja',
  bukoto: 'kampala:bukoto',
  kikoni: 'kampala:kikoni',
  kanyanya: 'kampala:kanyanya',
  namirembe: 'kampala:namirembe',
  kyebando: 'kampala:kyebando',
  kitende: 'wakiso:kitende',
  gayaza: 'wakiso:gayaza',
  namugongo: 'wakiso:namugongo',
  kisubi: 'wakiso:kisubi',
  kasanje: 'wakiso:kasanje',
  goma: 'mukono:goma',
  lugazi: 'buikwe:lugazi',
  njeru: 'buikwe:njeru',
  // 13 Dec 2026: Kigumbya now also exists in Luwero (Kamira). A bare
  // "Kigumbya" with no district keeps meaning the Mukono village, as before.
  kigumbya: 'mukono:kigumbya',
  kigombya: 'mukono:kigumbya',
  // A bare "Buwaya" in an advert is the lakeside one in Wakiso (23 Dec 2026).
  buwaya: 'wakiso:buwaya',
  // A bare "Semuto" is the town in Nakaseke, not the parish of that name in
  // Kakumiro (26 Dec 2026: "location semuto plus coffee plants" was filed in
  // Kakumiro). A bare "Katende" is the town on the Masaka road.
  semuto: 'nakaseke:semuto',
  katende: 'mpigi:katende',
  // Kitemu (27 Dec 2026): the trading centre on the Masaka road, not the Mityana one.
  kitemu: 'wakiso:kitemu',
  // Kiti (1 Jan 2027): the one between Kira and Kasangati, not Kalungu's parish.
  kiti: 'wakiso:kiti',
  // 1 Jan 2027: the trading centre on the Masaka-Mbarara road, and the town on
  // the Gayaza-Zirobwe road.
  nkoni: 'lwengo:nkoni',
  busika: 'luwero:busiika',
  // Kibuye: the roundabout on the Entebbe road, Kampala.
  kibuye: 'kampala:kibuye'
}));


function queryIsCoarseAdminUnit(value = '') {
  const key = normalizeLocationKey(value)
    .replace(/\s+(?:district|city|municipality)$/, '')
    .trim();
  if (!key) return false;
  if (key === 'uganda') return true;
  if (/^(?:central|eastern|northern|western)(?:\s+region)?$/.test(key)) return true;
  const district = normalizeDistrict(value);
  return Boolean(district && normalizeLocationKey(district) === key);
}

function firstCommaSegmentIsKnownPlace(value = '', suppliedDistrict = '') {
  const raw = String(value || '').trim();
  if (!raw.includes(',')) return true;
  const firstSegment = raw.split(',')[0].trim();
  if (!firstSegment) return true;
  if (queryIsCoarseAdminUnit(firstSegment)) return true;
  // "Plot 12, Mityana, Central" has no village in the first part — the
  // district that follows is the real place, so keep allowing it.
  if (isRoadOrPremiseNoisePart(firstSegment)) return true;
  const variants = [firstSegment];
  const withoutRoad = firstSegment.replace(/\s+(?:road|rd|street|st|avenue|ave|highway|bypass|expressway|drive|dr|lane|ln|boulevard|blvd)\.?$/i, '').trim();
  if (withoutRoad && withoutRoad !== firstSegment) variants.push(withoutRoad);
  return variants.some((candidate) => exactAliasCandidates(candidate, suppliedDistrict).length > 0);
}

function districtHintFromQuery(value = '', suppliedDistrict = '') {
  const supplied = normalizeDistrict(suppliedDistrict);
  if (supplied) return supplied;
  const parts = String(value || '').split(',').map((part) => part.trim()).filter(Boolean);
  for (const part of parts.slice(1)) {
    const district = normalizeDistrict(part);
    if (district) return district;
  }
  return '';
}

function exactAliasCandidates(value = '', suppliedDistrict = '', options = {}) {
  const raw = String(value || '').trim();
  const needle = normalizeLocationKey(raw);
  const districtHint = normalizeDistrict(suppliedDistrict);
  if (!needle) return [];
  if (options.noiseStripped && normalizeDistrict(raw)) return [];
  const matches = aliasRows
    .filter((row) => row.aliasKey === needle)
    .filter((row) => !districtHint || row.entry.district === districtHint)
    .filter((row) => !(options.noiseStripped && row.entry.level === 'district'))
    .map((row) => row.entry);
  // A registered exact alias is a place, even if the phrase contains a road
  // word ("Entebbe Road Akright City"). Bare road labels still stay excluded.
  if (!matches.length && isExcludedLocationOnly(raw)) return [];
  const unique = new Map(matches.map((entry) => [entry.key, entry]));
  return Array.from(unique.values()).sort((a, b) => (
    (LOCATION_LEVEL_PRIORITY[b.level] || 0) - (LOCATION_LEVEL_PRIORITY[a.level] || 0)
    || a.name.localeCompare(b.name)
  ));
}

function candidateListingCount(entry, counts = new Map()) {
  if (counts instanceof Map) return Math.max(0, Number(counts.get(entry.key)) || 0);
  return Math.max(0, Number(counts?.[entry.key]) || 0);
}

/**
 * How well known a place is, by its level. A ward is only the town's word for
 * a parish, so a ward from the census is ranked as a parish is.
 *
 * 14 Nov 2026: "Kagoma, along Bombo road" went live under Mubende. The census
 * has a Kagoma parish in Jinja and in Kikuube and a Kagoma ward in Mubende,
 * and the ward outranked the parishes. The property is in none of the three.
 * With nothing to choose between them the name is ambiguous, and intake asks
 * which district it is in rather than picking one.
 */
function prominenceLevel(entry = {}, { censusTowns = true } = {}) {
  const level = entry.level === 'neighborhood' && /^ubos_nphc/.test(String(entry.source || ''))
    ? LOCATION_LEVEL_PRIORITY.parish
    : (LOCATION_LEVEL_PRIORITY[entry.level] || 0);
  // A town kept under its parish: above every parish and ward, below the
  // places kept by hand.
  return censusTowns && CENSUS_TOWN_KEYS.has(entry.key) ? Math.max(level, CENSUS_TOWN_PRIORITY) : level;
}

/** Put on the list by hand, from adverts, not read from the census. */
function isKeptByHand(entry = {}) {
  return !/^ubos_nphc/.test(String(entry.source || ''));
}

function selectProminentCandidate(candidates = [], aliasKey = '', counts = new Map()) {
  if (candidates.length <= 1) return candidates[0] || null;
  // The census's word for a town decides between places only the census knows.
  // "10 acres at watuba": people sell in the Wattuba beside Matugga, and the
  // town of that name is in Kyankwanzi. Which one is still asked.
  const censusTowns = !candidates.some((entry) => isKeptByHand(entry) && !CENSUS_TOWN_KEYS.has(entry.key));
  const ranked = candidates.map((entry) => {
    const level = prominenceLevel(entry, { censusTowns });
    const knownMajor = KNOWN_MAJOR_LOCALITY_BY_ALIAS.get(aliasKey) === entry.key ? 1 : 0;
    return {
      entry,
      // The place everybody means by a name is not passed over for a census
      // town of that name: a bare "Buwaya" is the lakeside one in Wakiso.
      level: knownMajor ? Math.max(level, CENSUS_TOWN_PRIORITY) : level,
      listingCount: candidateListingCount(entry, counts),
      knownMajor
    };
  }).sort((a, b) => (
    b.level - a.level
    || b.knownMajor - a.knownMajor
    || b.listingCount - a.listingCount
    || a.entry.name.localeCompare(b.entry.name)
  ));
  const [first, second] = ranked;
  if (first.level > second.level) return first.entry;
  // The place everybody means by the name comes before a lead in listings.
  // 16 Nov 2026: one listing filed under the other Mutungo must not make the
  // name ambiguous again. 30 Dec 2026: it was worse than that. Every listing
  // a reviewer saved from the review screen, which looks the name up with no
  // district, was filed under whichever Mutungo had the most listings; once
  // the village on Kigo Road (Wakiso) had a clear lead, "Mutungo Hill"
  // blocks went there too, and each one made the lead bigger. A lead in
  // listings decides only between places with nobody's usual meaning.
  const majors = ranked.filter((row) => row.knownMajor && row.level === first.level);
  if (majors.length === 1) return majors[0].entry;
  const listingLeadIsClear = first.listingCount >= 3
    && first.listingCount >= Math.max(second.listingCount + 3, second.listingCount * 2);
  if (listingLeadIsClear) return first.entry;
  return null;
}

function resolveCanonicalUgandaLocation(value = '', suppliedDistrict = '', options = {}) {
  const districtHint = districtHintFromQuery(value, suppliedDistrict);
  const attempts = locationQueryAttempts(value);
  // "Entebbe Road Akright City" is a registered place alias, but the query
  // normalizer drops uncomma'd phrases that contain a road word. If the whole
  // string is an exact alias, still try it. Bare "Entebbe Road" is not an alias.
  const rawValue = String(value || '').trim();
  const rawKey = normalizeLocationKey(rawValue);
  if (rawValue && rawKey && !attempts.some((attempt) => attempt.normalized === rawKey)) {
    if (exactAliasCandidates(rawValue, districtHint).length) {
      attempts.unshift({ value: rawValue, normalized: rawKey, noise_stripped: false });
    }
  }
  const firstSegment = String(value || '').split(',')[0].trim();
  if (firstSegment && String(value || '').includes(',')) {
    const firstSegmentKey = normalizeLocationKey(firstSegment);
    if (firstSegmentKey && !attempts.some((attempt) => attempt.normalized === firstSegmentKey)) {
      attempts.unshift({
        value: firstSegment,
        normalized: firstSegmentKey,
        noise_stripped: false
      });
    }
  }
  // "Kamuvobe, Mityana, Central" must resolve the village, not the district
  // that follows. If the first comma part is a real place we do not know,
  // skip later district/region/country attempts so staff are not shown a
  // district match that the review desk then refuses to auto-fill.
  const firstPlaceKnown = firstCommaSegmentIsKnownPlace(value, districtHint);
  let candidates = [];
  let matchedAttempt = null;
  for (const attempt of attempts) {
    if (!firstPlaceKnown && queryIsCoarseAdminUnit(attempt.value)) continue;
    candidates = exactAliasCandidates(attempt.value, districtHint, { noiseStripped: attempt.noise_stripped });
    if (candidates.length) {
      matchedAttempt = attempt;
      break;
    }
  }
  if (!candidates.length) {
    return { status: 'unmatched', match: null, candidates: [], confidence: 0, match_type: 'unmatched' };
  }
  const firstSegmentKey = matchedAttempt?.normalized || normalizeLocationKey(String(value || '').split(',')[0]);
  const directDistrict = candidates.find((entry) => (
    entry.level === 'district'
    && normalizeLocationKey(entry.district) === firstSegmentKey
  ));
  if (directDistrict && !suppliedDistrict) {
    return {
      status: 'matched',
      match: { ...directDistrict },
      candidates: [{ ...directDistrict }],
      confidence: 1,
      match_type: 'exact_alias',
      matched_query: matchedAttempt?.value || String(value || '').trim()
    };
  }
  const districts = new Set(candidates.map((entry) => entry.district));
  const prominent = districts.size > 1 && !districtHint
    ? selectProminentCandidate(candidates, matchedAttempt?.normalized || '', options.counts)
    : candidates[0];
  if (districts.size > 1 && !districtHint && !prominent) {
    return {
      status: 'ambiguous',
      match: null,
      candidates: candidates.map((entry) => ({ ...entry })),
      confidence: 0,
      match_type: 'ambiguous_exact_alias',
      matched_query: matchedAttempt?.value || String(value || '').trim()
    };
  }
  return {
    status: 'matched',
    match: { ...(prominent || candidates[0]) },
    candidates: candidates.map((entry) => ({ ...entry })),
    confidence: 1,
    match_type: 'exact_alias',
    matched_query: matchedAttempt?.value || String(value || '').trim()
  };
}

const TEXT_LOCATION_ALIAS_STOP_KEYS = new Set([
  'central', 'city', 'district', 'division', 'east', 'home', 'north', 'parish',
  'region', 'south', 'town', 'uganda', 'ward', 'west',
  // Everyday listing words that are also the name of one parish somewhere:
  // "Entebbe City, near the police station, Umeme power" was flagged as
  // pointing to Tororo (parishes "Station" and "Umeme"). 8 Oct 2026.
  'station', 'umeme', 'church', 'park', 'university'
]);

// Single English words that are also a ward somewhere. "housing complex" was
// filed as Napak, and "peace of mind" as Yumbe. They count only when the
// caption also names that district. 13 Dec 2026: "1350 acres of
// cement rock (Pozolana) in Kapchorwa" went live as "Land for sale in Rock",
// Mbale's Rock ward; "industrial land" and "near the railway" would have gone
// the same way, to Mbale's Industrial division and Kasese's Railway ward.
// 23–24 Dec 2026: "kyapa", the Luganda for a land title ("kyapa mu ngalo",
// the title in hand), sent a seller's land to Kasese's Kyapa parish and a
// buyer's lead to an agent; "Were are you offices?" was filed in Were,
// Kapchorwa. Everyday words, in either language, count the same way.
const WEAK_ENGLISH_PLACE_ALIASES = new Set(['complex', 'peace', 'rock', 'industrial', 'railway', 'top hill', 'were', 'kyapa']);

function weakEnglishPlaceCorroborated(valueKey, entry) {
  // "Uganda" used to be enough. Every found-online post is titled "Kira, Uganda
  // - ...", so a flat in Kira was filed in Peace, Yumbe, and plots at "wakiso
  // bulondo, kyapa mu ngalo" in Kyapa, Kasese (1 Jan 2027).
  const districtKey = normalizeLocationKey(entry?.district || '');
  return Boolean(districtKey && aliasAppearsInValue(districtKey, valueKey));
}

function resolveCanonicalUgandaLocationFromText(value = '', suppliedDistrict = '') {
  const valueKey = normalizeLocationKey(value);
  const suppliedDistrictName = normalizeDistrict(suppliedDistrict);
  if (!valueKey) {
    return { status: 'unmatched', match: null, candidates: [], confidence: 0, match_type: 'unmatched' };
  }

  let found = aliasRows
    .filter((row) => row.aliasKey.length >= 4)
    .filter((row) => !TEXT_LOCATION_ALIAS_STOP_KEYS.has(row.aliasKey))
    .filter((row) => aliasAppearsInValue(row.aliasKey, valueKey))
    .filter((row) => {
      const aliasDistrict = normalizeDistrict(row.aliasKey);
      return !aliasDistrict
        || row.entry.district === aliasDistrict
        || suppliedDistrictName === row.entry.district;
    })
    .filter((row) => !suppliedDistrictName || row.entry.district === suppliedDistrictName)
    .map((row) => ({
      ...row,
      tokenCount: row.aliasKey.split(' ').length,
      levelPriority: TEXT_LOCATION_LEVEL_PRIORITY[row.entry.level] || 0
    }))
    .filter((row) => !WEAK_ENGLISH_PLACE_ALIASES.has(row.aliasKey) || weakEnglishPlaceCorroborated(valueKey, row.entry));

  if (!found.length) {
    return { status: 'unmatched', match: null, candidates: [], confidence: 0, match_type: 'unmatched' };
  }

  // "10 acres in Nakasongola, Kalungi" went live in Kalungi, Rakai, and
  // "Mukono Kisoga, along Katosi Rd" in Kisoga, Gomba: both names are in
  // several districts, and the words say which (1 Jan 2027). Where a name is
  // in a district the words give, the same name elsewhere is not meant. The
  // name of a road ("Masaka Road") gives no district.
  const districtsSaid = new Set(found
    .filter((row) => row.entry.level === 'district' && aliasNamesPlaceNotRoad(row.aliasKey, valueKey))
    .map((row) => row.entry.district));
  const settledNames = new Set(found
    .filter((row) => row.entry.level !== 'district' && districtsSaid.has(row.entry.district))
    .map((row) => row.aliasKey));
  found = found.filter((row) => !settledNames.has(row.aliasKey) || districtsSaid.has(row.entry.district));

  // The most specific place in a caption comes first ("Kigo", not "Entebbe"),
  // but between places of one name the town is not dropped for a parish.
  const byHand = new Set(found
    .filter((row) => row.entry.level === 'area' || (isKeptByHand(row.entry) && !CENSUS_TOWN_KEYS.has(row.entry.key)))
    .map((row) => row.aliasKey));
  const parishOf = new Set(found
    .filter((row) => row.levelPriority === TEXT_LOCATION_LEVEL_PRIORITY.parish)
    .map((row) => row.aliasKey));
  found = found.map((row) => (
    !byHand.has(row.aliasKey) && parishOf.has(row.aliasKey)
      && (['town', 'city'].includes(row.entry.level) || CENSUS_TOWN_KEYS.has(row.entry.key))
      ? { ...row, levelPriority: TEXT_LOCATION_LEVEL_PRIORITY.parish }
      : row
  ));

  // "50 acres on sale wakyaato in nakaseke district" (23 Dec 2026): the
  // district's two-word name outranked the one-word place inside it, and the
  // advert waited for "which area of Nakaseke it is in". A place in the
  // district that is named beats the district itself.
  const districtsNamed = new Set(found.filter((row) => row.entry.level === 'district').map((row) => row.entry.district));
  const inNamedDistrict = districtsNamed.size
    ? found.filter((row) => row.entry.level !== 'district' && districtsNamed.has(row.entry.district))
    : [];
  const ranked = inNamedDistrict.length ? found.filter((row) => row.entry.level !== 'district') : found;

  const bestTokenCount = Math.max(...ranked.map((row) => row.tokenCount));
  const tokenMatches = ranked.filter((row) => row.tokenCount === bestTokenCount);
  const bestLevelPriority = Math.max(...tokenMatches.map((row) => row.levelPriority));
  // "19 acres of land in Gayaza" (16 Nov 2026) was asked which of six other
  // districts it is in: the census has villages called Gayaza in each, and the
  // most specific level first dropped the Gayaza everybody means, the town in
  // Wakiso. A known major place stays in the running, where the caption names
  // the place itself: "Nakasaja Gayaza Road" is on the road, not in Gayaza.
  let bestMatches = tokenMatches.filter((row) => row.levelPriority === bestLevelPriority
    || (KNOWN_MAJOR_LOCALITY_BY_ALIAS.get(row.aliasKey) === row.entry.key
      && aliasNamesPlaceNotRoad(row.aliasKey, valueKey)));
  const bestAliasLength = Math.max(...bestMatches.map((row) => row.aliasKey.length));
  bestMatches = bestMatches.filter((row) => row.aliasKey.length === bestAliasLength);

  const unique = new Map(bestMatches.map((row) => [row.entry.key, row.entry]));
  let candidates = Array.from(unique.values());
  if (candidates.length > 1 && !suppliedDistrictName) {
    const mentionedDistricts = Array.from(new Set(
      registry
        .filter((entry) => entry.level === 'district')
        .filter((entry) => entry.aliases.some((alias) => aliasAppearsInValue(normalizeLocationKey(alias), valueKey)))
        .map((entry) => entry.district)
    ));
    if (mentionedDistricts.length === 1) {
      const districtMatches = candidates.filter((entry) => entry.district === mentionedDistricts[0]);
      if (districtMatches.length) candidates = districtMatches;
    }
  }

  if (candidates.length > 1 && new Set(candidates.map((entry) => entry.district)).size > 1) {
    // Another place named beside it settles which one. "Budo Kasenge" is the
    // Kasenge in Buddo's town in Wakiso, not the Kasenge in Mukono: rentals
    // there were listed under Mukono on 13 Nov 2026.
    const townKey = (entry) => normalizeLocationKey(entry.town || '');
    const nameKey = (entry) => normalizeLocationKey(entry.name || '');
    const besideEachOther = (a, b) => a.district === b.district && (
      (townKey(a) && townKey(a) === townKey(b))
      || (townKey(a) && townKey(a) === nameKey(b))
      || (townKey(b) && townKey(b) === nameKey(a))
    );
    const candidateNames = new Set(candidates.map(nameKey));
    const companions = found.map((row) => row.entry).filter((entry) => !candidateNames.has(nameKey(entry)));
    const supported = candidates.filter((entry) => companions.some((other) => besideEachOther(entry, other)));
    if (supported.length && new Set(supported.map((entry) => entry.district)).size === 1) candidates = supported;
  }

  if (candidates.length > 1) {
    const candidateKeys = new Set(candidates.map((entry) => entry.key));
    const matchingAliasKeys = new Set(
      bestMatches
        .filter((row) => candidateKeys.has(row.entry.key))
        .map((row) => row.aliasKey)
    );
    if (matchingAliasKeys.size === 1) {
      const [aliasKey] = matchingAliasKeys;
      const prominent = selectProminentCandidate(candidates, aliasKey);
      if (prominent) candidates = [prominent];
    }
  }

  if (candidates.length !== 1) {
    return {
      status: 'ambiguous',
      match: null,
      candidates: candidates.map((entry) => ({ ...entry })),
      confidence: 0,
      match_type: 'ambiguous_exact_alias_in_text'
    };
  }
  return {
    status: 'matched',
    match: { ...candidates[0] },
    candidates: candidates.map((entry) => ({ ...entry })),
    confidence: 1,
    match_type: 'exact_alias_in_text'
  };
}

function canonicalUgandaDistrictsMentionedInText(value = '', options = {}) {
  const valueKey = normalizeLocationKey(value);
  if (!valueKey) return [];
  const excludedAliasKeys = new Set(
    (Array.isArray(options.excludedTerms) ? options.excludedTerms : [])
      .flatMap((term) => {
        const termKey = normalizeLocationKey(term);
        return termKey ? [termKey, ...termKey.split(/\s+/)] : [];
      })
      .filter((termKey) => termKey.length >= 4)
  );
  const aliases = new Map();
  aliasRows
    .filter((row) => row.aliasKey.length >= 4)
    .filter((row) => !TEXT_LOCATION_ALIAS_STOP_KEYS.has(row.aliasKey))
    .filter((row) => !WEAK_ENGLISH_PLACE_ALIASES.has(row.aliasKey) || weakEnglishPlaceCorroborated(valueKey, row.entry))
    .filter((row) => !excludedAliasKeys.has(row.aliasKey))
    .filter((row) => aliasAppearsInValue(row.aliasKey, valueKey))
    .forEach((row) => {
      if (!aliases.has(row.aliasKey)) aliases.set(row.aliasKey, new Set());
      aliases.get(row.aliasKey).add(row.entry.district);
    });

  // Longest phrase first, and a matched phrase consumes its words: in
  // "Lubowa, Makindye-Ssabagabo" the Wakiso municipality must not also count
  // as the Kampala division "Makindye" (it raised a false "points to Kampala").
  const mentions = [];
  let remaining = ` ${valueKey} `;
  Array.from(aliases.keys())
    .sort((a, b) => (b.length - a.length) || a.localeCompare(b))
    .forEach((aliasKey) => {
      const needle = ` ${aliasKey} `;
      let index = remaining.indexOf(needle);
      if (index < 0) return; // already consumed by a longer phrase
      const position = index;
      while (index >= 0) {
        remaining = `${remaining.slice(0, index + 1)}${'#'.repeat(aliasKey.length)}${remaining.slice(index + 1 + aliasKey.length)}`;
        index = remaining.indexOf(needle);
      }
      const districts = aliases.get(aliasKey);
      // An unqualified alias shared by districts is not safe evidence.
      if (districts.size !== 1) return;
      mentions.push({ district: Array.from(districts)[0], position });
    });
  return Array.from(new Map(
    mentions
      .sort((a, b) => a.position - b.position)
      .map((mention) => [mention.district, mention.district])
  ).values());
}

function canonicalizeUgandaLocation(area = '', district = '') {
  const rawArea = String(area || '').split(',')[0].trim();
  const districtName = normalizeDistrict(district);
  if (!rawArea && !districtName) return null;

  if (rawArea) {
    const resolution = resolveCanonicalUgandaLocation(area, districtName);
    if (resolution.status === 'matched') return resolution.match;
    if (isExcludedLocationOnly(rawArea)) return null;
  }

  const areaDistrict = normalizeDistrict(rawArea);
  if (rawArea && !areaDistrict) return null;
  const fallbackDistrict = areaDistrict || districtName;
  if (!fallbackDistrict) return null;
  const existing = registry.find((entry) => entry.level === 'district' && entry.district === fallbackDistrict);
  if (existing) return { ...existing };
  return {
    name: fallbackDistrict,
    district: fallbackDistrict,
    level: 'district',
    lat: null,
    lng: null,
    aliases: [fallbackDistrict],
    key: `${normalizeLocationKey(fallbackDistrict)}:${normalizeLocationKey(fallbackDistrict)}`
  };
}

function aliasesForCanonicalLocation(location = {}) {
  const key = location.key || `${normalizeLocationKey(location.district)}:${normalizeLocationKey(location.name)}`;
  const matched = registry.find((entry) => entry.key === key);
  return (matched?.aliases || [location.name]).map(normalizeLocationKey).filter(Boolean);
}

function aliasesForDistrict(district = '') {
  const canonicalDistrict = normalizeDistrict(district);
  return Array.from(new Set(
    registry
      .filter((entry) => entry.district === canonicalDistrict)
      .flatMap((entry) => entry.aliases)
      .map(normalizeLocationKey)
      .filter(Boolean)
  ));
}

function canonicalizeLocationRows(rows = []) {
  const aggregates = new Map();
  rows.forEach((row) => {
    const canonicalId = row.canonical_location_id
      || row?.extra_fields?.canonical_location_id
      || row?.admin_extra_fields?.canonical_location_id;
    const canonical = canonicalLocationByKey(canonicalId)
      || canonicalizeUgandaLocation('', row.district);
    if (!canonical) return;
    const count = Math.max(0, Number(row.listing_count) || 0);
    const existing = aggregates.get(canonical.key) || {
      canonical_key: canonical.key,
      location: canonical.name,
      district: canonical.district,
      level: canonical.level,
      latitude: Number.isFinite(canonical.lat) ? canonical.lat : null,
      longitude: Number.isFinite(canonical.lng) ? canonical.lng : null,
      aliases: canonical.aliases || [canonical.name],
      listing_count: 0
    };
    existing.listing_count += count;
    aggregates.set(canonical.key, existing);
  });
  return Array.from(aggregates.values())
    .filter((row) => row.listing_count > 0)
    .sort((a, b) => b.listing_count - a.listing_count || a.location.localeCompare(b.location));
}

function canonicalLocationOptions() {
  return registry.map((entry) => ({
    canonical_key: entry.key,
    location: entry.name,
    district: entry.district,
    town: entry.town,
    subcounty: entry.subcounty || '',
    level: entry.level,
    latitude: Number.isFinite(entry.lat) ? entry.lat : null,
    longitude: Number.isFinite(entry.lng) ? entry.lng : null,
    aliases: entry.aliases,
    listing_count: 0
  }));
}

// Rows saved before the Bujuuko spelling correction store the old key.
// Lookups follow the new entry; nothing rewrites those rows.
const LEGACY_CANONICAL_LOCATION_KEYS = new Map([
  ['wakiso:bujjuko', 'wakiso:bujuuko'],
  // 1 Jan 2027: one town under two spellings each.
  ['wakiso:matuga', 'wakiso:matugga'],
  ['luwero:busika', 'luwero:busiika'],
  ['mpigi:muduma', 'mpigi:muduuma']
]);

// The codes listings may still carry for a place that was renamed or merged.
// 1 Jan 2027: 31 live listings had the old "wakiso:bujjuko" and no search for
// Bujuuko found one of them.
const LEGACY_KEYS_BY_KEY = new Map();
LEGACY_CANONICAL_LOCATION_KEYS.forEach((key, legacy) => {
  if (!LEGACY_KEYS_BY_KEY.has(key)) LEGACY_KEYS_BY_KEY.set(key, []);
  LEGACY_KEYS_BY_KEY.get(key).push(legacy);
});

function canonicalLocationByKey(value = '') {
  const key = String(value || '').trim().toLowerCase();
  if (!key) return null;
  const resolvedKey = LEGACY_CANONICAL_LOCATION_KEYS.get(key) || key;
  const matched = registryIndexByKey.get(resolvedKey);
  return matched ? { ...matched, aliases: [...matched.aliases] } : null;
}

function areaTextMatchesCanonicalLocation(area = '', candidate = null) {
  if (!candidate) return false;
  const areaKey = normalizeLocationKey(area);
  if (!areaKey) return false;
  if (areaKey === normalizeLocationKey(candidate.name)) return true;
  return (candidate.aliases || []).some((alias) => normalizeLocationKey(alias) === areaKey);
}

function canonicalLocationForRow(row = {}) {
  const extra = row?.extra_fields && typeof row.extra_fields === 'object' ? row.extra_fields : {};
  const adminExtra = row?.admin_extra_fields && typeof row.admin_extra_fields === 'object' ? row.admin_extra_fields : {};
  const canonicalId = row.canonical_location_id
    || extra.canonical_location_id
    || adminExtra.canonical_location_id;
  return canonicalLocationByKey(canonicalId)
    || canonicalizeUgandaLocation('', row.district);
}

// A district-level canonical (wakiso:wakiso) has no area name. A stored area
// that is not itself a district, and that the registry does not know, is still
// the place the listing was given (Namuseera has no node). A stored district
// name, a place the registry already has, or the distance word "From" stays
// blank: those are the labels this display exists to correct.
function specificStoredAreaForDistrictCanonical(row = {}, district = '') {
  const stored = String(row.area || '').trim();
  if (!stored) return null;
  const key = normalizeLocationKey(stored);
  if (!key || key === 'from') return null;
  const districtName = normalizeDistrict(district) || String(district || '').trim();
  if (normalizeLocationKey(districtName) === key) return null;
  if (normalizeDistrict(stored)) return null;
  if (canonicalizeUgandaLocation(stored, districtName)) return null;
  return stored;
}

function canonicalDisplayLocationForRow(row = {}) {
  const canonical = canonicalLocationForRow(row);
  if (!canonical) {
    return { canonical: null, area: null, district: normalizeDistrict(row.district) || null, level: null };
  }
  const districtLevel = ['district', 'region'].includes(canonical.level);
  return {
    canonical,
    area: districtLevel
      ? specificStoredAreaForDistrictCanonical(row, canonical.district)
      : canonical.name,
    district: canonical.district,
    level: canonical.level
  };
}

function trigrams(value = '') {
  const normalized = `  ${normalizeLocationKey(value)} `;
  const grams = new Set();
  for (let index = 0; index <= normalized.length - 3; index += 1) {
    grams.add(normalized.slice(index, index + 3));
  }
  return grams;
}

function trigramSimilarity(left = '', right = '') {
  const a = trigrams(left);
  const b = trigrams(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  a.forEach((gram) => {
    if (b.has(gram)) overlap += 1;
  });
  return (2 * overlap) / (a.size + b.size);
}

function levenshteinDistance(left = '', right = '') {
  const a = normalizeLocationKey(left);
  const b = normalizeLocationKey(right);
  if (!a) return b.length;
  if (!b) return a.length;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let row = 1; row <= a.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= b.length; column += 1) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1)
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[b.length];
}

function editSimilarity(left = '', right = '') {
  const a = normalizeLocationKey(left);
  const b = normalizeLocationKey(right);
  const longest = Math.max(a.length, b.length);
  return longest ? 1 - (levenshteinDistance(a, b) / longest) : 0;
}

// ---- Fuzzy place suggestions, measured once (19 Dec 2026) -----------------
// The stall profiler has named this file in every long freeze since 17 Dec:
// 22-45 s while an agent sent a batch on the evening of 18 Dec, and a 170 s
// one at 12:35 UTC that day. For each of the ~11,600 places, every alias was
// compared with every typed needle, and each comparison normalised both
// strings again, built two trigram sets and ran a whole edit-distance table
// with an array spread per row: 200-500 ms a call here, seconds on the
// server, several calls for one message. The numbers below are the ones the
// old code produced (tests/place-suggestions-fast-1219.test.js compares the
// two on a corpus of queries); trigrams are kept per alias, and a place that
// can only be kept by the fuzzy bar has only the pairs that can reach it
// measured in full.
const FUZZY_SUGGESTION_MIN = 0.72;
const GRAM_ALPHABET = 37; // ' ', a-z, 0-9: all a normalised key can hold
let useReferenceFuzzy = false;

function gramCharIndex(code) {
  if (code === 32) return 0;
  if (code >= 97 && code <= 122) return code - 96;
  if (code >= 48 && code <= 57) return code - 21;
  return -1;
}

// The distinct trigrams of a normalised key as numbers, in a Uint16Array, or
// null when the key holds a character outside the alphabet (never for a
// normalised key; the caller then falls back to trigramSimilarity).
function gramCodes(key) {
  const padded = `  ${key} `;
  const seen = new Set();
  for (let index = 0; index <= padded.length - 3; index += 1) {
    const a = gramCharIndex(padded.charCodeAt(index));
    const b = gramCharIndex(padded.charCodeAt(index + 1));
    const c = gramCharIndex(padded.charCodeAt(index + 2));
    if (a < 0 || b < 0 || c < 0) return null;
    seen.add(((a * GRAM_ALPHABET) + b) * GRAM_ALPHABET + c);
  }
  return Uint16Array.from(seen);
}

// Which letters a key uses, as two bit masks (' ' and a-z, then 0-9), or
// null outside the alphabet. A letter one key has and the other lacks costs
// at least one edit, which rules most pairs out without the table.
function letterMasks(key) {
  let low = 0;
  let high = 0;
  for (let index = 0; index < key.length; index += 1) {
    const letter = gramCharIndex(key.charCodeAt(index));
    if (letter < 0) return null;
    if (letter < 27) low |= (1 << letter); else high |= (1 << (letter - 27));
  }
  return { low, high };
}

function bitCount(value) {
  let bits = value - ((value >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
}

// No edit script between the two keys is shorter than this.
function editLowerBound(needle, alias) {
  const lengthGap = Math.abs(needle.key.length - alias.key.length);
  if (!needle.letters || !alias.letters) return lengthGap;
  const onlyNeedle = bitCount(needle.letters.low & ~alias.letters.low) + bitCount(needle.letters.high & ~alias.letters.high);
  const onlyAlias = bitCount(alias.letters.low & ~needle.letters.low) + bitCount(alias.letters.high & ~needle.letters.high);
  return Math.max(lengthGap, onlyNeedle, onlyAlias);
}

function fuzzyKeyInfo(value = '') {
  const key = normalizeLocationKey(value);
  const codes = gramCodes(key);
  return {
    value,
    key,
    codes,
    gramSet: codes ? new Set(codes) : null,
    gramCount: codes ? codes.length : 0,
    letters: letterMasks(key)
  };
}

const entryFuzzyKeyCache = new WeakMap();
// An entry's normalised aliases with their trigrams, worked out once.
function entryFuzzyKeys(entry, aliasKeys) {
  let infos = entryFuzzyKeyCache.get(entry);
  if (!infos) {
    infos = aliasKeys.map((alias) => ({ alias, ...fuzzyKeyInfo(alias) }));
    entryFuzzyKeyCache.set(entry, infos);
  }
  return infos;
}

// A typed needle's trigrams as a lookup table, borrowed for one call and
// handed back clean, so a comparison is an array read rather than a hash.
const GRAM_TABLE_SIZE = GRAM_ALPHABET * GRAM_ALPHABET * GRAM_ALPHABET;
const spareGramTables = [];
function lendGramTable(needle) {
  if (!needle.codes) return needle;
  const table = spareGramTables.pop() || new Uint8Array(GRAM_TABLE_SIZE);
  for (let index = 0; index < needle.codes.length; index += 1) table[needle.codes[index]] = 1;
  return { ...needle, gramTable: table };
}
function returnGramTable(needle) {
  if (!needle.gramTable) return;
  for (let index = 0; index < needle.codes.length; index += 1) needle.gramTable[needle.codes[index]] = 0;
  if (spareGramTables.length < 64) spareGramTables.push(needle.gramTable);
  needle.gramTable = null;
}

function sharedGrams(needle, alias) {
  const codes = alias.codes;
  let overlap = 0;
  if (needle.gramTable) {
    const table = needle.gramTable;
    for (let index = 0; index < codes.length; index += 1) overlap += table[codes[index]];
  } else {
    for (let index = 0; index < codes.length; index += 1) {
      if (needle.gramSet.has(codes[index])) overlap += 1;
    }
  }
  return overlap;
}

function trigramScore(needle, alias) {
  if (!needle.codes || !alias.codes) return trigramSimilarity(needle.key, alias.key);
  if (!needle.gramCount || !alias.gramCount) return 0;
  return (2 * sharedGrams(needle, alias)) / (needle.gramCount + alias.gramCount);
}

// trigramScore when it can be at least floor; -1 once it plainly cannot.
function trigramScoreAtLeast(needle, alias, floor) {
  if (!needle.codes || !alias.codes || !needle.gramTable) {
    const score = trigramScore(needle, alias);
    return score >= floor ? score : -1;
  }
  if (!needle.gramCount || !alias.gramCount) return -1;
  const codes = alias.codes;
  const table = needle.gramTable;
  // Shared trigrams needed, a hair low so rounding can never drop a pair.
  const needed = (floor * (needle.gramCount + alias.gramCount)) / 2 - 1e-9;
  let overlap = 0;
  for (let index = 0; index < codes.length; index += 1) {
    overlap += table[codes[index]];
    if (overlap + (codes.length - index - 1) < needed) return -1;
  }
  const score = (2 * overlap) / (needle.gramCount + alias.gramCount);
  return score >= floor ? score : -1;
}

let editRow = new Int32Array(64);
function editRowFor(length) {
  if (editRow.length < length + 1) editRow = new Int32Array(length + 1);
  return editRow;
}

// levenshteinDistance for two normalised keys: the same table, one row kept.
function editDistance(a, b) {
  if (!a) return b.length;
  if (!b) return a.length;
  const columns = b.length;
  const row = editRowFor(columns);
  for (let column = 0; column <= columns; column += 1) row[column] = column;
  for (let line = 1; line <= a.length; line += 1) {
    let diagonal = row[0];
    row[0] = line;
    const letter = a.charCodeAt(line - 1);
    for (let column = 1; column <= columns; column += 1) {
      const above = row[column];
      let value = row[column - 1] + 1;
      if (above + 1 < value) value = above + 1;
      const swap = diagonal + (letter === b.charCodeAt(column - 1) ? 0 : 1);
      if (swap < value) value = swap;
      row[column] = value;
      diagonal = above;
    }
  }
  return row[columns];
}

// The exact distance when it is at most limit, otherwise limit + 1. Only the
// band of the table within limit of the diagonal can hold such a path.
function editDistanceWithin(a, b, limit) {
  const lines = a.length;
  const columns = b.length;
  if (Math.abs(lines - columns) > limit) return limit + 1;
  if (!lines) return columns;
  if (!columns) return lines;
  const over = limit + 1;
  const row = editRowFor(columns);
  for (let column = 0; column <= columns; column += 1) row[column] = column <= limit ? column : over;
  for (let line = 1; line <= lines; line += 1) {
    const from = Math.max(1, line - limit);
    const to = Math.min(columns, line + limit);
    let diagonal = row[from - 1];
    row[from - 1] = from - 1 === 0 && line <= limit ? line : over;
    let lowest = row[from - 1];
    const letter = a.charCodeAt(line - 1);
    for (let column = from; column <= to; column += 1) {
      const above = row[column];
      let value = row[column - 1] + 1;
      if (above + 1 < value) value = above + 1;
      const swap = diagonal + (letter === b.charCodeAt(column - 1) ? 0 : 1);
      if (swap < value) value = swap;
      if (value > over) value = over;
      row[column] = value;
      diagonal = above;
      if (value < lowest) lowest = value;
    }
    if (lowest > limit) return over;
  }
  return Math.min(row[columns], over);
}

// Math.max(trigramSimilarity, editSimilarity) for one pair, as before.
function fuzzyPairScore(needle, alias) {
  const trigram = trigramScore(needle, alias);
  const longest = Math.max(needle.key.length, alias.key.length);
  return Math.max(trigram, longest ? 1 - (editDistance(needle.key, alias.key) / longest) : 0);
}

// The pair the old code put first (highest score, earliest pair on a tie).
// With a floor, only a pair scoring at least the floor can be returned and
// the others are not measured in full; the score of a returned pair is exact.
function bestFuzzyPair(needles, aliases, floor = 0) {
  let best;
  for (const needle of needles) {
    for (const alias of aliases) {
      let score;
      if (!floor) {
        score = fuzzyPairScore(needle, alias);
      } else {
        const longest = Math.max(needle.key.length, alias.key.length);
        if (!longest) continue;
        const gramCeiling = needle.codes && alias.codes && needle.gramCount && alias.gramCount
          ? (2 * Math.min(needle.gramCount, alias.gramCount)) / (needle.gramCount + alias.gramCount)
          : 1;
        const limit = Math.floor((1 - floor) * longest) + 1;
        const distance = editLowerBound(needle, alias) > limit
          ? limit + 1
          : editDistanceWithin(needle.key, alias.key, limit);
        if (distance <= limit) {
          const edit = 1 - (distance / longest);
          score = gramCeiling <= edit ? edit : Math.max(trigramScore(needle, alias), edit);
        } else {
          // The edit similarity is below the floor here, so only the trigram
          // score can keep the pair.
          if (gramCeiling < floor) continue;
          score = trigramScoreAtLeast(needle, alias, floor);
        }
        if (score < floor) continue;
      }
      if (best === undefined || score > best.score) best = { alias: alias.alias, score };
    }
  }
  return best;
}

// The old code, kept so the tests can hold the two side by side.
function referenceBestFuzzyPair(needles, aliasKeys) {
  const fuzzyPairs = needles.flatMap((needle) => aliasKeys.map((alias) => ({
    alias,
    score: Math.max(trigramSimilarity(needle, alias), editSimilarity(needle, alias))
  })));
  return fuzzyPairs.sort((left, right) => right.score - left.score)[0];
}

const SUGGESTION_FUZZY_MAX_CHARS = 60;
const SUGGESTION_TYPED_MAX_CHARS = 120;
const entryAliasKeyCache = new WeakMap();
// Normalised aliases of a registry entry, computed once.
function entryAliasKeys(entry) {
  let keys = entryAliasKeyCache.get(entry);
  if (!keys) {
    keys = entry.aliases.map(normalizeLocationKey).filter(Boolean);
    entryAliasKeyCache.set(entry, keys);
  }
  return keys;
}
const SUGGESTION_QUERY_MAX_CHARS = 2000;

function queryLooksLikeBugema(value = '') {
  return /\bbugema\b/i.test(String(value || ''));
}

function districtLooksLikeWakisoContext(district = '', query = '') {
  const blob = `${district} ${query}`.toLowerCase();
  return /\bwakiso\b/.test(blob) || /\bgayaza\b/.test(blob);
}

function crossDistrictStaffLocationHints(rawQuery = '', district = '') {
  if (!queryLooksLikeBugema(rawQuery) || !districtLooksLikeWakisoContext(district, rawQuery)) return [];
  const entry = canonicalLocationByKey('luwero:bugema');
  if (!entry) return [];
  return [{
    canonical_key: entry.key,
    location: 'Bugema',
    display_label: 'Bugema (Luwero)',
    district: 'Luwero',
    town: entry.town || 'Bugema',
    level: entry.level,
    latitude: Number.isFinite(entry.lat) ? entry.lat : null,
    longitude: Number.isFinite(entry.lng) ? entry.lng : null,
    aliases: [...(entry.aliases || [])],
    listing_count: 0,
    match: 'cross_district_hint',
    did_you_mean: true,
    auto_resolvable: false,
    confidence: 0.8,
    hint: 'Bugema is in Luwero, beside Bugema University / the Gayaza road — not in Wakiso.',
  }];
}

function canonicalLocationSuggestions(rawQuery = '', counts = new Map(), limit = 8, options = {}) {
  const query = String(rawQuery || '').slice(0, SUGGESTION_QUERY_MAX_CHARS);
  const attempts = locationQueryAttempts(query);
  const freeTextAttempts = freeTextLocationQueryAttempts(query);
  const freeTextByNormalized = new Map();
  freeTextAttempts.forEach((attempt) => {
    if (!freeTextByNormalized.has(attempt.normalized)) freeTextByNormalized.set(attempt.normalized, []);
    freeTextByNormalized.get(attempt.normalized).push(attempt);
  });
  if (!attempts.length && !freeTextAttempts.length) return [];
  const exactResolution = resolveCanonicalUgandaLocation(query, '', { counts });
  const meaningfulRoadTokens = normalizeLocationKey(query)
    .split(' ')
    .filter((token) => token && !/^(?:road|rd|street|st|avenue|ave|highway|bypass|expressway)$/.test(token));
  const isBareRoadLabel = ROAD_LOCATION_NOISE_PATTERN.test(String(query || '')) && meaningfulRoadTokens.length <= 1;
  const isExcludedNonRoadLabel = isExcludedLocationOnly(query) && !ROAD_LOCATION_NOISE_PATTERN.test(String(query || ''));
  if (exactResolution.status !== 'matched' && (isBareRoadLabel || isExcludedNonRoadLabel)) return [];
  const resolutionCandidateKeys = new Set(exactResolution.candidates.map((entry) => entry.key));
  const searchableAttempts = attempts.filter((attempt) => (
    !isExcludedLocationOnly(attempt.value)
    && !(attempt.noise_stripped && normalizeDistrict(attempt.value))
  ));
  const typedQuery = query.length <= SUGGESTION_TYPED_MAX_CHARS;
  // Prefix/contains/fuzzy only for something that looks like a typed place
  // (up to SUGGESTION_TYPED_MAX_CHARS); a long message only matches exactly
  // or as free text. None of this depends on the place, so it is worked out
  // once a call rather than once for each of the ~11,600 places.
  const comparableNeedles = typedQuery ? searchableAttempts.map((attempt) => attempt.normalized) : [];
  // Fuzzy matching is for a typed place name. A whole message (2,000
  // characters of an agent bot's greeting) used to be edit-distanced against
  // every alias of all 11,400 places: 260 s of CPU on the only web core, the
  // 10 Oct 09:24 stall (C4). Long needles only match exactly / as free text.
  const fuzzyNeedles = comparableNeedles.filter((needle) => needle.length <= SUGGESTION_FUZZY_MAX_CHARS);
  const fuzzyEligible = fuzzyNeedles.some((needle) => needle.length >= 5);
  const fuzzyNeedleInfos = useReferenceFuzzy ? [] : fuzzyNeedles.map(fuzzyKeyInfo).map(lendGramTable);
  const scoreEntry = (entry) => {
    const aliasKeys = entryAliasKeys(entry);
    const exactAttemptIndex = attempts.findIndex((attempt) => (
      aliasKeys.includes(attempt.normalized)
      && !(attempt.noise_stripped && normalizeDistrict(attempt.value))
    ));
    const selectedExact = exactResolution.status === 'matched'
      && exactResolution.match?.key === entry.key;
    const resolutionExact = exactResolution.status === 'matched'
      && resolutionCandidateKeys.has(entry.key);
    const exact = exactAttemptIndex >= 0 || resolutionExact;
    // The same list as before, built only for a place a free-text attempt
    // names (most places: none).
    let freeTextMatches = [];
    for (let aliasIndex = 0; aliasIndex < aliasKeys.length; aliasIndex += 1) {
      const named = freeTextByNormalized.get(aliasKeys[aliasIndex]);
      if (named) named.forEach((attempt) => freeTextMatches.push({ attempt, aliasIndex }));
    }
    if (freeTextMatches.length > 1) {
      freeTextMatches = freeTextMatches.sort((left, right) => (
        right.attempt.token_count - left.attempt.token_count
        || left.attempt.position - right.attempt.position
      ));
    }
    const freeTextMatch = !exact ? freeTextMatches[0] : null;
    const prefix = !exact && !freeTextMatch && comparableNeedles.some((needle) => aliasKeys.some((alias) => alias.startsWith(needle)));
    const contains = !exact && !freeTextMatch && comparableNeedles.some((needle) => aliasKeys.some((alias) => alias.includes(needle)));
    const otherMatch = exact || Boolean(freeTextMatch) || prefix || contains;
    let bestFuzzy;
    if (useReferenceFuzzy) {
      bestFuzzy = referenceBestFuzzyPair(fuzzyNeedles, aliasKeys);
    } else if (otherMatch) {
      bestFuzzy = bestFuzzyPair(fuzzyNeedleInfos, entryFuzzyKeys(entry, aliasKeys));
    } else {
      // Kept only at the fuzzy bar, so only pairs that can reach it count.
      if (!fuzzyEligible) return null;
      bestFuzzy = bestFuzzyPair(fuzzyNeedleInfos, entryFuzzyKeys(entry, aliasKeys), FUZZY_SUGGESTION_MIN);
    }
    const fuzzy = fuzzyNeedles.length
      ? bestFuzzy?.score || 0
      : 0;
    const matchRank = exact ? 5 : freeTextMatch ? 4 : prefix ? 3 : contains ? 2 : (fuzzyEligible && fuzzy >= FUZZY_SUGGESTION_MIN) ? 1 : 0;
    if (!matchRank) return null;
    const alternativeExact = resolutionExact && !selectedExact;
    const prominentAlias = bestFuzzy?.alias || freeTextMatch?.attempt.normalized || '';
    const knownMajor = KNOWN_MAJOR_LOCALITY_BY_ALIAS.get(prominentAlias) === entry.key;
    return {
      canonical_key: entry.key,
      location: entry.name,
      district: entry.district,
      town: entry.town,
      level: entry.level,
      latitude: Number.isFinite(entry.lat) ? entry.lat : null,
      longitude: Number.isFinite(entry.lng) ? entry.lng : null,
      aliases: [...entry.aliases],
      listing_count: Number(counts.get(entry.key) || 0),
      match: exact ? (alternativeExact ? 'alternative_exact_alias' : 'exact_alias') : freeTextMatch ? 'free_text_exact' : prefix ? 'prefix' : contains ? 'contains' : 'fuzzy',
      did_you_mean: alternativeExact || Boolean(freeTextMatch) || (!exact && !prefix && !contains),
      match_rank: matchRank,
      score: matchRank * 10 + (freeTextMatch ? 0 : fuzzy)
        + (exact ? Math.max(0, 1 - (exactAttemptIndex * 0.01)) : 0)
        + (freeTextMatch ? Math.max(0, 1 - (freeTextMatch.attempt.position * 0.1)) + (freeTextMatch.attempt.token_count * 0.01) : 0),
      confidence: exact || freeTextMatch ? 1 : prefix ? 0.94 : contains ? 0.88 : Number(fuzzy.toFixed(3)),
      auto_resolvable: selectedExact,
      known_major: knownMajor,
      free_text_position: freeTextMatch?.attempt.position ?? null
    };
  };
  let scored;
  try {
    scored = registry.map(scoreEntry);
  } finally {
    fuzzyNeedleInfos.forEach(returnGramTable);
  }
  const ranked = scored
    .filter(Boolean)
    .sort((a, b) => b.match_rank - a.match_rank
      || Number(b.auto_resolvable) - Number(a.auto_resolvable)
      || ((a.match === 'free_text_exact' && b.match === 'free_text_exact') ? (a.free_text_position - b.free_text_position) : 0)
      || Number(b.known_major) - Number(a.known_major)
      || b.listing_count - a.listing_count
      || b.score - a.score
      || a.location.localeCompare(b.location));
  const exactRanked = exactResolution.status === 'matched'
    ? ranked.filter((entry) => resolutionCandidateKeys.has(entry.canonical_key))
    : ranked;
  const hints = crossDistrictStaffLocationHints(rawQuery, options.district || '');
  const merged = [];
  const seen = new Set();
  for (const item of [...hints, ...exactRanked]) {
    if (!item || seen.has(item.canonical_key)) continue;
    seen.add(item.canonical_key);
    merged.push(item);
  }
  return merged.slice(0, Math.max(1, Math.min(40, Number(limit) || 8)));
}

function canonicalLocationSearchScope(keys = [], nearbyKm = 0) {
  const selected = Array.from(new Set(keys))
    .map(canonicalLocationByKey)
    .filter(Boolean)
    .slice(0, 5);
  const exact = new Map();
  const nearby = new Map();
  const radius = Math.max(0, Math.min(7, Number(nearbyKm) || 0));
  selected.forEach((location) => {
    exact.set(location.key, location);
    // Exact means the requested canonical ID only. City and district nodes used
    // to expand silently here, which made nearby=0 return other areas.
    if (!radius) return;
    registry
      .filter((entry) => entry.level !== 'district' && entry.key !== location.key)
      .forEach((entry) => {
        const distance = haversineKm(location, entry);
        if (distance != null && distance <= radius && !exact.has(entry.key)) {
          nearby.set(entry.key, { ...entry, distance_km: Number(distance.toFixed(2)) });
        }
      });
  });
  // A listing saved before a place was renamed or merged keeps its old code.
  for (const found of [exact, nearby]) {
    Array.from(found.values()).forEach((location) => {
      (LEGACY_KEYS_BY_KEY.get(location.key) || []).forEach((key) => found.set(key, { ...location, key }));
    });
  }
  return {
    selected,
    exact: Array.from(exact.values()),
    nearby: Array.from(nearby.values()).sort((a, b) => a.distance_km - b.distance_km),
  };
}

function canonicalLocationRollupCounts(counts = new Map()) {
  const direct = counts instanceof Map ? counts : new Map(Object.entries(counts || {}));
  const rolled = new Map(direct);
  registry.forEach((location) => {
    if (location.level !== 'district') return;
    const descendants = registryEntriesByDistrict.get(location.district) || [];
    const total = descendants.reduce((sum, child) => sum + Math.max(0, Number(direct.get(child.key)) || 0), 0);
    rolled.set(location.key, total);
  });
  return rolled;
}

function haversineKm(a = {}, b = {}) {
  if (![a.lat, a.lng, b.lat, b.lng].every((value) => Number.isFinite(Number(value)))) return null;
  const toRadians = (degrees) => (Number(degrees) * Math.PI) / 180;
  const dLat = toRadians(Number(b.lat) - Number(a.lat));
  const dLng = toRadians(Number(b.lng) - Number(a.lng));
  const chord = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * (2 * Math.atan2(Math.sqrt(chord), Math.sqrt(1 - chord)));
}

// Pin-based resolution for the list-property map (26 Oct 2026). A geocoder
// answer for a landmark ("Kira Junior School") names a village the catalogue
// does not have ("Jjanda"), then the town ("Kira") and the district ("Wakiso").
// The page used to try only the most specific part, so the cascade stayed empty.
// Order: the specific parts, then the nearest known area centroid close to the
// pin, then the town parts, then a wider nearest centroid, then the district.
const ADDRESS_PART_SUFFIX = /\s+(?:capital\s+city|city|municipality|municipal\s+council|town\s+council|town|division|district|sub\s*county)$/;
const ADDRESS_PART_IGNORED = /^(?:uganda|central|eastern|western|northern)(?:\s+region)?$/;
const NEAR_AREA_KM = 2;
const WIDE_AREA_KM = 6;
const PART_MATCH_MAX_KM = 15;
const POINT_LEVELS = new Set(['area', 'neighborhood', 'parish', 'town', 'city']);

function looseLocationKey(value = '') {
  return normalizeLocationKey(value).replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');
}

let looseAliasIndex = null;
function looseAliasEntries(value = '') {
  if (!looseAliasIndex) {
    looseAliasIndex = new Map();
    aliasRows.forEach((row) => {
      const loose = looseLocationKey(row.alias);
      if (loose.length < 4) return;
      if (!looseAliasIndex.has(loose)) looseAliasIndex.set(loose, new Map());
      looseAliasIndex.get(loose).set(row.entry.key, row.entry);
    });
  }
  return Array.from((looseAliasIndex.get(looseLocationKey(value)) || new Map()).values());
}

function addressPartVariants(part = '') {
  const clean = String(part || '').trim();
  const key = normalizeLocationKey(clean);
  if (!key || ADDRESS_PART_IGNORED.test(key)) return [];
  const stripped = key.replace(ADDRESS_PART_SUFFIX, '').trim();
  return Array.from(new Set([clean, stripped].filter(Boolean)));
}

function cleanAddressParts(parts = []) {
  const list = Array.isArray(parts) ? parts : String(parts || '').split('|');
  return Array.from(new Set(list.map((part) => String(part || '').trim().slice(0, 80)).filter(Boolean))).slice(0, 8);
}

function districtFromAddressParts(parts = []) {
  for (const part of parts) {
    for (const variant of addressPartVariants(part)) {
      const district = normalizeDistrict(variant);
      if (district) return district;
    }
  }
  return '';
}

function matchAddressPart(part, districtHint, point) {
  for (const variant of addressPartVariants(part)) {
    let candidates = exactAliasCandidates(variant, districtHint);
    if (!candidates.length) {
      candidates = looseAliasEntries(variant).filter((entry) => !districtHint || entry.district === districtHint);
    }
    candidates = candidates.filter((entry) => entry.level !== 'district' && entry.level !== 'county' && entry.level !== 'subcounty');
    if (!candidates.length) continue;
    if (point) {
      // A same-name place far from the pin is a different place.
      const near = candidates
        .map((entry) => ({ entry, distance: pinDistanceKm(point, entry) }))
        .filter((row) => row.distance == null || row.distance <= PART_MATCH_MAX_KM)
        .sort((a, b) => (a.distance ?? PART_MATCH_MAX_KM) - (b.distance ?? PART_MATCH_MAX_KM)
          || (LOCATION_LEVEL_PRIORITY[b.entry.level] || 0) - (LOCATION_LEVEL_PRIORITY[a.entry.level] || 0));
      if (near.length) return { entry: near[0].entry, distance: near[0].distance };
      continue;
    }
    const districts = new Set(candidates.map((entry) => entry.district));
    if (districts.size === 1) return { entry: candidates[0], distance: null };
  }
  return null;
}

function entryPinPoint(entry = {}) {
  if (Number.isFinite(entry.lat) && Number.isFinite(entry.lng)) return entry;
  return borrowedCentroidByKey.get(entry.key) || null;
}

function pinDistanceKm(point, entry) {
  const centre = entryPinPoint(entry);
  return centre ? haversineKm(point, centre) : null;
}

// Every place's centre on a 0.001° grid, built when first asked.
let centresByCell = null;
function centresNear(lat, lng) {
  if (!centresByCell) {
    centresByCell = new Map();
    registry.forEach((entry) => {
      if (!POINT_LEVELS.has(entry.level)) return;
      const point = entryPinPoint(entry);
      if (!point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lng))) return;
      const cell = `${Math.round(Number(point.lat) * 1000)}:${Math.round(Number(point.lng) * 1000)}`;
      if (!centresByCell.has(cell)) centresByCell.set(cell, []);
      centresByCell.get(cell).push({ entry, lat: Number(point.lat), lng: Number(point.lng) });
    });
  }
  const out = [];
  const la = Math.round(lat * 1000);
  const lo = Math.round(lng * 1000);
  for (let i = -2; i <= 2; i += 1) {
    for (let j = -2; j <= 2; j += 1) out.push(...(centresByCell.get(`${la + i}:${lo + j}`) || []));
  }
  return out;
}

/**
 * The place whose centre a listing's pin is on, when that is not the
 * listing's own place and the listing's own place is well away from it
 * (8 Dec 2026): a Kololo listing pinned on Ntinda's centre is not "100 m from
 * Ntinda". Returns that place's name, or ''.
 */
function pinIsAnotherPlacesCentre({ lat, lng, area = '' } = {}, { toleranceDeg = 0.0015, ownWithinKm = 1 } = {}) {
  const la = Number(lat);
  const lo = Number(lng);
  const own = String(area || '').trim();
  if (!Number.isFinite(la) || !Number.isFinite(lo) || !own) return '';
  const centre = centresNear(la, lo).find((item) => Math.abs(item.lat - la) <= toleranceDeg && Math.abs(item.lng - lo) <= toleranceDeg);
  if (!centre) return '';
  if (normalizeLocationKey(centre.entry.name) === normalizeLocationKey(own)) return '';
  const hit = resolveCanonicalUgandaLocation(own);
  const ownPoint = hit && hit.status === 'matched' ? entryPinPoint(hit.match) : null;
  if (!ownPoint) return '';
  if (haversineKm({ lat: la, lng: lo }, ownPoint) <= ownWithinKm) return '';
  return centre.entry.name;
}

function nearestCanonicalArea(point, districtHint = '', maxKm = NEAR_AREA_KM) {
  if (!point) return null;
  let best = null;
  const pool = districtHint ? (registryEntriesByDistrict.get(districtHint) || []) : registry;
  pool.forEach((entry) => {
    if (!POINT_LEVELS.has(entry.level)) return;
    const distance = pinDistanceKm(point, entry);
    if (distance == null || distance > maxKm) return;
    if (!best || distance < best.distance) best = { entry, distance };
  });
  return best;
}

/*
 * One name, several districts, and the places beside it say which.
 *
 * 1 Jan 2027: "20 acres on sale. Location; Kalongo after Bamugolode, about
 * 25kms from Kikyusa town" went live in Kalongo, Agago, in the north: the town
 * outranks the sub-county of that name in Nakasongola, where Bamugolodde is,
 * and the two places beside it were not looked at. The same hour "THIS SCHOOL
 * IN KASAGATI KITI ... few km from kasangati" went live in Kalungu.
 *
 * Only places the words say are near count: so many km from one, after it,
 * near it, or written right beside the name. One of them near the place chosen
 * keeps it. When they are all far from it, the place of the same name near
 * them is the one meant; when there is none, the agent is asked.
 */
const NEIGHBOUR_FAR_KM = 90;
const NEIGHBOUR_NEAR_KM = 60;
const NEIGHBOUR_NAME = "([A-Za-z][A-Za-z'\u2019]{3,}(?:[ -]+[A-Za-z][A-Za-z'\u2019]{3,})?)";
const NEIGHBOUR_AT_A_DISTANCE = new RegExp(`(?:\\b(\\d+(?:[.,]\\d+)?)|\\b(?:just\\s+)?(?:a\\s+)?few)\\s*(?:km|kms|kilomet(?:er|re)s?|miles?|mins?|minutes?)\\b\\s*(?:away\\s+|drive\\s+)?(?:from|off|after|before|past|to)\\s+(?:the\\s+)?${NEIGHBOUR_NAME}`, 'gi');
const NEIGHBOUR_BESIDE = new RegExp(`\\b(?:near|next\\s+to|close\\s+to|after|past|beyond|before)\\s+(?:the\\s+)?${NEIGHBOUR_NAME}`, 'gi');

function placesNamed(words = '') {
  const tries = [words, String(words).split(/[ -]+/)[0]];
  for (const name of [...new Set(tries.map((item) => String(item || '').trim()).filter(Boolean))]) {
    if (TEXT_LOCATION_ALIAS_STOP_KEYS.has(normalizeLocationKey(name)) || WEAK_ENGLISH_PLACE_ALIASES.has(normalizeLocationKey(name))) continue;
    const exact = exactAliasCandidates(name);
    const entries = exact.length ? exact : looseAliasEntries(name);
    if (!entries.length) continue;
    const major = KNOWN_MAJOR_LOCALITY_BY_ALIAS.get(normalizeLocationKey(name));
    const known = major ? entries.filter((entry) => entry.key === major) : [];
    return known.length ? known : entries;
  }
  return [];
}

function placePoint(entry = {}) {
  // The district shapes are read only when a place has no pin of its own.
  return entryPinPoint(entry) || require('./ugandaDistricts').districtCentre(entry.district || '');
}

function placesApartKm(a, b) {
  const from = placePoint(a);
  const to = placePoint(b);
  return from && to ? haversineKm(from, to) : null;
}

/** The places a text says are near the one it is about, each with every place of that name. */
function neighboursInText(text = '', area = '') {
  const own = looseLocationKey(area);
  const said = [];
  const add = (words, { km = null, said: nearSaid = true } = {}) => {
    // "off Gayaza road", "from the Kampala highway": a road is not a place.
    if (!words || /\b(?:road|rd|highway|street|avenue|bypass|expressway)\b/i.test(words)) return;
    const entries = placesNamed(words);
    if (!entries.length || entries.some((entry) => looseLocationKey(entry.name) === own)) return;
    // Enough to ask about: a distance in km, or a place we wrote down ourselves
    // ("near Market" is a parish somewhere).
    const sure = nearSaid && (km != null || entries.some((entry) => !/^ubos/.test(String(entry.source || ''))));
    said.push({ words, km, entries, sure });
  };
  const clean = String(text || '').replace(/[*_~]+/g, ' ').replace(/[ \t]+/g, ' ');
  const followedByRoad = (match) => /^\s*(?:road|rd|highway|street|avenue)\b/i.test(clean.slice(match.index + match[0].length));
  for (const match of clean.matchAll(NEIGHBOUR_AT_A_DISTANCE)) if (!followedByRoad(match)) add(match[2], { km: match[1] ? Number(String(match[1]).replace(',', '.')) : 5 });
  for (const match of clean.matchAll(NEIGHBOUR_BESIDE)) if (!followedByRoad(match)) add(match[1]);
  const name = String(area || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (name) {
    const before = clean.match(new RegExp(`\\b([A-Za-z'\u2019]{4,})[ ,/(-]{1,3}${name}\\b`, 'i'));
    const after = clean.match(new RegExp(`\\b${name}[ ,/(-]{1,3}([A-Za-z'\u2019]{4,})\\b(?!\\s*(?:road|rd|highway|street|avenue)\\b)`, 'i'));
    // "Seguku Katale" names one place with a word that is another somewhere
    // else: beside the name it can settle which one is meant, never ask.
    if (before) add(before[1], { said: false });
    if (after) add(after[1], { said: false });
  }
  return said.filter((item) => !item.entries.every((entry) => entry.key === 'kampala:kampala') || (item.km != null && item.km <= 60));
}

/**
 * Whether the places a text puts beside `area` agree with the district it was
 * given: { verdict: 'keep' }, { verdict: 'move', entry } to the place of that
 * name near them, or { verdict: 'ask', districts } when there is none we know.
 */
function placeByItsNeighbours(text = '', { area = '', district = '', key = '' } = {}) {
  const keep = { verdict: 'keep' };
  const districtName = normalizeDistrict(district);
  const areaKey = normalizeLocationKey(area);
  if (!areaKey || !districtName) return keep;
  if (aliasAppearsInValue(normalizeLocationKey(districtName), normalizeLocationKey(text)) && normalizeLocationKey(districtName) !== areaKey) return keep;
  const named = [...new Map([...exactAliasCandidates(area), ...looseAliasEntries(area)].map((entry) => [entry.key, entry])).values()]
    .filter((entry) => entry.level !== 'district');
  const current = named.find((entry) => key && entry.key === key) || named.find((entry) => entry.district === districtName);
  if (!current) return keep;
  const neighbours = neighboursInText(text, area);
  if (!neighbours.length) return keep;
  const nearest = (entry, neighbour) => {
    const all = neighbour.entries.map((other) => (other.district === entry.district ? 0 : placesApartKm(entry, other))).filter((km) => km != null);
    return all.length ? Math.min(...all) : null;
  };
  const far = (neighbour) => {
    const km = nearest(current, neighbour);
    // So many km, and it is that far: nothing to settle.
    return km != null && km > Math.max(NEIGHBOUR_FAR_KM, neighbour.km ? neighbour.km * 1.7 + 30 : 0);
  };
  if (!neighbours.every(far)) return keep;
  const near = named.filter((entry) => entry.district !== current.district)
    .filter((entry) => neighbours.some((neighbour) => { const km = nearest(entry, neighbour); return km != null && km <= NEIGHBOUR_NEAR_KM; }));
  const districts = [...new Set(near.map((entry) => entry.district))];
  if (districts.length === 1) {
    const [best] = near.sort((a, b) => (LOCATION_LEVEL_PRIORITY[b.level] || 0) - (LOCATION_LEVEL_PRIORITY[a.level] || 0));
    return { verdict: 'move', entry: { ...best }, beside: neighbours[0].words };
  }
  if (!neighbours.some((neighbour) => neighbour.sure)) return keep;
  return { verdict: 'ask', districts: districts.length ? districts : [...new Set(named.map((entry) => entry.district))], beside: neighbours[0].words };
}

function resolveCanonicalUgandaLocationFromAddress({ specific = [], broad = [], lat, lng } = {}) {
  const specificParts = cleanAddressParts(specific);
  const broadParts = cleanAddressParts(broad);
  const point = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && String(lat ?? '').trim() !== '' && String(lng ?? '').trim() !== ''
    ? { lat: Number(lat), lng: Number(lng) }
    : null;
  const districtHint = districtFromAddressParts([...broadParts, ...specificParts]);
  const result = (found, resolvedBy, part = '') => ({
    status: 'matched',
    match: { ...found.entry },
    resolved_by: resolvedBy,
    matched_part: part || null,
    distance_km: found.distance == null ? null : Number(found.distance.toFixed(2)),
    district_hint: districtHint || null
  });
  for (const part of specificParts) {
    const found = matchAddressPart(part, districtHint, point);
    if (found) return result(found, 'address_part', part);
  }
  const near = nearestCanonicalArea(point, districtHint, NEAR_AREA_KM);
  if (near) return result(near, 'nearest_area');
  for (const part of broadParts) {
    const found = matchAddressPart(part, districtHint, point);
    if (found) return result(found, 'address_part', part);
  }
  const wide = nearestCanonicalArea(point, districtHint, WIDE_AREA_KM);
  if (wide) return result(wide, 'nearest_area');
  if (districtHint) {
    const entry = canonicalLocationByKey(`${normalizeLocationKey(districtHint)}:${normalizeLocationKey(districtHint)}`);
    if (entry) return result({ entry, distance: point ? pinDistanceKm(point, entry) : null }, 'district');
  }
  return { status: 'unmatched', match: null, resolved_by: null, matched_part: null, distance_km: null, district_hint: districtHint || null };
}

// Main-road searches name a corridor, not a district. "Entebbe Road" is the
// places along that road (Kitende, Nalumunye, …). These aliases are not place
// aliases and are not district evidence: staff location checks still strip
// road phrases before a district is read from the text.
const MAIN_ROAD_CORRIDORS = [
  {
    key: 'road:entebbe-road',
    name: 'Entebbe Road',
    aliases: ['Entebbe Road', 'Entebbe Rd', 'Kampala-Entebbe Road', 'Kampala Entebbe Road', 'Kampala–Entebbe Road'],
    areas: [
      ['Najjanankumbi', 'Kampala'], ['Namasuba', 'Wakiso'], ['Lubowa', 'Wakiso'], ['Seguku', 'Wakiso'],
      ['Zana', 'Wakiso'], ['Bunamwaya', 'Wakiso'], ['Ndejje', 'Wakiso'], ['Lweza', 'Wakiso'],
      ['Kajjansi', 'Wakiso'], ['Kitende', 'Wakiso'], ['Bwebajja', 'Wakiso'], ['Akright City', 'Wakiso'],
      ['Namulanda', 'Wakiso'], ['Kisubi', 'Wakiso'], ['Kawuku', 'Wakiso'], ['Abayita Ababiri', 'Wakiso'],
      ['Kitala', 'Wakiso'], ['Nkumba', 'Wakiso'], ['Katabi', 'Wakiso'], ['Entebbe', 'Wakiso'],
      ['Nalumunye', 'Wakiso']
    ]
  },
  {
    key: 'road:gayaza-road',
    name: 'Gayaza Road',
    aliases: ['Gayaza Road', 'Gayaza Rd'],
    areas: [
      ['Kisaasi', 'Kampala'], ['Kyanja', 'Kampala'], ['Komamboga', 'Kampala'], ['Kanyanya', 'Kampala'],
      ['Mpererwe', 'Kampala'], ['Najjera', 'Wakiso'], ['Kungu', 'Wakiso'], ['Kasangati', 'Wakiso'],
      ['Gayaza', 'Wakiso'], ['Wampewo', 'Wakiso'], ['Namulonge', 'Wakiso'], ['Katalemwa', 'Wakiso'],
      ['Kiwenda', 'Wakiso']
    ]
  },
  {
    key: 'road:jinja-road',
    name: 'Jinja Road',
    aliases: ['Jinja Road', 'Jinja Rd', 'Kampala-Jinja Road', 'Kampala Jinja Road'],
    areas: [
      ['Nakawa', 'Kampala'], ['Mbuya', 'Kampala'], ['Bugolobi', 'Kampala'], ['Kinawataka', 'Kampala'],
      ['Kyambogo', 'Kampala'], ['Kireka', 'Wakiso'], ['Bweyogerere', 'Wakiso'], ['Namanve', 'Mukono'],
      ['Seeta', 'Mukono'], ['Mukono', 'Mukono'], ['Nalufenya', 'Jinja'], ['Bugembe', 'Jinja'],
      ['Jinja', 'Jinja']
    ]
  },
  {
    key: 'road:bombo-road',
    name: 'Bombo Road',
    aliases: ['Bombo Road', 'Bombo Rd', 'Kampala-Bombo Road', 'Kampala Bombo Road'],
    areas: [
      ['Wandegeya', 'Kampala'], ['Makerere', 'Kampala'], ['Mulago', 'Kampala'], ['Bwaise', 'Kampala'],
      ['Kawempe', 'Kampala'], ['Kalerwe', 'Kampala'], ['Maganjo', 'Wakiso'], ['Kawanda', 'Wakiso'],
      ['Matugga', 'Wakiso'], ['Bombo', 'Luwero']
    ]
  },
  {
    key: 'road:hoima-road',
    name: 'Hoima Road',
    aliases: ['Hoima Road', 'Hoima Rd', 'Kampala-Hoima Road', 'Kampala Hoima Road'],
    areas: [
      ['Busega', 'Kampala'], ['Nansana', 'Wakiso'], ['Nabweru', 'Wakiso'], ['Kayunga', 'Wakiso'],
      ['Bulenga', 'Wakiso'], ['Sentema', 'Wakiso'], ['Buloba', 'Wakiso'], ['Nkoowe', 'Wakiso'],
      ['Kakiri', 'Wakiso']
    ]
  },
  {
    key: 'road:masaka-road',
    name: 'Masaka Road',
    aliases: ['Masaka Road', 'Masaka Rd', 'Kampala-Masaka Road', 'Kampala Masaka Road'],
    areas: [
      ['Nateete', 'Kampala'], ['Ndeeba', 'Kampala'], ['Najjanankumbi', 'Kampala'], ['Bunamwaya', 'Wakiso'],
      ['Kyengera', 'Wakiso'], ['Nabbingo', 'Wakiso'], ['Nalumunye', 'Wakiso'], ['Maya', 'Wakiso'],
      ['Nsangi', 'Wakiso'], ['Mpigi', 'Mpigi'], ['Masaka', 'Masaka']
    ]
  },
  {
    key: 'road:mityana-road',
    name: 'Mityana Road',
    aliases: ['Mityana Road', 'Mityana Rd', 'Kampala-Mityana Road', 'Kampala Mityana Road'],
    areas: [
      ['Busega', 'Kampala'], ['Bulenga', 'Wakiso'], ['Buloba', 'Wakiso'], ['Mityana', 'Mityana']
    ]
  },
  {
    key: 'road:ntinda-kira-road',
    name: 'Ntinda-Kira Road',
    aliases: ['Ntinda-Kira Road', 'Ntinda Kira Road', 'Ntinda/Kira Road', 'Kira Road', 'Kira Rd', 'Ntinda Road', 'Ntinda Rd'],
    areas: [
      ['Ntinda', 'Kampala'], ['Bukoto', 'Kampala'], ['Naguru', 'Kampala'], ['Kiwatule', 'Kampala'],
      ['Naalya', 'Wakiso'], ['Namugongo', 'Wakiso'], ['Najjera', 'Wakiso'], ['Kyaliwajjala', 'Wakiso'],
      ['Kira', 'Wakiso']
    ]
  },
  // Kayunga Road and Mukono–Kayunga Road are the same tarmac corridor from
  // the Kampala side (Gayaza–Kalagi–Nakifuma–Kayunga) and the Mukono side
  // (Mukono–Kiyunga, joining that highway). They are search corridors, not
  // neighbourhoods: staff still pick a place along the road, never the road
  // name itself.
  {
    key: 'road:kayunga-road',
    name: 'Kayunga Road',
    aliases: [
      'Kayunga Road', 'Kayunga Rd', 'Mukono-Kayunga Road', 'Mukono Kayunga Road',
      'Mukono–Kayunga Road', 'Kampala-Kayunga Road', 'Kampala Kayunga Road',
      'Gayaza-Kayunga Road', 'Gayaza Kayunga Road'
    ],
    areas: [
      ['Gayaza', 'Wakiso'], ['Kalagi', 'Mukono'], ['Kiyunga', 'Mukono'],
      ['Nakifuma', 'Mukono'], ['Kasawo', 'Mukono'], ['Kabembe', 'Mukono'],
      ['Kayunga Central', 'Kayunga'], ['Kangulumira', 'Kayunga'], ['Nazigo', 'Kayunga']
    ]
  },
  // Bandali Rise: the nightlife strip in Bugolobi (Nakawa, Kampala), centre
  // 0.3184929, 32.6200278 (OpenStreetMap way 45504290). Searched by name with
  // or without "Road", so its aliases do not all contain the word "road".
  {
    key: 'road:bandali-rise',
    name: 'Bandali Rise',
    aliases: [
      'Bandali Rise', 'Bandaly Rise', 'Bandali', 'Bandaly',
      'Bandali Rise Bugolobi', 'Bandaly Rise Bugolobi', 'Bugolobi Bandali Rise',
      'Bandali Road', 'Bandaly Road'
    ],
    areas: [
      ['Bugolobi', 'Kampala'], ['Mbuya', 'Kampala'], ['Nakawa', 'Kampala'],
      ['Luzira', 'Kampala'], ['Naguru', 'Kampala']
    ]
  }
];

function roadQueryKey(value = '') {
  return normalizeLocationKey(value)
    .replace(/\b(?:rd|road)\b/g, 'road')
    .replace(/\s+/g, ' ')
    .trim();
}

const mainRoadByKey = new Map();
const mainRoadByAlias = new Map();
MAIN_ROAD_CORRIDORS.forEach((road) => {
  const areas = road.areas.map(([name, district]) => {
    const key = `${normalizeLocationKey(district)}:${normalizeLocationKey(name)}`;
    const entry = registry.find((item) => item.key === key) || null;
    return {
      name,
      district,
      key: entry && entry.level !== 'district' ? entry.key : '',
      level: entry?.level || '',
      entry: entry && entry.level !== 'district' ? entry : null
    };
  });
  const record = { ...road, areas };
  mainRoadByKey.set(road.key, record);
  road.aliases.forEach((alias) => {
    const aliasKey = roadQueryKey(alias);
    if (aliasKey) mainRoadByAlias.set(aliasKey, record);
  });
});

function mainRoadCorridorByKey(value = '') {
  const key = String(value || '').trim().toLowerCase();
  return mainRoadByKey.get(key) || null;
}

function mainRoadCorridorByQuery(value = '') {
  const key = roadQueryKey(value);
  if (!key) return null;
  const hit = mainRoadByAlias.get(key) || null;
  // Named roads only, unless the whole text is a registered alias (Bandali Rise).
  if (!hit || (!/\broad\b/.test(key) && !NON_ROAD_CORRIDOR_ALIASES.has(key))) return null;
  return hit;
}
// Aliases of a road corridor that do not say "road" (Bandali Rise).
const NON_ROAD_CORRIDOR_ALIASES = new Set(['bandali rise', 'bandaly rise', 'bandali', 'bandaly', 'bandali rise bugolobi', 'bandaly rise bugolobi', 'bugolobi bandali rise']);

function mainRoadLiveListingCount(road, rows = []) {
  if (!road) return 0;
  const areaKeys = new Set((road.areas || []).map((area) => String(area.key || '').trim().toLowerCase()).filter(Boolean));
  const areaNames = new Set((road.areas || []).map((area) => String(area.name || '').trim().toLowerCase()).filter(Boolean));
  const districts = new Set((road.areas || []).map((area) => String(area.district || '').trim().toLowerCase()).filter(Boolean));
  let total = 0;
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const count = Math.max(0, Number(row.listing_count ?? row.count) || 0);
    if (!count) return;
    const canonicalId = String(row.canonical_location_id || row.canonical_key || '').trim().toLowerCase();
    const area = String(row.area || '').split(',')[0].trim().toLowerCase();
    const district = String(row.district || '').trim().toLowerCase();
    const keyMatch = canonicalId && areaKeys.has(canonicalId);
    const areaMatch = area && areaNames.has(area) && (!district || districts.has(district));
    if (keyMatch || areaMatch) total += count;
  });
  return total;
}

function mainRoadSearchScope(keysOrQueries = []) {
  const roads = [];
  const seenRoads = new Set();
  (Array.isArray(keysOrQueries) ? keysOrQueries : [keysOrQueries]).forEach((value) => {
    const road = mainRoadCorridorByKey(value) || mainRoadCorridorByQuery(value);
    if (!road || seenRoads.has(road.key)) return;
    seenRoads.add(road.key);
    roads.push(road);
  });
  const exact = [];
  const seenLocations = new Set();
  const areaNames = [];
  const areaDistricts = [];
  roads.forEach((road) => {
    road.areas.forEach((area) => {
      areaNames.push(area.name.toLowerCase());
      areaDistricts.push(area.district.toLowerCase());
      if (!area.entry || seenLocations.has(area.entry.key)) return;
      seenLocations.add(area.entry.key);
      exact.push(area.entry);
    });
  });
  return {
    roads: roads.map((road) => ({ key: road.key, name: road.name })),
    selected: exact,
    exact,
    nearby: [],
    area_names: Array.from(new Set(areaNames)),
    area_districts: Array.from(new Set(areaDistricts))
  };
}


function inAreaKeysForSelectedLocations(selected = []) {
  const keys = new Set();
  const prefixes = new Set();
  const { basePlaceName, isNumberedChildName } = require('./publicLocationTypeahead');
  (Array.isArray(selected) ? selected : []).forEach((location) => {
    if (!location) return;
    if (location.key) keys.add(location.key);
    const district = location.district || (location.level === 'district' ? location.name : '');
    if (location.level === 'district' && district) {
      const prefix = normalizeLocationKey(district);
      if (prefix) prefixes.add(`${prefix}:`);
      return;
    }
    const parentName = location.name || location.location || '';
    const parentBase = basePlaceName(parentName);
    if (!parentBase || !district) return;
    const pool = registryEntriesByDistrict.get(district) || [];
    pool.forEach((entry) => {
      if (!isNumberedChildName(entry.name)) return;
      if (basePlaceName(entry.name) !== parentBase) return;
      if (entry.key) keys.add(entry.key);
    });
  });
  return { keys: Array.from(keys), prefixes: Array.from(prefixes) };
}

module.exports = {
  CANONICAL_LOCATION_COUNT: registry.length,
  canonicalTownName,
  canonicalLocationByKey,
  areaTextMatchesCanonicalLocation,
  canonicalLocationForRow,
  canonicalDisplayLocationForRow,
  canonicalizeUgandaLocation,
  resolveCanonicalUgandaLocation,
  resolveCanonicalUgandaLocationFromText,
  resolveCanonicalUgandaLocationFromAddress,
  canonicalLocationPinPoint: entryPinPoint,
  pinIsAnotherPlacesCentre,
  placeByItsNeighbours,
  canonicalUgandaDistrictsMentionedInText,
  canonicalizeLocationRows,
  canonicalLocationOptions,
  canonicalLocationRollupCounts,
  canonicalLocationSearchScope,
  inAreaKeysForSelectedLocations,
  canonicalLocationSuggestions,
  crossDistrictStaffLocationHints,
  aliasesForCanonicalLocation,
  aliasesForDistrict,
  normalizeDistrict,
  normalizeLocationKey,
  normalizeLocationQueryCandidates,
  freeTextLocationQueryAttempts,
  haversineKm,
  isExcludedLocationOnly,
  trigramSimilarity,
  editSimilarity,
  __fuzzyForTests: {
    bestFuzzyPair,
    referenceBestFuzzyPair,
    editDistance,
    editDistanceWithin,
    editLowerBound,
    fuzzyKeyInfo,
    levenshteinDistance,
    useReference(on) { useReferenceFuzzy = Boolean(on); }
  },
  mainRoadCorridorByKey,
  mainRoadCorridorByQuery,
  mainRoadLiveListingCount,
  mainRoadSearchScope,
  MAIN_ROAD_CORRIDORS
};
