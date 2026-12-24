import type { JobForMatching, Preferences, WorkMode } from "./types";

export function detectWorkMode(text: string): WorkMode | null {
  if (/\bhybrid\b/i.test(text)) return "hybrid";
  if (/\b(remote|work from home|wfh|anywhere|distributed)\b/i.test(text)) return "remote";
  if (/\b(on[- ]?site|in[- ]office|in office)\b/i.test(text)) return "onsite";
  return null;
}

/**
 * Country code → how it's written in job posts, plus its main tech cities, its states, and state codes after a
 * comma ("Bellevue, WA"). Codes that also mean a country or an Indian state are left out: "Madurai, TN" isn't Tennessee.
 */
const COUNTRIES: Record<string, { name: string; re: RegExp; cities?: RegExp; states?: RegExp; codes?: RegExp }> = {
  IN: { name: "India", re: /\bindia\b|\bpan[- ]india\b/i, cities: /\b(bangalore|bengaluru|mumbai|delhi|gurgaon|gurugram|noida|hyderabad|pune|chennai|kolkata|ahmedabad|jaipur|kochi|indore|chandigarh|coimbatore|thiruvananthapuram|trivandrum|surat|lucknow|bhubaneswar|nagpur|vadodara)\b/i },
  US: { name: "the US", re: /\b(USA|usa|US|[Uu]nited [Ss]tates|UNITED STATES)\b|\bU\.S\.(A\.)?/, cities: /\b(san francisco|bay area|palo alto|mountain view|menlo park|sunnyvale|seattle|los angeles|san diego|denver|boulder|chicago|austin|dallas|houston|new york|nyc|brooklyn|boston|miami|atlanta|philadelphia|raleigh|portland|phoenix|salt lake city|minneapolis|detroit|nashville|washington,? d\.?c)\b/i,
    states: /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|wisconsin|wyoming)\b/i,
    codes: /,\s*(?:AK|AZ|CA|CO|DC|FL|HI|IA|KS|KY|MA|MD|MI|MO|NC|ND|NH|NJ|NM|NV|NY|OH|OK|PA|RI|TX|VA|VT|WA|WI|WV|WY)\b/ },
  CA: { name: "Canada", re: /\bcanada\b/i, cities: /\b(toronto|vancouver|montreal|montréal|ottawa|calgary|edmonton|waterloo|halifax|ontario|quebec|british columbia|alberta|manitoba|nova scotia)\b/i, codes: /,\s*(?:AB|BC|MB|NB|NS|ON|QC)\b/ },
  GB: { name: "the UK", re: /\b(united kingdom|england|scotland|wales|great britain)\b|\bUK\b/i, cities: /\b(london|manchester|edinburgh|glasgow|bristol|leeds|belfast)\b/i },
  IE: { name: "Ireland", re: /\bireland\b/i, cities: /\bdublin\b/i },
  DE: { name: "Germany", re: /\b(germany|deutschland)\b/i, cities: /\b(berlin|munich|münchen|hamburg|cologne|frankfurt|stuttgart)\b/i },
  FR: { name: "France", re: /\bfrance\b/i, cities: /\b(paris|lyon|toulouse)\b/i },
  NL: { name: "the Netherlands", re: /\b(netherlands|holland)\b/i, cities: /\b(amsterdam|rotterdam|utrecht|eindhoven)\b/i },
  ES: { name: "Spain", re: /\bspain\b/i, cities: /\b(madrid|barcelona|valencia|malaga)\b/i },
  PT: { name: "Portugal", re: /\bportugal\b/i, cities: /\b(lisbon|porto)\b/i },
  IT: { name: "Italy", re: /\bitaly\b/i, cities: /\b(milan|rome|turin)\b/i },
  SE: { name: "Sweden", re: /\bsweden\b/i, cities: /\b(stockholm|gothenburg|malmö|malmo)\b/i },
  NO: { name: "Norway", re: /\bnorway\b/i, cities: /\boslo\b/i },
  DK: { name: "Denmark", re: /\bdenmark\b/i, cities: /\bcopenhagen\b/i },
  FI: { name: "Finland", re: /\bfinland\b/i, cities: /\bhelsinki\b/i },
  CH: { name: "Switzerland", re: /\bswitzerland\b/i, cities: /\b(zurich|zürich|geneva|lausanne)\b/i },
  AT: { name: "Austria", re: /\baustria\b/i, cities: /\bvienna\b/i },
  BE: { name: "Belgium", re: /\bbelgium\b/i, cities: /\bbrussels\b/i },
  PL: { name: "Poland", re: /\bpoland\b/i, cities: /\b(warsaw|krakow|kraków|wroclaw|gdansk)\b/i },
  CZ: { name: "Czechia", re: /\b(czechia|czech republic)\b/i, cities: /\bprague\b/i },
  HU: { name: "Hungary", re: /\bhungary\b/i, cities: /\bbudapest\b/i },
  RO: { name: "Romania", re: /\bromania\b/i, cities: /\bbucharest\b/i },
  GR: { name: "Greece", re: /\bgreece\b/i, cities: /\bathens\b/i },
  EE: { name: "Estonia", re: /\bestonia\b/i, cities: /\btallinn\b/i },
  LV: { name: "Latvia", re: /\blatvia\b/i, cities: /\briga\b/i },
  LT: { name: "Lithuania", re: /\blithuania\b/i, cities: /\bvilnius\b/i },
  BG: { name: "Bulgaria", re: /\bbulgaria\b/i, cities: /\bsofia\b/i },
  HR: { name: "Croatia", re: /\bcroatia\b/i, cities: /\bzagreb\b/i },
  SK: { name: "Slovakia", re: /\bslovakia\b/i },
  SI: { name: "Slovenia", re: /\bslovenia\b/i },
  LU: { name: "Luxembourg", re: /\bluxembourg\b/i },
  UA: { name: "Ukraine", re: /\bukraine\b/i, cities: /\b(kyiv|kiev|lviv)\b/i },
  RS: { name: "Serbia", re: /\bserbia\b/i, cities: /\bbelgrade\b/i },
  TR: { name: "Türkiye", re: /\b(turkey|türkiye)\b/i, cities: /\b(istanbul|ankara)\b/i },
  IL: { name: "Israel", re: /\bisrael\b/i, cities: /\b(tel[- ]aviv|jerusalem|haifa|herzliya)\b/i },
  AE: { name: "the UAE", re: /\b(uae|united arab emirates)\b/i, cities: /\b(dubai|abu dhabi)\b/i },
  SA: { name: "Saudi Arabia", re: /\bsaudi( arabia)?\b/i, cities: /\b(riyadh|jeddah)\b/i },
  QA: { name: "Qatar", re: /\bqatar\b/i, cities: /\bdoha\b/i },
  PK: { name: "Pakistan", re: /\bpakistan\b/i, cities: /\b(karachi|lahore|islamabad)\b/i },
  BD: { name: "Bangladesh", re: /\bbangladesh\b/i, cities: /\bdhaka\b/i },
  LK: { name: "Sri Lanka", re: /\bsri lanka\b/i, cities: /\bcolombo\b/i },
  NP: { name: "Nepal", re: /\bnepal\b/i, cities: /\bkathmandu\b/i },
  SG: { name: "Singapore", re: /\bsingapore\b/i },
  MY: { name: "Malaysia", re: /\bmalaysia\b/i, cities: /\bkuala lumpur\b/i },
  PH: { name: "the Philippines", re: /\bphilippines\b/i, cities: /\b(manila|cebu)\b/i },
  ID: { name: "Indonesia", re: /\bindonesia\b/i, cities: /\bjakarta\b/i },
  TH: { name: "Thailand", re: /\bthailand\b/i, cities: /\bbangkok\b/i },
  VN: { name: "Vietnam", re: /\bvietnam\b/i, cities: /\b(ho chi minh|hanoi)\b/i },
  CN: { name: "China", re: /\bchina\b/i, cities: /\b(shanghai|beijing|shenzhen|hangzhou)\b/i },
  HK: { name: "Hong Kong", re: /\bhong kong\b/i },
  TW: { name: "Taiwan", re: /\btaiwan\b/i, cities: /\btaipei\b/i },
  JP: { name: "Japan", re: /\bjapan\b/i, cities: /\b(tokyo|osaka)\b/i },
  KR: { name: "South Korea", re: /\b(south )?korea\b/i, cities: /\bseoul\b/i },
  AU: { name: "Australia", re: /\baustralia\b/i, cities: /\b(sydney|melbourne|brisbane|perth|adelaide|canberra)\b/i },
  NZ: { name: "New Zealand", re: /\bnew zealand\b/i, cities: /\b(auckland|wellington)\b/i },
  BR: { name: "Brazil", re: /\b(brazil|brasil)\b/i, cities: /\b(s[aã]o paulo|rio de janeiro)\b/i },
  MX: { name: "Mexico", re: /(?<!\bnew )\bmexico\b/i, cities: /\b(mexico city|guadalajara|monterrey)\b/i },
  AR: { name: "Argentina", re: /\bargentina\b/i, cities: /\bbuenos aires\b/i },
  CO: { name: "Colombia", re: /\bcolombia\b/i, cities: /\b(bogot[aá]|medell[ií]n)\b/i },
  CL: { name: "Chile", re: /\bchile\b/i },
  PE: { name: "Peru", re: /\bperu\b/i, cities: /\blima\b/i },
  NG: { name: "Nigeria", re: /\bnigeria\b/i, cities: /\b(lagos|abuja)\b/i },
  GH: { name: "Ghana", re: /\bghana\b/i, cities: /\baccra\b/i },
  KE: { name: "Kenya", re: /\bkenya\b/i, cities: /\bnairobi\b/i },
  EG: { name: "Egypt", re: /\begypt\b/i, cities: /\bcairo\b/i },
  ZA: { name: "South Africa", re: /\bsouth africa\b/i, cities: /\b(cape town|johannesburg)\b/i },
};

