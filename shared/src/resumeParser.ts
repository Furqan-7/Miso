import { onlyPlaces, placesIn } from "./location";
import { asSentences, calm, datesIn, type Dates, isSentence, leveled, type Line, linesOf, monthOf, saysDid, type Section, sectionOf } from "./resumeLines";
import { knownSkill, skillNames, skillsNamed } from "./skills";
import type { EducationItem, ExperienceItem, ParsedResume, Project } from "./types";

// ---- Jobs

const TITLE = /\b(?:engineer|developer|programmer|intern(?:ship)?|analyst|scientist|designer|manager|architect|consultant|associate|(?:co-?)?founder|trainee|assistant|specialist|administrator|officer|executive|researcher|tester|sdet?|sde|swe|fellow|tutor|instructor|teacher|lecturer|professor|coordinator|director|head|lead|freelancer|apprentice|writer|editor|recruiter|accountant|advis[eo]r|technician|representative|strategist|marketer|owner|c[etopf]o|vp|president|mentor|ambassador|volunteer|contractor|member of|qa|devops|operator|supervisor|agent|planner|producer|artist|animator)s?\b/i;
/** What stands on such a line without being the name of a job or an employer. */
const NOT_A_NAME = /^(?:remote|virtual|online|hybrid|on-?site|in[- ]office|work from home|wfh|full[- ]?time|part[- ]?time|contract(?:ual)?|permanent|temporary|seasonal|freelance|self[- ]employed|independent|paid|unpaid|inc|ltd|limited|pvt(?:\.? ltd)?|private limited|llc|corp|gmbh|links?|website|certificate|(?:offer )?letter|view|live|\d[\d\s/.,%-]*|\d+ ?(?:years?|yrs?|months?|mos?)\b.*)\.?$|^https?:|^\S+\.(?:com|in|io|ai|dev|org|co)(?:\/\S*)?$/i;
/** The part of the work after a title: "Software Engineer, Backend". */
const PART_OF_TITLE = /^(?:back[- ]?end|front[- ]?end|full[- ]?stack|platform|payments|growth|mobile|ios|android|infrastructure|devops|data|ml|ai|machine learning|web|cloud|security|qa|r&d|product|design|engineering|analytics|operations|ui\/ux|[iv]{1,3}|\d)$/i;
const SCHOOL = /\b(?:universit(?:y|é|ät)|college|institut(?:e|o|ion)|school|academy|polytechnic|vidyalayam?|vidya ?(?:mandir|peeth)|gurukul|faculty)\b|\b(?:IIT|NIT|IIIT|IIM|IISc|BITS|VIT|SRM|NID|MIT)\b/;
const isSchool = (s: string) => SCHOOL.test(s) || SCHOOL.test(s.toLowerCase());

/** "Meesho Bengaluru" is Meesho on a line that lost its gap. "Bank of Baroda" and "IIT Bombay" are names. */
function withoutCity(name: string): string {
  const w = name.split(" ");
  for (const n of [2, 1]) {
    const [rest, end] = [w.slice(0, -n), w.slice(-n).join(" ")];
    if (rest.length && onlyPlaces(end) && !placesIn(end).codes.size && !/^(?:of|in|at|the|and|&)$/i.test(rest[rest.length - 1]) && !isSchool(name)) return rest.join(" ");
  }
  return name;
}

interface Head {
  title: string;
  company: string;
}
/** Reads who and what from a line like "Software Engineer Intern | Razorpay, Bengaluru" into `head`. */
function readHead(line: string, head: Head): void {
  const bits = line.split(/(\t|\s*[|·•]\s*|\s*[–—]\s*|\s+-\s+|\s+(?:at|@)\s+|,\s+|\s*[()]\s*)/);
  const unknown: string[] = [];
  let last = "";
  for (let i = 0; i < bits.length; i += 2) {
    const bit = bits[i].replace(/^[\s:.,–—-]+|[\s:,–—-]+$/g, "");
    const next = bits[i + 1]?.trim().toLowerCase();
    if (!bit || NOT_A_NAME.test(bit) || onlyPlaces(bit)) continue;
    if (!head.title && (TITLE.test(bit) || next === "at" || next === "@")) head.title = last = bit;
    else if (last && last === head.title && PART_OF_TITLE.test(bit)) head.title = last = `${head.title}, ${bit}`;
    else if (!TITLE.test(bit) || !head.company) unknown.push((last = bit));
  }
  // "Growth | Razorpay": without a word we know, the work comes first
  if (!head.title && unknown.length > (head.company ? 0 : 1)) head.title = unknown.shift()!;
  if (!head.company && unknown.length) head.company = withoutCity(unknown[0]);
}

