/**
 * How a project from a resume is said in an email. Resumes leave out the "I" and the "it" ("Built a chat
 * app", "Finds duplicate invoices"), so their sentences can't be pasted behind a name as they are.
 */
import { saysDid, saysDoes } from "./resumeLines";
import { knownSkill, skillsNamed } from "./skills";
import type { Project } from "./types";

const MADE = "(?:built|developed|designed|created|implemented|engineered|made|wrote|coded|programmed|architected|launched|deployed|shipped|published|tested)";
/** "Designed and built an", which goes away after "I built X". */
const I_MADE = new RegExp(`^(?:(?:i|we) )?(?:(?:successfully|independently) )?${MADE}(?:(?:, (?:and )?| and | & )${MADE})*\\s+`, "i");
const THING = "(?:project|app|application|website|web app|site|tool|repo(?:sitory)?|program|library|system|platform|bot|model|dashboard|script|extension|game|service|package|plugin)";
const THIS_IS = new RegExp(`^(?:this|it)(?: ${THING})? (?:is|was) (?=(?:an?|the)\\b)|^it['’]s (?=(?:an?|the)\\b)`, "i");
const THIS_DOES = new RegExp(`^(?:it|(?:this|the) ${THING}) (?=[a-z]+s\\b)`, "i");
const LINKING = "(?:by|with|using|on|in|for|at|from|as|via|to|through|under|among|between|during|within)\\b";
/** "Used by 300 students", "Written in Rust": said about the project, not about its author. */
const IS_DONE = new RegExp(`^(?:used|built|made|deployed|hosted|written|developed|designed|created|implemented|published|released|trained|powered|downloaded) ${LINKING}`, "i");
/** These take a preposition: "Worked on", "Collaborated with". Others with one say what happened to somebody: "Selected for". */
const I_DID_WITH = /^(?:worked|collaborated|contributed|participated|helped|moved|migrated|integrated|scaled|studied|volunteered)\b/i;
const NAMES = new Set("chrome google telegram whatsapp twitter discord slack windows linux mac english hindi indian india bangla tamil arduino raspberry unity openai minecraft spotify youtube instagram reddit notion".split(" "));

/** "Interactive dashboard" in the middle of a sentence. "RAG chatbot", "Android app" and "Hindi OCR" keep their capital. */
export function lowerFirst(s: string): string {
  const word = s.match(/^[\p{L}\d.+#-]+/u)?.[0] ?? "";
  if (/^An? /.test(s)) return s[0].toLowerCase() + s.slice(1);
  return /^\p{Lu}-?\p{Ll}/u.test(s) && !/\p{Lu}/u.test(word.slice(1)) && !knownSkill(word) && !NAMES.has(word.toLowerCase()) ? s[0].toLowerCase() + s.slice(1) : s;
}

const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[\p{Lu}\d"'(])|\n+/u).map((s) => s.replace(/^[^\p{L}\p{N}"'(]+/u, "").replace(/[\s.!;:,]+$/, "").trim()).filter(Boolean);

const LONGEST = 120;
/** Ends a long description where a part of it ends, or gives it up. */
function short(s: string): string {
  if (s.length <= LONGEST) return s;
  const ends = [...s.slice(0, LONGEST).matchAll(/,? (?:which|where|while|so that|using|by|with|and)\b|[,;:(]| [–—-] /g)].map((m) => m.index).filter((i) => i >= 25);
  const cut = s.slice(0, ends.pop() ?? 0);
  return cut.split("(").length === cut.split(")").length ? cut.trim() : "";
}

interface Said {
  how: "is" | "does" | "label";
  text: string;
}
/** A sentence that says what the project is or does. Null when it says what was done, or isn't fit to be quoted. */
function saysWhatItIs(sentence: string): Said | null {
  const bare = sentence.replace(THIS_IS, "");
  const made = IS_DONE.test(bare) ? bare : bare.replace(I_MADE, "");
  if (made !== bare && new RegExp(`^${LINKING}`, "i").test(made)) return null;
  const does = bare.replace(THIS_DOES, "");
  if (saysDoes(does)) return { how: "does", text: lowerFirst(does) };
  if (/^(?:an?|the) /i.test(made)) return { how: "is", text: made.replace(/^\p{L}+/u, (w) => w.toLowerCase()) };
  if (saysDid(made) || IS_DONE.test(made) || /^(?:this|these|it|i|we|my|our|you|there|in|to|for|with|using|by|\d.*)\b/i.test(made) || made.split(" ").length < 3) return null;
  return { how: "label", text: lowerFirst(made) };
}

function whatItIs(p: Project): (Said & { from: string }) | null {
  const all = sentences(p.description).flatMap((from) => {
    const said = saysWhatItIs(from);
    const text = said ? short(said.text) : "";
    return said && text ? [{ how: said.how, text, from }] : [];
  });
  return all.find((s) => s.how === "is") ?? all[0] ?? null;
}

/** The tools that a text about the project doesn't name yet. */
function unsaid(tools: string[], text: string): string[] {
  const named = new Set(skillsNamed(text));
  return tools.filter((t) => !named.has(t) && !text.toLowerCase().includes(t.toLowerCase()));
}
const list = (items: string[]) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** "I built ShopEase, an online shop for students, using React and Node.js." */
export function iBuilt(p: Project, tools: string[]): string {
  const what = whatItIs(p);
  const said = what?.text ?? "";
  const using = / (?:using|(?:built|made) (?:with|in|on)|written in|powered by) /i.test(said) ? "" : list(unsaid(tools, said));
  if (what?.how === "is") return `I built ${p.name}, ${what.text}${using ? `, using ${using}` : ""}.`;
  if (what?.how === "does") return `I built ${p.name}${using ? ` with ${using}` : ""}: it ${what.text}.`;
  return `I built ${p.name}${what ? ` (${what.text})` : ""}${using ? ` with ${using}` : ""}.`;
}

/** The rest of a description as whole sentences. A fragment that can't be made into one is left out. */
function whole(s: string): string[] {
  if (IS_DONE.test(s)) return [`It's ${lowerFirst(s)}.`];
  if (saysDid(s)) return I_DID_WITH.test(s) || !new RegExp(`^\\S+ ${LINKING}`, "i").test(s) ? [`I ${lowerFirst(s)}.`] : [];
  if (saysDoes(s)) return [`It ${lowerFirst(s)}.`];
  if (/^\d[\d.,k+]* (?:\p{Ll}+ )?(?:stars|downloads|users|installs|visitors|customers|sign-?ups)\b/u.test(s)) return [`It got ${s}.`];
  return /^(?:I|We|It|This|My) /.test(s) || THIS_DOES.test(s) ? [`${s}.`] : [];
}

/** A few sentences for a letter: "ShopEase, an online shop for students. I added card payments. It uses React." */
export function aboutProject(p: Project): string {
  const what = whatItIs(p);
  const rest = sentences(p.description).filter((s) => s !== what?.from).flatMap(whole).slice(0, 2);
  const name = !what ? `${p.name}.` : what.how === "is" ? `${p.name}, ${what.text}.` : what.how === "does" ? `${p.name}. It ${what.text}.` : `${p.name} (${what.text}).`;
  const said = [name.slice(p.name.length), ...rest].join(" ");
  const others = unsaid(p.technologies, said);
  const tools = others.length ? `It ${others.length < p.technologies.length ? "also " : ""}uses ${list(others.slice(0, 4))}.` : "";
  return [name, ...rest, tools].filter(Boolean).join(" ");
}
