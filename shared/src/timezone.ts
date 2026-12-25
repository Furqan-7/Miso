import { detectWorkMode, placesIn } from "./location";

/**
 * Location text → IANA time zone, for scheduling sends in the recipient's local time.
 * Order matters: names shared by several places come first ("Portland, Maine"), then cities,
 * then provinces/states, then countries, then broad regions.
 */
/** Two-letter codes are matched in capitals only and only as a separate part ("Raleigh, NC"). */
const code = (codes: string) => new RegExp(`(?:^|[,\\s(/|-])(?:${codes})(?=$|[,\\s)/|;.-])`);

/** Names shared by several places: the city, the words that say which one is meant, its zone. */
const AMBIGUOUS_TZ: { city: RegExp; where: RegExp[]; tz: string }[] = [
  { city: /\bportland\b/i, where: [/\bmaine\b/i, code("ME")], tz: "America/New_York" },
  { city: /\blondon\b/i, where: [/\b(ontario|canada)\b/i, code("ON")], tz: "America/Toronto" },
  { city: /\bparis\b/i, where: [/\btexas\b/i, code("TX")], tz: "America/Chicago" },
  { city: /\bdublin\b/i, where: [/\bcalifornia\b/i, code("CA")], tz: "America/Los_Angeles" },
  { city: /\bdublin\b/i, where: [/\bohio\b/i, code("OH")], tz: "America/New_York" },
  { city: /\bmanchester\b/i, where: [/\bnew hampshire\b/i, code("NH")], tz: "America/New_York" },
  { city: /\bbirmingham\b/i, where: [/\balabama\b/i, code("AL")], tz: "America/Chicago" },
  { city: /\bcambridge\b/i, where: [/\bmassachusetts\b/i, code("MA")], tz: "America/New_York" },
  { city: /\bathens\b/i, where: [/\bgeorgia\b/i, code("GA")], tz: "America/New_York" },
  { city: /\bmelbourne\b/i, where: [/\bflorida\b/i, code("FL")], tz: "America/New_York" },
  { city: /\bvancouver\b/i, where: [/\bwashington\b/i, code("WA")], tz: "America/Los_Angeles" },
  { city: /\brichmond\b/i, where: [/\b(british columbia)\b/i, code("BC")], tz: "America/Vancouver" },
  { city: /\brichmond\b/i, where: [/\bcalifornia\b/i, code("CA")], tz: "America/Los_Angeles" },
  { city: /\bsan jose\b/i, where: [/\bcosta rica\b/i], tz: "America/Costa_Rica" },
  { city: /\bhyderabad\b/i, where: [/\b(pakistan|sindh)\b/i], tz: "Asia/Karachi" },
  { city: /\bvalencia\b/i, where: [/\bcalifornia\b/i, code("CA")], tz: "America/Los_Angeles" },
  { city: /\bcolumbus\b/i, where: [/\bgeorgia\b/i, code("GA")], tz: "America/New_York" },
  // "LA" on its own is the city; "Baton Rouge, LA" is Louisiana (see REGION_TZ)
  { city: /^\s*LA\b/, where: [/.*/], tz: "America/Los_Angeles" },
];

