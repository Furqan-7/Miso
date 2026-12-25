import { CITY_ALIASES } from "./location";
import { NOT_A_SKILL_BEFORE } from "./skills";

/** Names for the same thing. */
const SAME = [
  ...CITY_ALIASES,
  ["software engineer", "software developer", "sde", "swe"],
  ["quality assurance", "qa"],
  ["human resources", "hr"],
  ["machine learning", "ml"],
  ["artificial intelligence", "ai"],
  ["javascript", "js"],
  ["typescript", "ts"],
  ["postgresql", "postgres"],
  ["mongodb", "mongo"],
  ["kubernetes", "k8s"],
  ["go", "golang"],
];
/** Several words that are one: "new york", "front end", "node js". */
const TOGETHER = new RegExp(
  String.raw`(?<!\w)(?:(?:full|front|back) (?:stack|end)|(?:full|part) time|entry level|(?:react|vue|angular|node|next|nest|nuxt|express|three) js|${SAME.flat().filter((n) => n.includes(" ")).join("|")})(?!\w)`,
  "g",
);
/** "react jobs in pune" is about React and Pune. */
const FILLER = /^(?:jobs?|roles?|positions?|openings?|vacanc(?:y|ies)|in|at|for|the|an?|and|or|of|with|near|from|to)$/;

const eitherCase = (s: string) => s.replace(/(?<!\\)[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
/** Skills that are everyday words too: how a text writes them when it means the skill. */
const SKILL_WRITTEN: Record<string, string> = {
  go: `Go|${eitherCase("golang")}`,
  rest: "REST(?:ful)?",
  spring: "Spring",
  express: "Express",
  rails: "Rails|RAILS",
  spark: "Spark",
  swift: "Swift",
  dart: "Dart",
  flask: "Flask",
  node: `Node|${eitherCase("node[-. ]?js")}`,
};

/** Patterns that mean the same in JavaScript and in Postgres. */
export interface SearchWord {
  /** The word itself or a form of it, whatever the case: "intern" is also interns and internship, but not internal. */
  whole: string;
  /** That, or any word that begins like this, for somebody who is still typing. */
  start: string;
  /** For a longer text, minding the case: "rest" there is REST, not the rest of the week. */
  written?: string;
}

/** As people write it: "node.js" is also nodejs, "e-commerce" is also ecommerce. */
const spelled = (name: string) => name.split(/(?<=[a-z])[-. ](?=[a-z])/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[-. ]?");
/** Where a word may begin, and where it has to end. "c" isn't "c++". */
const begins = (name: string) => (/^[\p{L}\p{N}]/u.test(name) ? String.raw`(?<!\w)` : "") + spelled(name);
function whole(name: string): string {
  if (name.length === 1) return begins(name) + String.raw`(?![\w+#])`;
  const forms = !/[a-z]$/.test(name) ? "" : name.length === 2 ? "(?:[-.]?js)?" : name.length === 3 ? "(?:s|[-.]?js)?" : "(?:e?s|ships?|ing|e?rs?|[-.]?js)?";
  return begins(name) + forms + (/[\p{L}\p{N}]$/u.test(name) ? String.raw`(?!\w)` : "");
}

/** What to look for when somebody types "react intern": a job has to have each of these. */
export function searchWords(typed: string): SearchWord[] {
  const text = typed.toLowerCase().replace(/[\s\p{Cc}]+/gu, " ").replace(TOGETHER, (words) => words.replace(/ /g, "\u00a0"));
  const all = text
    .split(/[ ,;|"“”()/&]+/)
    .map((w) => w.replace(/^['’]+|[.:!?'’]+$/g, "").replace(/\u00a0/g, " "))
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  const telling = all.filter((w) => !FILLER.test(w));
  return (telling.length ? telling : all).slice(0, 8).map((typedWord) => {
    // Most postings say just "React" where people type "reactjs"
    const word = typedWord.replace(/^(full|front|back)(stack|end)$/, "$1 $2").replace(/^(react|vue|angular|node|express)[-. ]?js$/, "$1").replace(/^([a-z]{3,})js$/, "$1 js");
    const names = SAME.find((group) => group.includes(typedWord)) ?? [/^[a-z]{6,}$/.test(word) ? word.replace(/(?:ships?|(?<!s)s)$/, "") : word];
    const skill = names[0];
    const not = NOT_A_SKILL_BEFORE[skill];
    const end = not ? String.raw`(?!\w)(?!${eitherCase(not)}(?!\w))` : String.raw`(?!\w)`;
    const words = names.map((n) => whole(n) + (not ? end : "")).join("|");
    return {
      whole: words,
      start: word.length === 1 ? words : `${words}|${begins(word)}`,
      ...(SKILL_WRITTEN[skill] ? { written: String.raw`(?<!\w)(?:${SKILL_WRITTEN[skill]})${end}` } : {}),
    };
  });
}