const TOOLS_LABEL = /^(?:(?:key |main )?(?:technolog(?:y|ies)|tech(?:nical)? stack|tech|tools?|stack|languages?|frameworks?|skills?|software|platforms?|environment)(?: (?:and|&) (?:tools?|technolog(?:y|ies)|frameworks?|languages?))?(?: used)?|built (?:with|using)|made with)\s*[:–-]\s*/i;
const TEXT_LABEL = /^(?:project )?(?:description|summary|overview|about|objective|abstract|details?|aim)\s*[:–-]\s*/i;
const NOTE_LABEL = /^(?:(?:my |key )?(?:role|responsibilit(?:y|ies))|team(?: size)?|members|duration|period|guide|mentor|supervisor|client|links?|url|git ?hub|demo|live|source(?: code)?|repo(?:sitory)?|website|date|status|course|institution|college|project type|domain)\b[^:]{0,20}:\s*/i;
const labelled = (text: string) => TOOLS_LABEL.test(text) || TEXT_LABEL.test(text) || NOTE_LABEL.test(text);

/** LinkedIn writes "Bangalore Urban, Karnataka, India" and "Greater Delhi Area". */
const isPlace = (text: string) => onlyPlaces(text) || /^(?:Greater )?(?:\p{Lu}[\p{L}.-]*[ ,]+){1,5}(?:Area|Metropolitan Region)$/u.test(text) || (/^(?:\p{Lu}[\p{L}.-]*(?: \p{Lu}[\p{L}.-]*){0,2}, ){1,2}\p{Lu}[\p{L} ]+$/u.test(text) && placesIn(text.split(", ").pop()!).codes.size > 0 && !isSchool(text));

/** "React, Node.js, MongoDB" as a list of skills, or null when it's something else. */
function skillList(text: string): string[] | null {
  const items = text.split(/[,/|•·;+]|\s&\s|\band\b/).map((t) => t.replace(/^[\s([]+|[\s)\].]+$/g, "")).filter(Boolean);
  const known = items.filter((t) => knownSkill(t) || /^[CR]$/.test(t));
  return items.length && known.length * 2 >= items.length && items.every((t) => t.split(" ").length <= 4) ? items : null;
}

/** The text below a job or project: what it says, and the tools it lists. */
function readBody(lines: Line[]): { text: string[]; tools: string[] } {
  const text: string[] = [];
  const tools: string[] = [];
  for (const { text: t } of lines) {
    const list = TOOLS_LABEL.test(t) ? t.replace(TOOLS_LABEL, "") : null;
    if (list !== null) tools.push(...(skillList(list) ?? skillsNamed(list)));
    else if (NOTE_LABEL.test(t) || (/:$/.test(t) && t.split(" ").length < 6) || isPlace(t) || NOT_A_NAME.test(t) || /^[\s()]*$/.test(datesIn(t, true).rest)) continue;
    else if (!saysDid(t) && skillList(t)) tools.push(...skillList(t)!);
    else text.push(t.replace(TEXT_LABEL, "").replace(/\t/g, " "));
  }
  return { text: text.filter(Boolean), tools };
}

const AT_THE_EDGE = /^[\s(]*$/;
/** The dates of a job: a range anywhere on the line, or one date at its end ("Summer 2023"). */
function jobDates(text: string): Dates | null {
  const range = datesIn(text);
  if (range.start) return range;
  const one = datesIn(text, true);
  if (!one.start) return null;
  const at = text.toLowerCase().lastIndexOf(one.start.toLowerCase());
  return AT_THE_EDGE.test(text.slice(at + one.start.length).replace(/\)/g, "")) || at === 0 ? one : null;
}