export type CountryCode = string;
export const COUNTRY_LIST = Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name.replace(/^the /, "") })).sort((a, b) => a.name.localeCompare(b.name));
export const countryName = (code: string) => COUNTRIES[code]?.name ?? code;

const EU = ["AT", "BE", "BG", "HR", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const EUROPE = [...EU, "GB", "CH", "NO", "UA", "RS"];
const MIDDLE_EAST = ["AE", "SA", "QA", "IL", "TR", "EG"];
const AFRICA = ["NG", "GH", "KE", "EG", "ZA"];
const LATAM = ["BR", "MX", "AR", "CO", "CL", "PE"];
const APAC = ["IN", "PK", "BD", "LK", "NP", "SG", "MY", "PH", "ID", "TH", "VN", "CN", "HK", "TW", "JP", "KR", "AU", "NZ"];

const REGIONS: { name: string; re: RegExp; countries: string[] }[] = [
  { name: "the EU", re: /\b(european union|EU|EEA)\b/, countries: EU },
  { name: "Europe", re: /\beurope(an)?\b/i, countries: EUROPE },
  { name: "EMEA", re: /\bemea\b/i, countries: [...EUROPE, ...MIDDLE_EAST, ...AFRICA] },
  { name: "Asia-Pacific", re: /\b(apac|asia[- ]pacific|asia)\b/i, countries: APAC },
  { name: "Latin America", re: /\b(latam|latin america|south america)\b/i, countries: LATAM },
  { name: "North America", re: /\bnorth america\b/i, countries: ["US", "CA", "MX"] },
  { name: "the Americas", re: /(?<!north |latin |south )\bamericas\b/i, countries: ["US", "CA", ...LATAM] },
  { name: "Africa", re: /(?<!south )\bafrica\b/i, countries: AFRICA },
];

export interface Places {
  codes: Set<string>;
  names: string[];
}

/** Countries (and regions) named in a text. `cities: true` also counts "Berlin" as Germany and "Ohio" as the US. */
export function placesIn(text: string | null | undefined, opts: { cities?: boolean } = {}): Places {
  const codes = new Set<string>();
  const names: string[] = [];
  if (!text) return { codes, names };
  for (const [code, c] of Object.entries(COUNTRIES)) {
    if (c.re.test(text) || (opts.cities && [c.cities, c.states, c.codes].some((re) => re?.test(text)))) {
      codes.add(code);
      names.push(c.name);
    }
  }
  for (const r of REGIONS) {
    if (r.re.test(text)) {
      for (const c of r.countries) codes.add(c);
      names.push(r.name);
    }
  }
  return { codes, names };
}

const WORLDWIDE = /\b(worldwide|anywhere|global(ly)?|any (country|location|time ?zone)|fully distributed)\b/i;

const COUNTRY_WORD = "(?:US|U\\.S\\.|USA|UK|EU|Canada|India|Europe|United States|United Kingdom)";

/** Phrases in a job description that limit who can apply, with the place they name. */
const RESTRICTIONS: RegExp[] = [
  /\b(?:must|need to|have to|required to)\s+(?:currently\s+)?(?:be\s+)?(?:based|located|reside|live|living|residing)\s+(?:\w+\s+){0,2}?in\s+([^.;\n]{2,70})/gi,
  /\b(?:only|exclusively)\s+(?:open|available|hiring|considering)?\s*(?:to|for|from)?\s*(?:candidates|applicants|residents|people|employees)?\s*(?:who are\s+)?(?:based|located|residing|living)?\s*(?:in|from|within)\s+([^.;\n]{2,70})/gi,
  /\b(?:candidates|applicants)\s+(?:must\s+)?(?:be\s+)?(?:based|located)\s+(?:only\s+)?in\s+([^.;\n]{2,70})/gi,
  /\b(?:remote(?:ly)?|anywhere)\s+(?:from\s+)?(?:anywhere\s+)?(?:with)?in\s+([^.;\n]{2,50})/gi,
  /\b(?:legally\s+)?(?:authori[sz]ed|eligible|legal right|right)\s+to\s+work\s+in\s+([^.;\n]{2,60})/gi,
  new RegExp(`\\b(${COUNTRY_WORD}(?:\\s*(?:/|or|and|,)\\s*${COUNTRY_WORD})*)[- ](?:only|based only|residents? only|citizens? only)\\b`, "g"),
  new RegExp(`\\b(${COUNTRY_WORD})[- ]based\\s+(?:candidates|applicants|residents|people|employees)\\b`, "g"),
  /\b((?:US|U\.S\.)\s+citizens?(?:hip)?)\b[^.\n]{0,40}\b(?:required|only|must)\b/g,
  /\b(?:must|required)\b[^.\n]{0,40}\b((?:US|U\.S\.)\s+citizens?(?:hip)?)\b/g,
];
/** "You don't need to be based in the US" is the opposite of a limit. */
const LIFTED = /\b(don['’]?t|do not|not|no|never|needn['’]?t)\s+(?:\w+\s+)?$/i;

const NO_SPONSOR = /\b(no|not|unable to|cannot|can['’]t|don['’]t|do not|won['’]t|will not|without)\b[^.\n]{0,50}\bsponsor(s|ship|ing)?\b/i;
const SPONSORS = /\b(visa sponsorship (is )?(available|offered|provided)|we (can |do |will |are able to )?sponsor|(offer|provide)s? (visa )?sponsorship|sponsors? (work )?visas?)\b/i;

const CITY_ALIASES: string[][] = [["bangalore", "bengaluru"], ["gurgaon", "gurugram"], ["mumbai", "bombay"], ["delhi", "new delhi", "ncr"], ["chennai", "madras"], ["kolkata", "calcutta"], ["trivandrum", "thiruvananthapuram"], ["new york", "nyc", "brooklyn", "manhattan"], ["san francisco", "sf", "bay area"], ["munich", "münchen"], ["cologne", "köln"]];

/** "Bengaluru, India" is in Bangalore too. */
export function cityMatches(city: string, location: string): boolean {
  const c = city.trim().toLowerCase();
  if (!c) return false;
  const names = CITY_ALIASES.find((g) => g.includes(c)) ?? [c];
  return names.some((n) => new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "iu").test(location));
}

export interface JobAccess {
  /** Countries that can apply; null = no limit found. */
  countries: Set<string> | null;
  label: string | null;
  sponsors: boolean | null; // null = not mentioned
}

const isRemote = (job: Pick<JobForMatching, "title" | "location" | "remote" | "workMode">) =>
  job.workMode ? job.workMode === "remote" : Boolean(job.remote) || detectWorkMode(`${job.location ?? ""} ${job.title}`) === "remote";

/** Who a job is open to, from its location line and the rules in its description. */
export function jobAccess(job: Pick<JobForMatching, "title" | "description" | "location" | "remote" | "workMode">): JobAccess {
  const desc = (job.description ?? "").replace(/\bU\.\s?S\.(?:A\.)?/g, "US").replace(/\bU\.\s?K\./g, "UK");
  const loc = job.location ?? "";
  const refuses = NO_SPONSOR.test(desc);
  const sponsors = refuses ? false : SPONSORS.test(desc) ? true : null;
  const remote = isRemote(job);

  // Rules spelled out in the text win over the location line
  const named: Places = { codes: new Set(), names: [] };
  for (const re of RESTRICTIONS) {
    for (const m of desc.matchAll(re)) {
      if (LIFTED.test(desc.slice(Math.max(0, m.index - 24), m.index))) continue;
      const p = placesIn(m[1], { cities: true });
      for (const c of p.codes) named.codes.add(c);
      named.names.push(...p.names);
    }
  }
  if (named.codes.size) return { countries: named.codes, label: [...new Set(named.names)].slice(0, 3).join(", "), sponsors };

  if (remote) {
    if (WORLDWIDE.test(loc)) return { countries: null, label: null, sponsors };
    // "Remote (USA)" is a limit; "San Francisco or Remote" only says where the office is
    const p = placesIn(loc);
    return p.codes.size ? { countries: p.codes, label: p.names.slice(0, 3).join(", "), sponsors } : { countries: null, label: null, sponsors };
  }
  const p = placesIn(loc, { cities: true });
  return p.codes.size ? { countries: p.codes, label: p.names.slice(0, 3).join(", "), sponsors } : { countries: null, label: null, sponsors };
}

/** Countries the user can work in: what they told us, otherwise the countries of their preferred cities. */
export function workCountriesOf(prefs: Pick<Preferences, "cities" | "workCountries">): string[] {
  if (prefs.workCountries?.length) return prefs.workCountries;
  return [...placesIn(prefs.cities.join(", "), { cities: true }).codes];
}

/** Can this person take this job at all? Unknown counts as yes, so nothing is hidden on a guess. */
export function checkEligibility(prefs: Preferences, job: JobForMatching): { ok: boolean; reason?: string } {
  const mine = workCountriesOf(prefs);
  if (!mine.length) return { ok: true };
  const access = jobAccess(job);
  if (!access.countries || mine.some((c) => access.countries!.has(c))) return { ok: true };
  const remote = isRemote(job);
  if (prefs.relocate && !remote && access.sponsors !== false) return { ok: true };
  const where = access.label ?? "another country";
  const visa = access.sponsors === false ? ", and they don't sponsor visas" : "";
  return { ok: false, reason: remote ? `Only open to people in ${where}${visa}` : `Based in ${where}, outside the places you can work (${mine.slice(0, 3).map(countryName).join(", ")})${visa}` };
}