const CITY_TZ: [RegExp, string][] = [
  [/\b(san francisco|sf|bay area|palo alto|mountain view|menlo park|san jose|sunnyvale|cupertino|oakland|berkeley|seattle|bellevue|redmond|los angeles|santa monica|irvine|portland|san diego|sacramento|vancouver|victoria,? bc|las vegas)\b/i, "America/Los_Angeles"],
  [/\b(phoenix|scottsdale|tempe|tucson)\b/i, "America/Phoenix"],
  [/\b(denver|boulder|salt lake|boise|albuquerque)\b/i, "America/Denver"],
  [/\b(calgary|edmonton)\b/i, "America/Edmonton"],
  [/\b(chicago|austin|dallas|houston|san antonio|minneapolis|st\.? louis|kansas city|nashville|new orleans|milwaukee|winnipeg)\b/i, "America/Chicago"],
  [/\b(toronto|ottawa|montreal|montréal|waterloo|mississauga|quebec city)\b/i, "America/Toronto"],
  [/\b(new york|nyc|brooklyn|manhattan|boston|miami|orlando|tampa|atlanta|washington,? d\.?c\.?|philadelphia|pittsburgh|raleigh|durham|charlotte|detroit|ann arbor|cleveland|columbus|cincinnati|indianapolis|baltimore|richmond)\b/i, "America/New_York"],
  [/\b(s[aã]o paulo|rio de janeiro|belo horizonte|curitiba)\b/i, "America/Sao_Paulo"],
  [/\b(mexico city|guadalajara|monterrey)\b/i, "America/Mexico_City"],
  [/\b(buenos aires)\b/i, "America/Argentina/Buenos_Aires"],
  [/\b(bogot[aá]|medell[ií]n)\b/i, "America/Bogota"],
  [/\b(santiago)\b/i, "America/Santiago"],
  [/\b(dublin)\b/i, "Europe/Dublin"],
  [/\b(london|manchester|edinburgh|glasgow|birmingham|bristol|leeds|cambridge|oxford|belfast)\b/i, "Europe/London"],
  [/\b(lisbon|porto)\b/i, "Europe/Lisbon"],
  [/\b(berlin|munich|hamburg|cologne|frankfurt|paris|lyon|amsterdam|rotterdam|madrid|barcelona|valencia|stockholm|gothenburg|zurich|zürich|geneva|vienna|copenhagen|oslo|warsaw|krakow|kraków|wroclaw|milan|rome|brussels|prague|budapest|belgrade|zagreb|ljubljana)\b/i, "Europe/Berlin"],
  [/\b(helsinki|tallinn|riga|vilnius|athens|kyiv|kiev|bucharest|sofia)\b/i, "Europe/Helsinki"],
  [/\b(istanbul|ankara)\b/i, "Europe/Istanbul"],
  [/\b(moscow|saint petersburg)\b/i, "Europe/Moscow"],
  [/\b(tel[- ]aviv|jerusalem|haifa|herzliya|ramat gan)\b/i, "Asia/Jerusalem"],
  [/\b(dubai|abu dhabi|sharjah)\b/i, "Asia/Dubai"],
  [/\b(riyadh|jeddah|doha|kuwait city)\b/i, "Asia/Riyadh"],
  [/\b(karachi|lahore|islamabad|rawalpindi|faisalabad)\b/i, "Asia/Karachi"],
  [/\b(bangalore|bengaluru|mumbai|delhi|gurgaon|gurugram|noida|hyderabad|pune|chennai|kolkata|ahmedabad|jaipur|kochi|indore|chandigarh|coimbatore|trivandrum|thiruvananthapuram|surat|lucknow|bhubaneswar|nagpur|vadodara)\b/i, "Asia/Kolkata"],
  [/\b(colombo)\b/i, "Asia/Colombo"],
  [/\b(kathmandu)\b/i, "Asia/Kathmandu"],
  [/\b(dhaka|chittagong|chattogram)\b/i, "Asia/Dhaka"],
  [/\b(singapore)\b/i, "Asia/Singapore"],
  [/\b(kuala lumpur)\b/i, "Asia/Kuala_Lumpur"],
  [/\b(manila|cebu)\b/i, "Asia/Manila"],
  [/\b(jakarta|bandung)\b/i, "Asia/Jakarta"],
  [/\b(bangkok)\b/i, "Asia/Bangkok"],
  [/\b(ho chi minh|hanoi)\b/i, "Asia/Ho_Chi_Minh"],
  [/\b(hong kong)\b/i, "Asia/Hong_Kong"],
  [/\b(shanghai|beijing|shenzhen|hangzhou|guangzhou)\b/i, "Asia/Shanghai"],
  [/\b(taipei)\b/i, "Asia/Taipei"],
  [/\b(tokyo|osaka)\b/i, "Asia/Tokyo"],
  [/\b(seoul)\b/i, "Asia/Seoul"],
  [/\b(perth)\b/i, "Australia/Perth"],
  [/\b(brisbane|gold coast)\b/i, "Australia/Brisbane"],
  [/\b(adelaide)\b/i, "Australia/Adelaide"],
  [/\b(sydney|melbourne|canberra)\b/i, "Australia/Sydney"],
  [/\b(auckland|wellington|christchurch)\b/i, "Pacific/Auckland"],
  [/\b(lagos|abuja)\b/i, "Africa/Lagos"],
  [/\b(accra)\b/i, "Africa/Accra"],
  [/\b(nairobi)\b/i, "Africa/Nairobi"],
  [/\b(cairo)\b/i, "Africa/Cairo"],
  [/\b(cape town|johannesburg|pretoria|durban)\b/i, "Africa/Johannesburg"],
];