function jobsIn(lines: Line[], heading: string, toolsIn: (text: string) => string[]): ExperienceItem[] {
  // A list where each bullet is a job of its own
  const allBullets = lines.length > 0 && lines.every((l) => l.level > 0);
  const dates = lines.map((l) => (l.level === 0 || (allBullets && datesIn(l.text).start) ? jobDates(l.text) : null));
  const isHead = (i: number) => i >= 0 && i < lines.length && (lines[i].level === 0 || Boolean(dates[i])) && lines[i].text.length <= 150 && !isSentence((dates[i]?.rest ?? lines[i].text).trim()) && !labelled(lines[i].text);
  let dated = lines.flatMap((_, i) => (dates[i] && isHead(i) ? [i] : []));
  // Nobody wrote a date: a line that names a job starts one
  if (!dated.length) dated = lines.flatMap((l, i) => (isHead(i) && TITLE.test(l.text) && (i === 0 || !isHead(i - 1) || i === 1) ? [i] : []));
  if (!dated.length) return [];

  const lead = dated[0]; // lines above the first date belong to that job, so they do for the others
  const jobs: { head: Head; from: number; to: number; dates: Dates | null; above: boolean }[] = [];
  dated.forEach((d, k) => {
    const before = jobs[k - 1];
    const next = dated[k + 1] ?? lines.length;
    const head: Head = { title: "", company: "" };
    readHead(dates[d]?.rest ?? lines[d].text, head);
    const complete = () => Boolean(head.title && head.company);
    let [from, to, above] = [d, d + 1, false];
    for (let i = d - 1; lead > 0 && !complete() && i >= (before?.to ?? 0) && d - i <= 3 && isHead(i); i--) {
      above ||= !head.company;
      readHead(lines[i].text, head);
      above &&= Boolean(head.company);
      from = i;
    }
    while (!complete() && to < next - (k + 1 < dated.length ? lead : 0) && to - d <= 2 && isHead(to)) readHead(lines[to++].text, head);
    // Two jobs at one employer: its name stands above the first
    if (!head.company && before?.above) [head.company, above] = [before.head.company, true];
    jobs.push({ head, from, to, dates: dates[d], above });
  });
  return jobs
    .map(({ head, to, dates: when }, k) => {
      const { text, tools } = readBody(lines.slice(to, jobs[k + 1]?.from ?? lines.length));
      const description = asSentences(text);
      // Under "Internships" the line often only says what it was about: "Web Development"
      const title = calm(head.title) + (head.title && !TITLE.test(head.title) && /\bintern/i.test(heading) ? " Intern" : "");
      return { title, company: head.company, start: when?.start, end: when?.end, description, technologies: skillNames([...tools, ...toolsIn(`${title}\n${description}`)]) };
    })
    .filter((e) => e.title || e.company);
}

// ---- Projects

const HOSTED = /\b(?:github\.com|gitlab\.com|bitbucket\.org)\/[\w./-]+|\b[\w-]+\.(?:vercel\.app|netlify\.app|herokuapp\.com|onrender\.com|github\.io|web\.app|firebaseapp\.com|streamlit\.app|pages\.dev|fly\.dev|railway\.app)\b(?:\/[\w./-]*)?/i;
const URL_RE = new RegExp(`https?:\\/\\/[^\\s<>"')\\]]+|${HOSTED.source}`, "gi");
const LINK_WORD = "(?:live|demo|links?|git ?hub|gitlab|source|code|repo(?:sitory)?|website|site|preview|video|play ?store|app ?store|view|project|report|hosted|deployed|url|here|online|app|web)";
const LINKS_ONLY = new RegExp(`^(?:\\s|[|,/&()\\[\\]<>:–—-]|${LINK_WORD}\\b)*$`, "i");
const LINKS_IN_BRACKETS = new RegExp(`[(\\[<](?:\\s|[|,/&:–—-]|${LINK_WORD}\\b)*[)\\]>]`, "gi");
const NUMBERED = /^(?:\d{1,2}[.)]|[a-z]\)|project\s*\d*\s*[:–-]|(?:project )?(?:title|name)\s*[:–-])\s*/i;
const SEPARATOR = /\t|\s*[|:–—]\s*|\s+-\s+/;

