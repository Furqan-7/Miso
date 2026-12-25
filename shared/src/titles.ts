import { extractSkills } from "./skills";
import type { TargetRole } from "./types";

/** Lines of work somebody can look for here. "other" is everything else: sales, legal, people, finance… */
export type Work = "build" | "design" | "product" | "other";
export const WORK_OF: Record<TargetRole, Work> = {
  sde: "build",
  frontend: "build",
  backend: "build",
  fullstack: "build",
  ai_engineer: "build",
  ml_engineer: "build",
  data_engineer: "build",
  devops: "build",
  mobile: "build",
  designer: "design",
  product: "product",
};

export interface JobTitle {
  /** Null when the title doesn't say, like "Hiring post". */
  work: Work | null;
  roles: TargetRole[];
  /** Leads the people who do the work: "Engineering Manager", "Director, Product Design". */
  manages: boolean;
  level: "top" | "senior" | "junior" | null;
}

/** Not "Developer Relations" or "Developer Marketing": those talk to developers. */
const DEVELOPER = String.raw`developers?(?! (?:relations|advoca\w*|(?:product )?marketing|experiences?|education|community|success|evangelis\w*|programs?|solutions|tool\w*))`;
/** Somebody who builds software… */
const BUILDER = new RegExp(
  String.raw`\b(?:engineers?|eng|devs?|${DEVELOPER}|programmers?|swe|sde|sdet|sre|scientists?|(?<!\b(?:ux|user|market|design|product|policy|people|clinical) )researchers?|architects?|technical staff|data analysts?|testers?|sys ?admins?|(?:systems?|network|database|cloud) administrators?)\b`,
  "i",
);
/** …and the names of the field, which say as much unless another profession follows: "Engineering Recruiter". */
const FIELD = /\b(?:engineering|software|machine learning|data science|analytics|dev(?:sec)?ops|ml ?ops|full[- ]?stack|mern|mean stack|front[- ]?end|back[- ]?end|(?:web|app|application|mobile|game|android|ios) development|ai intern\w*|qa)\b/i;
/** Engineers who don't write software. */
const OTHER_ENGINEER = /\b(?:(?:pre-?)?sales|mechanical|electrical|civil|structural|chemical|manufacturing|industrial|hvac|hardware|chip|asic|rf|optical|thermal|packaging|process|materials|biomedical|petroleum|field service|av|audio|sound|broadcast|physical security)\b[\w &/-]{0,30}\bengineer/i;
const PERSON = /\b(?:recruiters?|closers?|(?:appointment )setters?|growth hackers?|sourcers?|counsel|attorneys?|lawyers?|paralegals?|executives?|advocates?|evangelists?|(?:copy)?writers?|editors?|analysts?|accountants?|bookkeepers?|controllers?|economists?|specialists?|representatives?|reps?|coordinators?|assistants?|administrators?|partners?|agents?|consultants?|strategists?|buyers?|planners?|officers?|auditors?|advis[eo]rs?|instructors?|teachers?|tutors?|trainers?|nurses?|drivers?|technicians?|operators?|clerks?|receptionists?|moderators?|producers?|photographers?|videographers?|generalists?|managers?|directors?|sdrs?|bdrs?)\b/i;
const AREA = /\b(?:recruit(?:ing|ment)|talent|people|hr|human resources|legal|account(?:s|ing)?|sales|gtm|go[- ]to[- ]market|marketing|brand|content|communications|social media|community|events?|partnerships?|alliances|business|strategy|finance|financial|tax|treasury|payroll|audit|procurement|supply chain|logistics|operations|enablement|policy|compliance|customer|client|administrative|facilities|video|relations)\b/i;
const NOT_THE_BUILDER = /\b(?:engineers?|developers?) (?:recruiters?|sourcers?|advocates?|evangelists?|counsel|writers?|trainers?)\b/i;
/** Runs the people who build, without saying "engineering": "CTO", "Head of AI". */
const LEADS_BUILDERS = /\bcto\b|\bchief (?:technology|technical|information|data|ai) officer\b|\b(?:head|director|[se]?vp|vice president)(?: of|,)? (?:ai|artificial intelligence|ml|data|platform|infrastructure|technology|security)\b/i;
/** "Engineering Program Manager" runs programs, "Engineering Manager" runs engineers. */
const OTHER_MANAGER = /\b(?:program|project|marketing|operations|ops|office|account|community|partner\w*|business|people|talent|success|support|sales|content|compliance|enablement) (?:managers?|directors?|leads?)\b/i;

const DESIGN = /\b(?:designers?|product design|ux|ui|design (?:lead|intern\w*|director|manager)|(?:head|director|vp) of design)\b/i;
const NOT_DESIGN = /\b(?:interior|instructional|fashion|floral|lighting|sound|landscape|curriculum|jewel\w+|textile|costume|learning|hardware|chip|mechanical|electrical|circuit|pcb|asic|policy|program|benefits|space|trial|research) design|\b(?:design|designer|ux|ui) (?:advocates?|research\w*|writers?|recruiters?|program)/i;
const PRODUCT = /\b(?:product (?:managers?|management|owners?|leads?|interns?|internship)|(?:head|director|vp|svp|chief)(?: of|,)? product(?! (?:design|marketing|operations|support))|a?pms?)\b/i;
const MANAGES = /\b(?:managers?|directors?|head of|vp|vice president|chief)\b/i;