const REGION_TZ: [RegExp, string][] = [
  // Canadian provinces first, so "Toronto, ON, CA" and "Halifax, NS, CA" never read CA as California
  [/\b(ontario|quebec|québec)\b/i, "America/Toronto"],
  [code("ON|QC"), "America/Toronto"],
  [/\b(british columbia)\b/i, "America/Vancouver"],
  [code("BC"), "America/Vancouver"],
  [/\b(alberta)\b/i, "America/Edmonton"],
  [code("AB"), "America/Edmonton"],
  [/\b(nova scotia|new brunswick)\b/i, "America/Halifax"],
  [code("NS|NB"), "America/Halifax"],
  [/\b(manitoba|saskatchewan)\b/i, "America/Winnipeg"],
  // US states
  [/\b(california|washington state|oregon|nevada)\b/i, "America/Los_Angeles"],
  [code("CA|WA|NV"), "America/Los_Angeles"],
  [/(?:^|[,/(|-])\s*OR(?=$|[,\s)/|;.-])|\sOR$/, "America/Los_Angeles"], // "Bend, OR", never the word in "US OR Canada"
  [/\b(arizona)\b/i, "America/Phoenix"],
  [code("AZ"), "America/Phoenix"],
  [/\b(colorado|utah|new mexico|montana|wyoming|idaho)\b/i, "America/Denver"],
  [code("CO|UT|NM|MT|WY"), "America/Denver"],
  [/\b(texas|illinois|minnesota|wisconsin|missouri|tennessee|louisiana|alabama|iowa|kansas|nebraska|oklahoma|arkansas|mississippi)\b/i, "America/Chicago"],
  [code("TX|IL|MN|WI|MO|TN|LA|AL|IA|KS|NE|OK|AR|MS"), "America/Chicago"],
  [/\b(new jersey|massachusetts|florida|pennsylvania|virginia|north carolina|south carolina|maryland|connecticut|ohio|michigan|maine|vermont|new hampshire|rhode island|delaware|kentucky)\b/i, "America/New_York"],
  [code("NY|NJ|MA|FL|GA|PA|VA|NC|SC|MD|CT|OH|MI|ME|VT|NH|RI|KY|DC"), "America/New_York"],
  [/\b(hawaii|honolulu)\b/i, "Pacific/Honolulu"],
  [/\b(west coast)\b/i, "America/Los_Angeles"],
  [/\b(east coast)\b/i, "America/New_York"],
  // Countries
  [/\b(brazil|brasil)\b/i, "America/Sao_Paulo"],
  [/\b(mexico)\b/i, "America/Mexico_City"],
  [/\b(argentina)\b/i, "America/Argentina/Buenos_Aires"],
  [/\b(colombia)\b/i, "America/Bogota"],
  [/\b(chile)\b/i, "America/Santiago"],
  [/\b(peru)\b/i, "America/Lima"],
  [/\b(ireland)\b/i, "Europe/Dublin"],
  [/\b(united kingdom|england|scotland|wales|great britain)\b/i, "Europe/London"],
  [code("UK|GB"), "Europe/London"],
  [/\buk\b/i, "Europe/London"],
  [/\b(portugal)\b/i, "Europe/Lisbon"],
  [/\b(germany|france|netherlands|spain|sweden|switzerland|austria|denmark|norway|poland|italy|belgium|czech|czechia|hungary|serbia|croatia|slovenia|slovakia|luxembourg)\b/i, "Europe/Berlin"],
  [/\b(finland|estonia|latvia|lithuania|greece|ukraine|romania|bulgaria)\b/i, "Europe/Helsinki"],
  [/\b(turkey|türkiye)\b/i, "Europe/Istanbul"],
  [/\b(israel)\b/i, "Asia/Jerusalem"],
  [/\b(uae|united arab emirates)\b/i, "Asia/Dubai"],
  [/\b(saudi arabia|ksa|qatar|kuwait|bahrain)\b/i, "Asia/Riyadh"],
  [/\b(pakistan)\b/i, "Asia/Karachi"],
  [/\b(india)\b/i, "Asia/Kolkata"],
  [/\b(sri lanka)\b/i, "Asia/Colombo"],
  [/\b(nepal)\b/i, "Asia/Kathmandu"],
  [/\b(bangladesh)\b/i, "Asia/Dhaka"],
  [/\b(malaysia)\b/i, "Asia/Kuala_Lumpur"],
  [/\b(philippines)\b/i, "Asia/Manila"],
  [/\b(indonesia)\b/i, "Asia/Jakarta"],
  [/\b(thailand)\b/i, "Asia/Bangkok"],
  [/\b(vietnam)\b/i, "Asia/Ho_Chi_Minh"],
  [/\b(china)\b/i, "Asia/Shanghai"],
  [/\b(taiwan)\b/i, "Asia/Taipei"],
  [/\b(japan)\b/i, "Asia/Tokyo"],
  [/\b(korea)\b/i, "Asia/Seoul"],
  [/\b(australia)\b/i, "Australia/Sydney"],
  [/\b(new zealand)\b/i, "Pacific/Auckland"],
  [/\b(nigeria)\b/i, "Africa/Lagos"],
  [/\b(ghana)\b/i, "Africa/Accra"],
  [/\b(kenya)\b/i, "Africa/Nairobi"],
  [/\b(egypt)\b/i, "Africa/Cairo"],
  [/\b(south africa)\b/i, "Africa/Johannesburg"],
  // Countries several zones wide: Central time keeps a 10 AM send inside working hours on both coasts
  [/\bcanada\b/i, "America/Winnipeg"],
  [/\b(usa|united states)\b|\bu\.s\.(a\.)?/i, "America/Chicago"],
  [code("US"), "America/Chicago"],
  [/\b(europe|emea|european union)\b/i, "Europe/Berlin"],
  [code("EU"), "Europe/Berlin"],
  [/\b(latam|(?:latin|south) america)\b/i, "America/Bogota"],
  [/\b(north america|americas|amer)\b/i, "America/Chicago"],
  [/\b(apac|asia)\b/i, "Asia/Singapore"],
  [/\b(oceania|anz)\b/i, "Australia/Sydney"],
];