const urlsIn = (text: string) => [...text.matchAll(URL_RE)].map((m) => m[0].replace(/[.,;]+$/, "")).map((u) => (/^https?:/i.test(u) ? u : `https://${u}`));
/** The line without its links, dates and number. */
const bareHead = (text: string) => datesIn(text.replace(URL_RE, " ").replace(LINKS_IN_BRACKETS, " "), true).rest.replace(/ {2,}/g, " ").replace(NUMBERED, "").trim();
const isName = (name: string) => /\p{L}/u.test(name) && name.length <= 80 && name.split(" ").length <= 10 && !isSentence(name) && !LINKS_ONLY.test(name) && !sectionOf(name);
/** Written like a name: few words, most of them with a capital. */
function namelike(text: string): boolean {
  const w = text.split(/\s+/).filter((x, i) => !i || x.length > 3);
  return text.length <= 60 && w.length <= 7 && w.filter((x) => /^[\p{Lu}\d]/u.test(x)).length >= w.length * 0.6;
}

function projectsIn(lines: Line[], _heading: string, toolsIn: (text: string) => string[]): Project[] {
  const entries: { head: string; body: Line[] }[] = [];
  const bullets = lines.some((l) => l.level > 0);
  // Every project a bullet: "• Home Lab Monitor: collects metrics from…"
  const listed = lines[0]?.level > 0;
  /** A date, a list of tools or links behind the name: the first line of a project. */
  const marked = (t: string) => (/\t|\s\|\s/.test(t) || Boolean(datesIn(t, true).start)) && !skillList(bareHead(t));
  /** "Mandi Prices: a dashboard of crop prices." */
  const introduces = (t: string) => /^[^:]{2,50}: \S/.test(t) && namelike(t.split(":")[0]);
  const oneLiners = lines.length > 1 && lines.every((l) => l.level === 0 && introduces(bareHead(l.text)));
  lines.forEach((l, i) => {
    const cur = entries[entries.length - 1];
    const text = bareHead(l.text);
    const named = l.level === 0 && !labelled(l.text) && !LINKS_ONLY.test(text) && isName(text.split(SEPARATOR)[0]) && (!isSentence(text) || (/^[^:]{2,50}: \S/.test(text) && (oneLiners || marked(l.text))));
    const starts = listed ? l.level === lines[0].level : named && (!cur || oneLiners || (cur.body.length ? (bullets && lines[i - 1].level > 0) || marked(l.text) || namelike(text.split(SEPARATOR)[0]) : marked(l.text) && marked(cur.head)));
    if (starts) entries.push({ head: l.text, body: [] });
    else cur?.body.push(l);
  });
  return entries.flatMap(({ head, body }) => {
    const [first, ...rest] = bareHead(head).split(SEPARATOR).map((s) => s.trim());
    const inBrackets = first.match(/\(([^)]*)\)\s*$/)?.[1] ?? "";
    const name = first.replace(/\([^)]*\)/g, " ").replace(/[()[\]]/g, " ").replace(/\s+/g, " ").replace(/^["“'*\s]+|["”'*,.\s]+$/g, "").trim();
    if (!isName(name) || skillList(name) || (listed && !rest.length && !body.length)) return [];
    const tools: string[] = [];
    const about: string[] = [];
    for (const r of [inBrackets, ...(listed ? [rest.join(" – ")] : rest)]) {
      const parts = r.match(/^(.*?)\s*\(([^)]*)\)\s*$/)?.slice(1) ?? [r]; // "Real-time chat (React, Socket.io)"
      for (const p of parts) {
        if (LINKS_ONLY.test(p) || isPlace(p)) continue;
        const list = skillList(p);
        if (list) tools.push(...list);
        else if (r !== inBrackets) about.push(p);
      }
    }
    const { text, tools: more } = readBody(body.filter((l) => !LINKS_ONLY.test(l.text.replace(URL_RE, ""))).map((l) => ({ ...l, text: l.text.replace(URL_RE, "").replace(LINKS_IN_BRACKETS, "").replace(/ {2,}/g, " ").trim() })));
    const description = asSentences([...about, ...text]);
    return [{ name, description, technologies: skillNames([...tools, ...more, ...toolsIn(`${name}\n${description}`)].filter((t) => t.length < 30)), url: urlsIn([head, ...body.map((l) => l.text)].join(" "))[0], highlights: text.slice(0, 4) }];
  });
}

