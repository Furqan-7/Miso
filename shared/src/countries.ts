/**
 * Country code → how it's written in job posts, plus its main tech cities, its states, and state codes after a
 * comma ("Bellevue, WA"). Codes that also mean a country or an Indian state are left out: "Madurai, TN" isn't Tennessee.
 */
export interface Country {
  name: string;
  re: RegExp;
  cities?: RegExp;
  states?: RegExp;
  codes?: RegExp;
}

export const COUNTRIES: Record<string, Country> = {
  IN: { name: "India", re: /\bindia\b|\bpan[- ]india\b/i, cities: /\b(bangalore|bengaluru|mumbai|bombay|delhi|gurgaon|gurugram|noida|hyderabad|pune|chennai|madras|kolkata|calcutta|ahmedabad|jaipur|kochi|cochin|indore|chandigarh|mohali|coimbatore|madurai|thiruvananthapuram|trivandrum|surat|lucknow|kanpur|bhubaneswar|bhopal|nagpur|nashik|vadodara|rajkot|mysore|mysuru|mangalore|visakhapatnam|vizag|patna|guwahati|goa)\b/i,
    states: /\b(karnataka|maharashtra|telangana|tamil ?nadu|kerala|gujarat|haryana|uttar pradesh|madhya pradesh|andhra pradesh|west bengal|rajasthan|odisha)\b/i },
  US: { name: "the US", re: /\b(USA|usa|US|[Uu]nited [Ss]tates|UNITED STATES)\b|\bU\.S\.(A\.)?/, cities: /\b(san francisco|bay area|silicon valley|palo alto|mountain view|menlo park|redwood city|san mateo|sunnyvale|santa clara|san jose|berkeley|oakland|seattle|los angeles|santa monica|irvine|san diego|sacramento|las vegas|denver|boulder|chicago|austin|dallas|houston|san antonio|new york|nyc|brooklyn|manhattan|boston|miami|orlando|tampa|fort lauderdale|atlanta|philadelphia|pittsburgh|raleigh|charlotte|portland|phoenix|salt lake city|minneapolis|milwaukee|indianapolis|cincinnati|cleveland|detroit|nashville|kansas city|st\.? louis|baltimore|washington,? d\.?c)\b/i,
    states: /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|puerto rico|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|wisconsin|wyoming|new england|west coast|east coast|midwest)\b/i,
    // "Toronto, CA" is Canada
    codes: /,\s*(?:AK|AZ|CO|DC|FL|HI|IA|KS|KY|MA|MD|MI|MO|NC|ND|NH|NJ|NM|NV|NY|OH|OK|PA|RI|TX|VA|VT|WA|WI|WV|WY)\b|(?<!\b(?:Toronto|Vancouver|Montreal|Montréal|Ottawa|Calgary|Edmonton|Waterloo|Halifax|Winnipeg|AB|BC|MB|NB|NS|ON|QC|Ontario|Alberta|British Columbia)),\s*CA\b|\b(?:SF|SSF|NYC|NY)\b/ },
  CA: { name: "Canada", re: /\bcanad(?:a|ian)\b/i, cities: /\b(toronto|vancouver|montreal|montréal|ottawa|calgary|edmonton|waterloo|kitchener|mississauga|winnipeg|saskatoon|halifax)\b/i, states: /\b(ontario|quebec|québec|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick)\b/i, codes: /,\s*(?:AB|BC|MB|NB|NS|ON|QC|CAN)\b/ },
  GB: { name: "the UK", re: /\b(united kingdom|(?<!new )england|scotland|(?<!new south )wales|great britain)\b|\bUK\b/i, cities: /\b(london|manchester|edinburgh|glasgow|bristol|leeds|liverpool|sheffield|nottingham|cardiff|belfast)\b/i },
  IE: { name: "Ireland", re: /(?<!\bnorthern )\bireland\b/i, cities: /\b(dublin|galway|limerick)\b/i },
  DE: { name: "Germany", re: /\b(germany|deutschland)\b/i, cities: /\b(berlin|munich|münchen|hamburg|cologne|köln|frankfurt|stuttgart|düsseldorf|dusseldorf|leipzig|dresden|bremen|hannover|hanover|nuremberg|nürnberg|karlsruhe|heidelberg|freiburg|bielefeld|bonn)\b/i },
  FR: { name: "France", re: /\bfrance\b/i, cities: /\b(paris|lyon|toulouse|marseille|bordeaux|nantes|lille|grenoble|montpellier|strasbourg)\b/i },
  NL: { name: "the Netherlands", re: /\b(netherlands|holland)\b/i, cities: /\b(amsterdam|rotterdam|utrecht|eindhoven|the hague|den haag|delft|groningen)\b/i },
  ES: { name: "Spain", re: /\bspain\b/i, cities: /\b(madrid|barcelona|valencia|malaga|málaga|seville|sevilla|bilbao)\b/i },
  PT: { name: "Portugal", re: /\bportugal\b/i, cities: /\b(lisbon|lisboa|porto|braga)\b/i },
  IT: { name: "Italy", re: /\bitaly\b/i, cities: /\b(milan|milano|rome|turin|bologna)\b/i },
  SE: { name: "Sweden", re: /\bsweden\b/i, cities: /\b(stockholm|gothenburg|malmö|malmo|uppsala)\b/i },
  NO: { name: "Norway", re: /\bnorway\b/i, cities: /\b(oslo|bergen|trondheim)\b/i },
  DK: { name: "Denmark", re: /\bdenmark\b/i, cities: /\b(copenhagen|aarhus)\b/i },
  FI: { name: "Finland", re: /\bfinland\b/i, cities: /\b(helsinki|espoo|tampere)\b/i },
  IS: { name: "Iceland", re: /\biceland\b/i, cities: /\breykjav[ií]k\b/i },
  CH: { name: "Switzerland", re: /\bswitzerland\b/i, cities: /\b(zurich|zürich|geneva|lausanne|basel|zug)\b/i },
  AT: { name: "Austria", re: /\baustria\b/i, cities: /\b(vienna|graz|linz)\b/i },
  BE: { name: "Belgium", re: /\bbelgium\b/i, cities: /\b(brussels|ghent|antwerp|leuven)\b/i },
  PL: { name: "Poland", re: /\bpoland\b/i, cities: /\b(warsaw|krakow|kraków|wroclaw|wrocław|gdansk|gdańsk|poznan|poznań|katowice)\b/i },
  CZ: { name: "Czechia", re: /\b(czechia|czech republic)\b/i, cities: /\b(prague|brno)\b/i },
  HU: { name: "Hungary", re: /\bhungary\b/i, cities: /\bbudapest\b/i },
  RO: { name: "Romania", re: /\bromania\b/i, cities: /\b(bucharest|cluj)\b/i },
  GR: { name: "Greece", re: /\bgreece\b/i, cities: /\b(athens|thessaloniki)\b/i },
  CY: { name: "Cyprus", re: /\bcyprus\b/i, cities: /\b(nicosia|limassol)\b/i },
  MT: { name: "Malta", re: /\bmalta\b/i, cities: /\bvalletta\b/i },
  EE: { name: "Estonia", re: /\bestonia\b/i, cities: /\b(tallinn|tartu)\b/i },
  LV: { name: "Latvia", re: /\blatvia\b/i, cities: /\briga\b/i },
  LT: { name: "Lithuania", re: /\blithuania\b/i, cities: /\b(vilnius|kaunas)\b/i },
  BG: { name: "Bulgaria", re: /\bbulgaria\b/i, cities: /\b(sofia|plovdiv)\b/i },
  HR: { name: "Croatia", re: /\bcroatia\b/i, cities: /\bzagreb\b/i },
  SK: { name: "Slovakia", re: /\bslovakia\b/i, cities: /\bbratislava\b/i },
  SI: { name: "Slovenia", re: /\bslovenia\b/i, cities: /\bljubljana\b/i },
  LU: { name: "Luxembourg", re: /\bluxembourg\b/i },
  UA: { name: "Ukraine", re: /\bukraine\b/i, cities: /\b(kyiv|kiev|lviv|kharkiv|odesa|odessa)\b/i },
  RS: { name: "Serbia", re: /\bserbia\b/i, cities: /\b(belgrade|novi sad)\b/i },
  BA: { name: "Bosnia and Herzegovina", re: /\bbosnia\b/i, cities: /\bsarajevo\b/i },
  MK: { name: "North Macedonia", re: /\bmacedonia\b/i, cities: /\bskopje\b/i },
  ME: { name: "Montenegro", re: /\bmontenegro\b/i, cities: /\bpodgorica\b/i },
  AL: { name: "Albania", re: /\balbania\b/i, cities: /\btirana\b/i },
  MD: { name: "Moldova", re: /\bmoldova\b/i, cities: /\bchi[sș]in[aă]u\b/i },
  BY: { name: "Belarus", re: /\bbelarus\b/i, cities: /\bminsk\b/i },
  RU: { name: "Russia", re: /\brussia\b/i, cities: /\bmoscow\b/i },
  // The US state is far more common in job posts, so the name alone isn't enough
  GE: { name: "Georgia (the country)", re: /\b(republic of georgia|georgia \(the country\))/i, cities: /\b(tbilisi|batumi)\b/i },
  AM: { name: "Armenia", re: /\barmenia\b/i, cities: /\byerevan\b/i },
  AZ: { name: "Azerbaijan", re: /\bazerbaijan\b/i, cities: /\bbaku\b/i },
  KZ: { name: "Kazakhstan", re: /\bkazakhstan\b/i, cities: /\b(almaty|astana)\b/i },
  UZ: { name: "Uzbekistan", re: /\buzbekistan\b/i, cities: /\btashkent\b/i },
  TR: { name: "Türkiye", re: /\b(turkey|türkiye)\b/i, cities: /\b(istanbul|ankara|izmir)\b/i },
  IL: { name: "Israel", re: /\bisrael\b/i, cities: /\b(tel[- ]aviv|jerusalem|haifa|herzliya|ramat gan)\b/i },
  AE: { name: "the UAE", re: /\b(uae|united arab emirates)\b/i, cities: /\b(dubai|abu dhabi|sharjah)\b/i },
  SA: { name: "Saudi Arabia", re: /\bsaudi( arabia)?\b|\bKSA\b/i, cities: /\b(riyadh|jeddah|dammam)\b/i },
  QA: { name: "Qatar", re: /\bqatar\b/i, cities: /\bdoha\b/i },
  KW: { name: "Kuwait", re: /\bkuwait\b/i },
  BH: { name: "Bahrain", re: /\bbahrain\b/i, cities: /\bmanama\b/i },
  OM: { name: "Oman", re: /\boman\b/i, cities: /\bmuscat\b/i },
  JO: { name: "Jordan", re: /\bjordan\b/i, cities: /\bamman\b/i },
  LB: { name: "Lebanon", re: /\blebanon\b/i, cities: /\bbeirut\b/i },
  PK: { name: "Pakistan", re: /\bpakistan\b/i, cities: /\b(karachi|lahore|islamabad|rawalpindi|faisalabad)\b/i },
  BD: { name: "Bangladesh", re: /\bbangladesh\b/i, cities: /\b(dhaka|chittagong|chattogram)\b/i },
  LK: { name: "Sri Lanka", re: /\bsri lanka\b/i, cities: /\bcolombo\b/i },
  NP: { name: "Nepal", re: /\bnepal\b/i, cities: /\bkathmandu\b/i },
  SG: { name: "Singapore", re: /\bsingapore\b/i },
  MY: { name: "Malaysia", re: /\bmalaysia\b/i, cities: /\b(kuala lumpur|penang)\b/i },
  PH: { name: "the Philippines", re: /\bphilippines\b/i, cities: /\b(manila|cebu|makati)\b/i },
  ID: { name: "Indonesia", re: /\bindonesia\b/i, cities: /\b(jakarta|bandung|surabaya|bali)\b/i },
  TH: { name: "Thailand", re: /\bthailand\b/i, cities: /\b(bangkok|chiang mai)\b/i },
  VN: { name: "Vietnam", re: /\bvietnam\b/i, cities: /\b(ho chi minh|hanoi|da nang)\b/i },
  KH: { name: "Cambodia", re: /\bcambodia\b/i, cities: /\bphnom penh\b/i },
  MM: { name: "Myanmar", re: /\bmyanmar\b/i, cities: /\byangon\b/i },
  CN: { name: "China", re: /\bchina\b/i, cities: /\b(shanghai|beijing|shenzhen|hangzhou|guangzhou|chengdu)\b/i },
  HK: { name: "Hong Kong", re: /\bhong kong\b/i },
  TW: { name: "Taiwan", re: /\btaiwan\b/i, cities: /\btaipei\b/i },
  JP: { name: "Japan", re: /\bjapan\b/i, cities: /\b(tokyo|osaka|kyoto|fukuoka)\b/i },
  KR: { name: "South Korea", re: /\b(south )?korea\b/i, cities: /\bseoul\b/i },
  AU: { name: "Australia", re: /\baustralia\b/i, cities: /\b(sydney|melbourne|brisbane|perth|adelaide|canberra)\b/i, states: /\b(new south wales|queensland|victoria, australia)\b/i },
  NZ: { name: "New Zealand", re: /\bnew zealand\b/i, cities: /\b(auckland|wellington|christchurch)\b/i },
  BR: { name: "Brazil", re: /\b(brazil|brasil)\b/i, cities: /\b(s[aã]o paulo|rio de janeiro|belo horizonte|curitiba|florian[oó]polis|porto alegre)\b/i },
  MX: { name: "Mexico", re: /(?<!\bnew )\bmexico\b/i, cities: /\b(mexico city|cdmx|guadalajara|monterrey)\b/i },
  AR: { name: "Argentina", re: /\bargentina\b/i, cities: /\bbuenos aires\b/i },
  CO: { name: "Colombia", re: /\bcolombia\b/i, cities: /\b(bogot[aá]|medell[ií]n)\b/i },
  CL: { name: "Chile", re: /\bchile\b/i, cities: /\bsantiago\b/i },
  PE: { name: "Peru", re: /\bperu\b/i, cities: /\blima\b/i },
  UY: { name: "Uruguay", re: /\buruguay\b/i, cities: /\bmontevideo\b/i },
  PY: { name: "Paraguay", re: /\bparaguay\b/i, cities: /\basunci[oó]n\b/i },
  BO: { name: "Bolivia", re: /\bbolivia\b/i },
  EC: { name: "Ecuador", re: /\becuador\b/i, cities: /\b(quito|guayaquil)\b/i },
  VE: { name: "Venezuela", re: /\bvenezuela\b/i, cities: /\bcaracas\b/i },
  CR: { name: "Costa Rica", re: /\bcosta rica\b/i },
  PA: { name: "Panama", re: /\bpanama\b(?! city beach)/i },
  GT: { name: "Guatemala", re: /\bguatemala\b/i },
  DO: { name: "the Dominican Republic", re: /\bdominican republic\b/i, cities: /\bsanto domingo\b/i },
  NG: { name: "Nigeria", re: /\bnigeria\b/i, cities: /\b(lagos|abuja)\b/i },
  GH: { name: "Ghana", re: /\bghana\b/i, cities: /\baccra\b/i },
  KE: { name: "Kenya", re: /\bkenya\b/i, cities: /\bnairobi\b/i },
  EG: { name: "Egypt", re: /\begypt\b/i, cities: /\bcairo\b/i },
  ZA: { name: "South Africa", re: /\bsouth african?\b/i, cities: /\b(cape town|johannesburg|pretoria|durban)\b/i },
  MA: { name: "Morocco", re: /\bmorocco\b/i, cities: /\b(casablanca|rabat)\b/i },
  TN: { name: "Tunisia", re: /\btunisia\b/i, cities: /\btunis\b/i },
  DZ: { name: "Algeria", re: /\balgeria\b/i, cities: /\balgiers\b/i },
  ET: { name: "Ethiopia", re: /\bethiopia\b/i, cities: /\baddis ababa\b/i },
  UG: { name: "Uganda", re: /\buganda\b/i, cities: /\bkampala\b/i },
  TZ: { name: "Tanzania", re: /\btanzania\b/i, cities: /\bdar es salaam\b/i },
  RW: { name: "Rwanda", re: /\brwanda\b/i, cities: /\bkigali\b/i },
  SN: { name: "Senegal", re: /\bsenegal\b/i, cities: /\bdakar\b/i },
  CI: { name: "Côte d'Ivoire", re: /\b(ivory coast|c[oô]te d['’]ivoire)\b/i, cities: /\babidjan\b/i },
  CM: { name: "Cameroon", re: /\bcameroon\b/i, cities: /\b(douala|yaound[eé])\b/i },
  ZM: { name: "Zambia", re: /\bzambia\b/i, cities: /\blusaka\b/i },
  ZW: { name: "Zimbabwe", re: /\bzimbabwe\b/i, cities: /\bharare\b/i },
};

const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const EUROPE = [...EU, "GB", "CH", "NO", "IS", "UA", "RS", "BA", "MK", "ME", "AL", "MD"];
const NORTH_AFRICA = ["EG", "MA", "TN", "DZ"];
const GULF = ["AE", "SA", "QA", "KW", "BH", "OM"];
const MIDDLE_EAST = [...GULF, "IL", "TR", "JO", "LB", "EG"];
const AFRICA = [...NORTH_AFRICA, "NG", "GH", "KE", "ZA", "ET", "UG", "TZ", "RW", "SN", "CI", "CM", "ZM", "ZW"];
const LATAM = ["BR", "MX", "AR", "CO", "CL", "PE", "UY", "PY", "BO", "EC", "VE", "CR", "PA", "GT", "DO"];
const SOUTHEAST_ASIA = ["SG", "MY", "PH", "ID", "TH", "VN", "KH", "MM"];
const SOUTH_ASIA = ["IN", "PK", "BD", "LK", "NP"];
const OCEANIA = ["AU", "NZ"];
const APAC = [...SOUTH_ASIA, ...SOUTHEAST_ASIA, "CN", "HK", "TW", "JP", "KR", ...OCEANIA];

export const REGIONS: { name: string; re: RegExp; countries: string[] }[] = [
  { name: "the EU", re: /\b(european union|EU|EEA)\b/, countries: EU },
  { name: "Europe", re: /(?<!eastern |western |northern |southern |central )\beurope(an)?\b/i, countries: EUROPE },
  // Where a part of the continent ends is anybody's guess, so all of it counts
  { name: "Europe", re: /\b(eastern|western|northern|southern|central) europe(an)?\b|\bCEE\b/i, countries: EUROPE },
  { name: "Germany, Austria and Switzerland", re: /\bDACH\b/i, countries: ["DE", "AT", "CH"] },
  { name: "the Nordics", re: /\b(nordics?|scandinavian?)\b/i, countries: ["DK", "NO", "SE", "FI", "IS"] },
  { name: "Benelux", re: /\bbenelux\b/i, countries: ["BE", "NL", "LU"] },
  { name: "the Baltics", re: /\bbaltics?\b/i, countries: ["EE", "LV", "LT"] },
  { name: "EMEA", re: /\bemea\b/i, countries: [...EUROPE, ...MIDDLE_EAST, ...AFRICA] },
  { name: "the Middle East", re: /\b(middle east|MENA|western asia)\b/i, countries: [...MIDDLE_EAST, ...NORTH_AFRICA] },
  { name: "the Gulf", re: /\bGCC\b/, countries: GULF },
  { name: "Asia-Pacific", re: /\b(apac|asia[- ]pacific)\b|(?<!south[- ]?east(?:ern)? |south |western )\basian?\b/i, countries: APAC },
  { name: "Southeast Asia", re: /\bsouth[- ]?east(?:ern)? asia\b|\bASEAN\b/i, countries: SOUTHEAST_ASIA },
  { name: "South Asia", re: /\bsouth asia\b/i, countries: SOUTH_ASIA },
  { name: "Australia and New Zealand", re: /\b(oceania|ANZ|australasia)\b/i, countries: OCEANIA },
  { name: "Latin America", re: /\b(latam|(?:latin|south|central) american?)\b/i, countries: LATAM },
  { name: "North America", re: /\b(north americas?|north american|NAMER)\b/i, countries: ["US", "CA", "MX"] },
  { name: "the Americas", re: /(?<!north |latin |south |central )\bamericas\b|\bAMER\b/i, countries: ["US", "CA", ...LATAM] },
  { name: "Africa", re: /(?<!south )\bafrican?\b/i, countries: AFRICA },
];