function zoneOf(place: string): string | null {
  for (const a of AMBIGUOUS_TZ) if (a.city.test(place) && a.where.some((re) => re.test(place))) return a.tz;
  for (const [re, tz] of [...CITY_TZ, ...REGION_TZ]) if (re.test(place)) return tz;
  return null;
}

/** The zone for a place we recognise, or null: of several places ("London; New York") the first one. Never a guess for "Remote" or unknown towns. */
export function knownTimezone(location?: string | null): string | null {
  for (const place of (location ?? "").split(";")) {
    const zone = zoneOf(place);
    if (zone) return zone;
  }
  return null;
}

export function guessTimezone(location?: string | null, fallback = "UTC"): string {
  return knownTimezone(location) ?? fallback;
}

/**
 * First zone we actually know. "UTC" is what older records stored for "no idea", so it counts as
 * unknown; an invalid name is skipped too, because Intl throws on it.
 */
export function pickTimezone(...zones: (string | null | undefined)[]): string | null {
  for (const z of zones) {
    if (!z || z === "UTC") continue;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: z });
      return z;
    } catch {
      /* not a real zone */
    }
  }
  return null;
}

/**
 * Where a company is, going by the places of its jobs: the side of the world with the most of them, and there the
 * place named most often. The first job on a list says little: it may be in their smallest office. The zone we
 * already have stays, unless its jobs clearly say that the company is on another side of the world.
 */
export function homeOf(locations: (string | null | undefined)[], known?: string | null, now = new Date()): { location: string | null; timezone: string | null } {
  const spots = locations.flatMap((line) => {
    // "Remote (US, Canada, South Africa)" is three places as well
    const places = (line ?? "").split(/[;|•]|\s(?:or|and)\s/i).flatMap((p) => p.match(/^\s*remote\s*\(([^)]*,[^)]*)\)\s*$/i)?.[1].split(",").map((c) => `Remote, ${c.trim()}`) ?? [p]);
    const placed = places.flatMap((place) => {
      const zone = knownTimezone(place);
      return zone ? [{ place, zone }] : [];
    });
    // The one they name first is mostly where they are
    return placed.map((s, i) => ({ ...s, weight: (i ? 1 : 2) / (placed.length + 1) }));
  });
  type Spot = (typeof spots)[number];
  const sums = (list: Spot[], by: (s: Spot) => string) => {
    const sum = new Map<string, number>();
    for (const s of list) sum.set(by(s), (sum.get(by(s)) ?? 0) + s.weight);
    return sum;
  };
  const most = (list: Spot[], by: (s: Spot) => string) => [...sums(list, by)].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const sides = new Map<string, string>();
  const sideOf = (zone: string) => {
    if (!sides.has(zone)) {
      const hours = tzOffsetMinutes(zone, now) / 60;
      sides.set(zone, hours < -2 ? "Americas" : hours < 4.5 ? "Europe and Africa" : "Asia and Pacific");
    }
    return sides.get(zone)!;
  };
  const side = (s: Spot) => sideOf(s.zone);
  const jobs = sums(spots, side);
  const top = most(spots, side);
  const had = pickTimezone(known);
  const total = [...jobs.values()].reduce((a, b) => a + b, 0);
  const wrong = had !== null && top !== null && total >= 5 && jobs.get(top)! >= 2 * (jobs.get(sideOf(had)) ?? 0);
  const there = spots.filter((s) => side(s) === (had && !wrong ? sideOf(had) : top));
  // "Remote (Europe)" or "US Only" says who can work there, not where the company is
  const isTown = (place: string) => detectWorkMode(place) !== "remote" && !/\bonly\b/i.test(place) && (CITY_TZ.some(([re]) => re.test(place)) || !placesIn(place.split(",")[0]).codes.size);
  const towns = there.filter((s) => isTown(s.place));
  const timezone = had && !wrong ? had : most(towns.length ? towns : there, (s) => s.zone);
  // "Hybrid - San Francisco HQ (3 days)" is San Francisco
  const bare = (place: string) => place.replace(/\([^)]*\)/g, " ").replace(/^\s*(?:hybrid|on-?site)\b(?:\s+in\b)?[\s:,–-]*/i, "").replace(/[\s,–-]*\b(?:hq|headquarters|office|hybrid|on-?site)\s*$/i, "").replace(/\s+(,)?/g, (_, comma) => comma ?? " ").trim();
  return { timezone, location: most(towns.filter((s) => s.zone === timezone), (s) => bare(s.place)) || null };
}