// ---- Education

const DEGREE = /\b(?:B\.? ?Tech|M\.? ?Tech|B\.? ?Sc|M\.? ?Sc|B\.? ?Com|M\.? ?Com|B\.? ?Des|M\.? ?Des|B\.? ?Arch|BBA|MBA|BCA|MCA|Ph\.? ?D|B\.E|M\.E|B\.A|M\.A|B\.S|M\.S|(?:BE|ME|BA|MA|BS|MS)(?= in\b|,| \())\b\.?|\b(?:Bachelor|Master|Associate)(?:['’]?s)?(?: of (?:Technology|Engineering|Science|Arts|Commerce|Design|Architecture|Business Administration|Computer Applications|Laws?))?\b|\b(?:(?:PG |Post Graduate |Advanced )?Diploma|Doctorate|Higher Secondary|Senior Secondary|Secondary School|Intermediate|High School|Class (?:XII|X|12|10)(?:th)?|(?:12|10)th|HSC|SSC)\b/;
const GRADE = /\b(?:C?GPA|CPI|percentage|marks|score|grade)\b\s*[:=–-]?\s*\d{1,3}(?:\.\d+)?\s*(?:%|\/\s*\d+(?:\.\d+)?)?|\b\d{1,2}(?:\.\d{1,2})?\s*(?:\/\s*10(?:\.0)?)?\s*C?GPA\b|\b\d{2}(?:\.\d+)?\s?%/i;
/** These names say nothing without their city: "National Institute of Technology, Trichy". */
const NEEDS_A_CITY = /^(?:(?:indian|national) institutes? of (?:technology|information technology|design|management)|(?:government |govt\.? )?college of engineering|kendriya vidyalaya|IIT|NIT|IIIT|IIM|BITS)$/i;

/** The first row of a table: "Degree  Institution  Year  Percentage". */
const TABLE_HEAD = /^(?:(?:name of|the|of|and|in|passing|s\.? ?no|degree|course|qualification|examination|exam|class|standard|institut(?:e|ion)|college|school|university|board|year|percentage|marks|cgpa|sgpa|cpi|grade|score|division|speciali[sz]ation|branch|stream|duration)[\s/&|.,()%-]*)+$/i;
/** What follows a degree without being its subject: "(B.Tech)", "- BTech,", "(Hons.)", "(XII)". */
const DEGREE_AGAIN = new RegExp(`^[\\s,:(–-]*(?:(?:${DEGREE.source}|[Hh]ons?\\b\\.?|XII|X|1[02]th)[).,\\s–-]*)+`);

function educationIn(lines: Line[]): EducationItem[] {
  const out: (EducationItem & { text: string[] })[] = [];
  for (const { text } of lines) {
    if (TABLE_HEAD.test(text)) continue;
    const when = datesIn(text, true);
    const grade = when.rest.match(GRADE)?.[0].trim();
    const rest = when.rest.replace(GRADE, " ").replace(/\b(?:expected|graduation|graduating|graduated|year|batch|class of)\b:?/gi, " ");
    const degree = rest.match(DEGREE)?.[0];
    const bits = rest.split(/\t|\s*[|·•]\s*|\s*[–—]\s*|\s+-\s+|,\s*|;\s*/).map((b) => b.replace(/^[\s:.()]+|[\s:.(]+$/g, "")).filter(Boolean);
    const at = bits.findIndex(isSchool);
    let school = at < 0 ? "" : bits[at].replace(DEGREE, " ").replace(/^\s*(?:\([^)]*\)|in\b|from\b)/, " ").replace(/\s+/g, " ").trim();
    if (school && NEEDS_A_CITY.test(school) && /^[\p{L} ]{3,25}$/u.test(bits[at + 1] ?? "") && !DEGREE.test(bits[at + 1])) school = `${school}, ${bits[at + 1]}`;
    let cur = out[out.length - 1];
    if (!cur || (school && cur.institution) || (degree && cur.degree)) {
      if (!school && !degree && cur) continue;
      out.push((cur = { institution: "", text: [] }));
    }
    cur.text.push(rest);
    cur.institution ||= school;
    if (degree && !cur.degree) {
      cur.degree = degree.trim();
      const after = rest.slice(rest.indexOf(degree) + degree.length).replace(DEGREE_AGAIN, " ");
      const field = after.match(/^\s*(?:in\b|of\b|[:,(–-])?\s*(\p{Lu}[\p{L}&. ]{1,60})/u)?.[1].trim();
      if (field && !isSchool(field) && !onlyPlaces(field) && !/^(?:C?GPA|CBSE|ICSE|State|Board)\b/.test(field)) cur.field = field;
      // "Stanford, B.S. in Computer Science"
      const before = bits[bits.findIndex((b) => DEGREE.test(b)) - 1];
      if (!cur.institution && before && !onlyPlaces(before)) cur.institution = before;
    }
    // A single year is when it ended
    if (when.start !== when.end) cur.start ??= when.start;
    cur.end ??= when.end;
    cur.grade ??= grade;
  }
  return out.filter((e) => e.institution).map(({ text: _, ...e }) => e);
}

// ---- Skills

const LABEL = /^\p{L}[\p{L}\s&/()+.-]{1,40}?(?::\s*|\s+[–—-]\s+)(?=\S)/u;
const NOT_SKILLS = /^(?:soft skills?|interpersonal|interests?|hobbies|languages? (?:known|spoken)|spoken\b|human languages?|strengths|personal)\b/i;
const HOW_WELL = /^(?:advanced|intermediate|beginner|basics?|proficient|expert|familiar(?: with)?|fluent|native|good|learning|etc|others?|(?:programming )?languages?|programming|frameworks?|librar(?:y|ies)|software|technolog(?:y|ies)|(?:developer )?tools?|databases?|\d.*)$/i;
/** A second label on the same line: "Languages: Go, SQL  Tools: AWS, Docker". */
const NEXT_LABEL = /(?<=[,:].*)\s+(?=(?:Languages|Technologies|Frameworks|Libraries|Tools|Databases?|Platforms?|Cloud|Concepts|Others?)\b[^,:]{0,25}:\s)/;

function skillsIn(lines: Line[]): string[] {
  const both = (t: string, by: RegExp) => (t.split(by).length > 1 && t.split(by).every((x) => knownSkill(x) || /^[CR]$/i.test(x.trim())) ? t.split(by) : [t]);
  return lines
    .flatMap((l) => l.text.split(NEXT_LABEL))
    .filter((t) => !NOT_SKILLS.test(t))
    .flatMap((t) => t.replace(LABEL, "").split(/[,|•·;\t()[\]]|\s{2,}/))
    .map((s) => s.replace(/[●○★☆■□▪▫◦]/g, "").replace(/^\s*(?:and\s+|[-–&:]\s*)/i, "").replace(/[\s.:]+$/, "").trim())
    .flatMap((s) => both(s, /\s*\/\s*/))
    .flatMap((s) => both(s, /\s+(?:&|and)\s+/i))
    .map((s) => s.trim().replace(/ (?:programming(?: language)?|language)$/i, ""))
    .filter((s) => /\p{L}/u.test(s) && s.length < 35 && s.split(" ").length <= 4 && !HOW_WELL.test(s) && !isSentence(s));
}

// ---- Who

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const PHONE = /(?<![\w.])(?:\(\+?\d{1,4}\)|\+?\d)[\d\s().-]{7,20}\d(?!\w)/g;
/** Addresses that aren't somebody's own site. A designer's Behance or Dribbble page is. */
const NOT_A_PORTFOLIO = /(?:^|\.)(?:github|gitlab|bitbucket|linkedin|leetcode|hackerrank|hackerearth|codeforces|codechef|geeksforgeeks|kaggle|stackoverflow|medium|twitter|x|facebook|instagram|youtube|t|wa|google|gmail|outlook|yahoo|hotmail|bit|credly|coursera|udemy|npmjs)\.(?:com|org|me|ly|net|in|co|be)$/i;
const SITE = /(?<![\w@.-])(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+(?:dev|me|io|app|com|in|xyz|site|design|tech|co|org|net|ai|page|info|live|studio|work|online|website|space|cloud|codes|art|blog|us|uk|eu))(?:\/[^\s|,;()<>]*)?(?![\w@-])/gi;
const PERSON = /^(?:(?:dr|mr|mrs|ms|er|prof)\.?\s+)?\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*){0,4}$/iu;
const NOT_A_PERSON = /\b(?:resume|résumé|curriculum|vitae|cv|phone|mobile|email|e-mail|address|contact|page|linkedin|github|portfolio|website|india)\b/i;

function looksLikePerson(text: string): boolean {
  return text.length >= 3 && text.length <= 40 && PERSON.test(text) && /^\p{Lu}/u.test(text) && !NOT_A_PERSON.test(text) && !sectionOf(text) && !TITLE.test(text) && !onlyPlaces(text) && !knownSkill(text) && !isSentence(text);
}

const withScheme = (u?: string) => (u ? (/^https?:/i.test(u) ? u : `https://${u}`) : undefined);

/**
 * Best-effort reading of a resume, used when there's no AI (and to fill in links the AI missed). What it
 * can't tell for sure it leaves out: a gap is easy to fill in, a wrong employer ends up in an email.
 * `biggest` is the biggest text on the first page, which is nearly always the name.
 */
export function parseResumeText(text: string, opts: { biggest?: string } = {}): ParsedResume {
  const raw = linesOf(text);
  const email = raw.map((l) => l.text.match(EMAIL)?.[0]).find(Boolean);
  const all = raw.map((l) => l.text).join("\n");
  const linkedin = all.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[\p{L}\d%_-]+/iu)?.[0];
  const github = all.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9-]+(?![\w/-]*\/[\w-])/i)?.[0] ?? all.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9-]+/i)?.[0];

  // The name opens the resume, or stands further down when a column with contacts comes first
  const firstHeading = raw.findIndex((l) => !l.glyph && sectionOf(l.text));
  const handles = [email?.split("@")[0], linkedin?.split("/in/")[1], github?.split("/").pop()].filter(Boolean).join(" ").toLowerCase();
  const known = (t: string) => t.toLowerCase().split(/[^\p{L}]+/u).some((w) => w.length > 2 && handles.includes(w));
  const person = (l: (typeof raw)[number]) => !l.glyph && looksLikePerson(l.text.split(/\s*[|\t•·]\s*/)[0]);
  let nameAt = opts.biggest ? raw.findIndex((l) => l.text === opts.biggest && person(l)) : -1;
  if (nameAt < 0) nameAt = raw.findIndex((l, i) => (firstHeading < 0 || i < firstHeading) && i < 6 && person(l));
  if (nameAt < 0) nameAt = raw.findIndex((l) => person(l) && l.text.includes(" ") && known(l.text));

  const parts: { section: Section; heading: string; lines: typeof raw }[] = [{ section: "header", heading: "", lines: [] }];
  raw.forEach((l, i) => {
    const { section } = parts[parts.length - 1];
    const open = (s: Section) => parts.push({ section: s, heading: l.text, lines: [] });
    if (i === nameAt && section !== "header") open("header");
    const heading = l.glyph || i === nameAt ? null : sectionOf(l.text);
    const [next, after] = [raw[i + 1]?.text ?? "", raw[i + 2]?.text ?? ""];
    // "Languages" above "Java, Python" is a part of the skills
    if (heading === "other" && section === "skills" && skillList(next)) return;
    // "Tech Stack:" above "React, Redis" in the middle of a project is about that project
    if (heading === "skills" && (section === "projects" || section === "experience") && !/skills?\b/i.test(l.text) && skillList(next) && after && !sectionOf(after) && !skillList(after.replace(LABEL, ""))) {
      raw[i + 1] = { ...raw[i + 1], text: `Technologies: ${next}` };
      return;
    }
    // "Leadership" in a list of skills is one of them
    if (heading && !(section === "skills" && heading === "other" && !l.text.includes(" ") && /\p{Ll}/u.test(l.text) && !/^(?:languages|interests|hobbies|certifications?|achievements|awards|contact)$/i.test(l.text))) return void open(heading);
    // "Skills: React, Node" says it all in one line
    const said = l.text.match(/^([A-Za-z][A-Za-z &/]{2,38}?)\s*:\s*(\S.*)$/);
    const inline = said && section !== "experience" && section !== "projects" && !/^https?:|^www\./i.test(said[2]) ? sectionOf(said[1]) : null;
    if (inline === "skills" || inline === "summary") {
      if (section !== inline) open(inline);
      parts[parts.length - 1].lines.push({ ...l, text: said![2] });
    } else parts[parts.length - 1].lines.push(l);
  });
  const of = (s: Section) => parts.filter((p) => p.section === s);
  const read = <T>(s: Section, reader: (lines: Line[], heading: string, toolsIn: (text: string) => string[]) => T[]) => of(s).flatMap((p) => reader(leveled(p.lines), p.heading, toolsIn));
  const listed = skillNames(of("skills").flatMap((p) => skillsIn(leveled(p.lines)))).slice(0, 200);
  // Their own list says which other words are tools. "1.2k stars on GitHub" isn't about knowing GitHub
  const own = listed.filter((s) => s.length > 2 && /[\p{Lu}\d]/u.test(s) && !knownSkill(s)).map((s) => ({ s, re: new RegExp(`(?<![\\p{L}\\d])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "u") }));
  const toolsIn = (t: string) => [...skillsNamed(t.replace(/\bGit(?:Hub|Lab)\b(?! (?:Actions?|CI))/gi, " ")), ...own.filter((o) => o.re.test(t)).map((o) => o.s)];

  const about = [...of("header"), ...of("other")].flatMap((p) => p.lines.map((l) => l.text));
  const phones = about.flatMap((l) => (datesIn(l).start ? [] : [...l.replace(EMAIL, " ").replace(/https?:\S+/g, " ").matchAll(PHONE)].map((m) => m[0].trim()))).filter((p) => /^\d{10,14}$/.test(p.replace(/\D/g, "")));
  const sites = about.flatMap((l) => [...l.replace(new RegExp(EMAIL.source, "g"), " ").matchAll(SITE)]).filter((m) => !NOT_A_PORTFOLIO.test(m[1]) && !knownSkill(m[1]));
  const who = nameAt < 0 ? undefined : calm(raw[nameAt].text.split(/\s*[|\t•·]\s*/)[0].trim());
  const headline = [...(nameAt < 0 ? [] : [raw[nameAt].text]), ...of("header").flatMap((p) => p.lines.map((l) => l.text))]
    .flatMap((l) => l.split(/\s*[|\t•·]\s*/))
    .map((l) => l.trim().replace(/[.,;]+$/, ""))
    .find((l) => (TITLE.test(l) || /\bstudent\b/i.test(l)) && l.length < 100 && !EMAIL.test(l) && !/https?:|www\.|\d{5}/.test(l) && calm(l) !== who);

  const experience = read("experience", jobsIn);
  const projects = read("projects", projectsIn);
  const said = parts.filter((p) => p.section !== "skills").flatMap((p) => p.lines.map((l) => l.text)).join("\n");
  const summary = of("summary").flatMap((p) => p.lines.map((l) => l.text)).join(" ").replace(/\s+/g, " ").trim();

  // Full-time work, each month counted once. Internships and jobs next to a degree don't count
  const months = new Set<number>();
  for (const e of experience) {
    const [from, to] = [monthOf(e.start), monthOf(e.end)];
    if (from === null || to === null || to - from > 600 || /\b(?:intern(?:ship)?|student|undergraduate|graduate assistant|(?:research|teaching) assistant|volunteer|ambassador|part[- ]time|apprentice)\b/i.test(e.title)) continue;
    for (let m = from; m < to; m++) months.add(m);
  }
  return {
    name: who,
    email,
    phone: phones[0],
    headline: headline && calm(headline),
    summary: summary || undefined,
    skills: skillNames([...listed, ...toolsIn(said)]),
    projects,
    experience,
    education: read("education", educationIn),
    links: { github: withScheme(github), linkedin: withScheme(linkedin), portfolio: withScheme(sites[0]?.[0]) },
    yearsExperience: Math.round((months.size / 12) * 10) / 10,
  };
}