/** Which part of software a job is in. */
const TOPIC: Partial<Record<TargetRole, RegExp>> = {
  sde: new RegExp(
    String.raw`\b(?:software|sde|swe|sdet|programmers?|${DEVELOPER}|technical staff|founding|product engineers?|forward[- ]?deployed|full[- ]?stack|front[- ]?end|back[- ]?end|web|apis?|platform|mobile|android|ios)\b|^(?:(?:sr\.?|senior|staff|principal|lead|junior|associate) )*engineers?\b`,
    "i",
  ),
  frontend: /\b(?:front[- ]?end|ui|ux|(?:react|web|vue|angular)(?: \w+)? (?:engineers?|developers?|development|intern\w*))\b/i,
  backend: /\b(?:back[- ]?end|apis?|servers?|platform|distributed systems)\b/i,
  fullstack: /\b(?:full[- ]?stack|mern|mean stack)\b/i,
  ai_engineer: /\b(?:ai|llms?|gen ?ai|prompt)\b/i,
  ml_engineer: /\b(?:machine learning|ml|ml ?ops|deep learning|nlp|computer vision|data scien\w+|(?<!\b(?:threat|security|vulnerability) )research (?:engineers?|scientists?)|applied scientists?)\b/i,
  data_engineer: /\b(?:data (?:engineer\w*|platform|infra\w*|pipelines?|warehouse)|analytics engineer\w*|etl|databases?)\b/i,
  devops: /\b(?:dev(?:sec)?ops|sre|site reliability|infra(?:structure)?|cloud|platform engineers?|production engineer\w*|systems engineers?|sys ?admins?|(?:systems?|network) administrators?|kubernetes|observability)\b/i,
  mobile: /\b(?:mobile|android|ios|react native|flutter|swift|kotlin)\b/i,
};

/** A "Member of Technical Staff" or a "Product Manager" isn't senior by title, and "lead generation" isn't a lead. */
const SENIOR = /\b(?:senior|sr\.?|(?<!\btechnical )staff|principal|lead(?! gen)|head of|director|(?<!\b(?:product|program|project|community|social media|office|account) )manager|architect|vp|vice president|chief)\b/i;
/** Nobody gets these in their first years. */
const TOP = /\b(?:(?<!\btechnical )staff|principal|distinguished|head of|director|vp|vice president|chief)\b/i;
const JUNIOR = /\b(?:interns?|internship|junior|jr\.?|entry[- ]level|graduate|new grads?|freshers?|trainee|associate(?! (?:\w+ )?(?:directors?|counsel|partners?|principal|vp|vice president|professor|dean|head)\b))\b/i;

/** "Manager, Software Engineering": what they manage comes after the comma. */
const ONLY_RANK = /^(?:(?:senior|sr\.?|group|associate|assistant|global|regional|executive|managing) )*(?:managers?|directors?|vp|vice president|head|lead)$/i;
const UX_RESEARCH = /\b(?:ux|user|design|product) research/i;

/** What kind of job a title names. The noun of the job itself decides; what follows a comma or a dash is the area. */
export function readTitle(title: string): JobTitle {
  const level = JUNIOR.test(title) ? "junior" : TOP.test(title) ? "top" : SENIOR.test(title) ? "senior" : null;
  const head = title.split(/\s*[,(|:;–—]|\s-\s/)[0].trim();
  if (ONLY_RANK.test(head) && head.length < title.length) {
    const rest = readTitle(title.slice(head.length).replace(/^[\s,(|:;–—-]+/, ""));
    return { ...rest, manages: true, level };
  }
  // In "Engineering Manager" the last word leads the people the first one names
  const manages = MANAGES.test(head) && !/\b(?:engineers?|developers?|programmers?|scientists?|researchers?)$/i.test(head);
  const builds = (more: TargetRole[] = []): JobTitle => ({ work: "build", roles: [...new Set([...(Object.keys(TOPIC) as TargetRole[]).filter((r) => TOPIC[r]!.test(title)), ...more])], manages, level });

  if (PRODUCT.test(head)) return { work: "product", roles: ["product"], manages: false, level };
  if (OTHER_ENGINEER.test(head) || NOT_THE_BUILDER.test(head) || OTHER_MANAGER.test(head)) return { work: "other", roles: [], manages, level };
  if (LEADS_BUILDERS.test(head) && !AREA.test(head)) return { ...builds(), manages: true, level: "top" };
  if (UX_RESEARCH.test(head)) return { work: "design", roles: [], manages, level };
  if (BUILDER.test(head)) return builds(/\bdesign engineers?\b/i.test(head) ? ["frontend", "designer"] : []);
  if (DESIGN.test(head) && !NOT_DESIGN.test(head)) return { work: "design", roles: ["designer"], manages, level };
  const person = PERSON.test(head.replace(/\b(?:managers?|directors?)\b/gi, ""));
  if (FIELD.test(head) && !AREA.test(head) && !person) return builds();
  if (PERSON.test(head) || AREA.test(head)) return { work: "other", roles: [], manages, level };
  // The start doesn't say it: "PhD Intern, Applied Scientist", "Two roles: Backend Engineer, Designer"
  if (BUILDER.test(title) || FIELD.test(title)) return builds();
  if (DESIGN.test(title) && !NOT_DESIGN.test(title)) return { work: "design", roles: ["designer"], manages, level };
  if (PRODUCT.test(title)) return { work: "product", roles: ["product"], manages: false, level };
  const other = PERSON.test(title) || AREA.test(title);
  if (!other && extractSkills(title).some((s) => s !== "Figma")) return builds(); // "MERN intern", "Flutter"
  return { work: other ? "other" : null, roles: [], manages, level };
}