/** Offset (minutes) of `tz` relative to UTC at instant `date`. */
export function tzOffsetMinutes(tz: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** Local wall-clock parts for an instant in a zone. */
export function localParts(tz: string, date: Date) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const p = Object.fromEntries(dtf.formatToParts(date).map((x) => [x.type, x.value]));
  const weekdayIdx = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, weekday: weekdayIdx };
}

/** Convert a wall-clock time in `tz` to a UTC Date (handles DST by re-checking the offset). */
export function zonedTimeToUtc(tz: string, y: number, m: number, d: number, h: number, min = 0): Date {
  const guess = new Date(Date.UTC(y, m - 1, d, h, min));
  const off1 = tzOffsetMinutes(tz, guess);
  const first = new Date(guess.getTime() - off1 * 60000);
  const off2 = tzOffsetMinutes(tz, first);
  return off1 === off2 ? first : new Date(guess.getTime() - off2 * 60000);
}

export interface SendWindow {
  startHour: number; // local, inclusive
  endHour: number; // local, exclusive
  weekdaysOnly: boolean;
  preferredHour?: number; // e.g. 10 for "10 AM their time"
}

export const DEFAULT_SEND_WINDOW: SendWindow = { startHour: 9, endHour: 17, weekdaysOnly: true, preferredHour: 10 };

/**
 * Next good moment to send in the recipient's zone, on or after `notBefore`.
 * Uses the preferred hour when possible, otherwise anything inside the window.
 * `jitterMinutes` adds a random offset (0..jitter) so sends don't look robotic.
 */
export function nextSendTime(
  tz: string,
  notBefore: Date,
  window: SendWindow = DEFAULT_SEND_WINDOW,
  jitterMinutes = 0,
  rand: () => number = Math.random,
): Date {
  const target = window.preferredHour ?? window.startHour;
  for (let i = 0; i < 14; i++) {
    const probe = new Date(notBefore.getTime() + i * 86400000);
    const lp = localParts(tz, probe);
    const isWeekend = lp.weekday === 0 || lp.weekday === 6;
    if (window.weekdaysOnly && isWeekend) continue;
    const jitter = Math.floor(rand() * (jitterMinutes + 1));
    const candidate = new Date(zonedTimeToUtc(tz, lp.year, lp.month, lp.day, target, 0).getTime() + jitter * 60000);
    if (candidate >= notBefore) return candidate;
    // preferred slot already passed today: if still inside window, send soon-ish
    if (i === 0) {
      const nowLocal = localParts(tz, notBefore);
      if (nowLocal.hour >= window.startHour && nowLocal.hour < window.endHour - 1) {
        return new Date(notBefore.getTime() + (5 + jitter) * 60000);
      }
    }
  }
  return new Date(notBefore.getTime() + 86400000);
}

/** Is this instant inside the send window on the recipient's clock? */
export function isInSendWindow(tz: string, at: Date, window: SendWindow = DEFAULT_SEND_WINDOW): boolean {
  const lp = localParts(tz, at);
  if (window.weekdaysOnly && (lp.weekday === 0 || lp.weekday === 6)) return false;
  return lp.hour >= window.startHour && lp.hour < window.endHour;
}
