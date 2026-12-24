/**
 * Canonical skill dictionary. Keys are canonical names; values are aliases
 * (lowercase) that should map to the canonical name.
 */
export const SKILL_ALIASES: Record<string, string[]> = {
  JavaScript: ["javascript", "js", "es6", "ecmascript"],
  TypeScript: ["typescript", "ts"],
  Python: ["python", "python3"],
  Java: ["java"],
  Go: ["golang", "go lang"],
  Rust: ["rust", "rustlang"],
  "C++": ["c++", "cpp"],
  "C#": ["c#", "csharp", ".net", "dotnet"],
  Ruby: ["ruby"],
  PHP: ["php"],
  Kotlin: ["kotlin"],
  Swift: ["swift"],
  Dart: ["dart"],
  SQL: ["sql"],
  React: ["react", "react.js", "reactjs"],
  "Next.js": ["next.js", "nextjs", "next js"],
  "Vue.js": ["vue", "vue.js", "vuejs"],
  Nuxt: ["nuxt", "nuxt.js"],
  Angular: ["angular", "angularjs"],
  Svelte: ["svelte", "sveltekit"],
  Redux: ["redux"],
  "Tailwind CSS": ["tailwind", "tailwindcss", "tailwind css"],
  HTML: ["html", "html5"],
  CSS: ["css", "css3", "scss", "sass"],
  "Node.js": ["node", "node.js", "nodejs"],
  Express: ["express", "express.js", "expressjs"],
  NestJS: ["nestjs", "nest.js"],
  Fastify: ["fastify"],
  Django: ["django"],
  Flask: ["flask"],
  FastAPI: ["fastapi"],
  Spring: ["spring", "spring boot", "springboot"],
  Rails: ["rails", "ruby on rails"],
  GraphQL: ["graphql", "apollo", "apollo client", "apollo server"],
  REST: ["rest", "rest api", "restful"],
  gRPC: ["grpc"],
  PostgreSQL: ["postgres", "postgresql", "psql"],
  MySQL: ["mysql"],
  MongoDB: ["mongodb", "mongo", "mongoose"],
  Redis: ["redis"],
  SQLite: ["sqlite"],
  Prisma: ["prisma"],
  Drizzle: ["drizzle", "drizzle orm"],
  Elasticsearch: ["elasticsearch", "elastic search", "opensearch"],
  Kafka: ["kafka"],
  RabbitMQ: ["rabbitmq"],
  Docker: ["docker", "containers"],
  Kubernetes: ["kubernetes", "k8s"],
  AWS: ["aws", "amazon web services", "ec2", "s3", "lambda"],
  GCP: ["gcp", "google cloud"],
  Azure: ["azure"],
  Vercel: ["vercel"],
  Terraform: ["terraform"],
  "CI/CD": ["ci/cd", "github actions", "jenkins", "circleci"],
  Linux: ["linux", "bash", "shell scripting"],
  Git: ["git", "github", "gitlab"],
  "Machine Learning": ["machine learning", "ml"],
  "Deep Learning": ["deep learning", "neural networks"],
  PyTorch: ["pytorch", "torch"],
  TensorFlow: ["tensorflow", "keras"],
  "scikit-learn": ["scikit-learn", "sklearn"],
  LLMs: ["llm", "llms", "large language model", "large language models", "gpt", "claude", "openai", "anthropic"],
  LangChain: ["langchain", "llamaindex"],
  RAG: ["rag", "retrieval augmented generation", "vector database", "pinecone", "pgvector"],
  NLP: ["nlp", "natural language processing"],
  "Computer Vision": ["computer vision", "opencv"],
  Pandas: ["pandas", "numpy"],
  Spark: ["spark", "pyspark"],
  Airflow: ["airflow"],
  "React Native": ["react native", "react-native"],
  Flutter: ["flutter"],
  Android: ["android"],
  iOS: ["ios"],
  Figma: ["figma"],
  Jest: ["jest", "vitest", "mocha"],
  Playwright: ["playwright", "cypress", "selenium"],
  WebSockets: ["websocket", "websockets", "socket.io"],
  Microservices: ["microservices", "microservice"],
  "System Design": ["system design", "distributed systems"],
  "Data Structures": ["data structures", "algorithms", "dsa"],
  Solidity: ["solidity", "web3", "ethereum"],
};

const aliasIndex: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
    m.set(canonical.toLowerCase(), canonical);
    for (const a of aliases) m.set(a, canonical);
  }
  return m;
})();

export function normalizeSkill(raw: string): string {
  const key = raw.trim().toLowerCase();
  return aliasIndex.get(key) ?? raw.trim();
}

export function normalizeSkills(raw: string[]): string[] {
  const out = new Set<string>();
  for (const s of raw) {
    if (!s || !s.trim()) continue;
    out.add(normalizeSkill(s));
  }
  return [...out];
}

/**
 * Skills that are ordinary English words or very short. Inside free text they only count when written in
 * their usual technical casing (e.g. "Go", "Rust", "REST", "Node") or in a list of skills, never in
 * lowercase prose ("go to", "rest of").
 */
const CASE_SENSITIVE: Record<string, string[]> = {
  Go: ["Go"],
  Rust: ["Rust"],
  Swift: ["Swift"],
  Dart: ["Dart"],
  Spark: ["Spark"],
  Flask: ["Flask"],
  Spring: ["Spring"],
  Rails: ["Rails", "RAILS"],
  Express: ["Express"],
  "Node.js": ["Node"],
  REST: ["REST"],
  RAG: ["RAG"],
  iOS: ["iOS"],
  "Machine Learning": ["ML"],
  JavaScript: ["JS"],
  TypeScript: ["TS"],
  Redux: ["Redux"],
};

/** Words that often mean something else, by what stands around them. */
interface Doubt {
  before?: RegExp;
  after?: RegExp;
  /** Said anywhere in the text, it settles that the word means something else there. */
  elsewhere?: RegExp;
  /** Counts only with this close by. */
  near?: RegExp;
}
/** What follows when the word isn't the skill: "go to market", "spring semester". */
export const NOT_A_SKILL_BEFORE: Record<string, string> = {
  go: "[- ](?:to|live|getters?|forward|beyond|above|deep(?:er)?|further|ahead|fast|far|big|home|back|out|through|after|long|global|the)",
  spring: " (?:['’]?\\d{2,4}|semester|intern\\w*|co-?op|batch|cohort|break|season|class|term|quarter)",
};
/** "github.com/acme" is a link, not a skill. */
const LINK = /^\.(?:com|io|org|dev|ai|net|co|app)\b/i;
const LLM_WORK = /\b(?:apis?|sdks?|models?|llms?|gpt|prompt\w*|agents?|chat ?bots?|embeddings?|fine[- ]?tun\w*|langchain|integrat\w+)\b/i;
const DOUBTS: Record<string, Doubt> = {
  go: { after: new RegExp(`^${NOT_A_SKILL_BEFORE.go}\\b`, "i") },
  react: {
    before: /\b(?:to|you|we|they|can|will|must|should|would|how|quickly) $/,
    after: /^ (?:to|quickly|fast|swiftly|rapidly|accordingly|appropriately|when|as|well|calmly|proactively|immediately|in real|under)\b/,
  },
  rails: { before: /\b(?:payments?|fiat|crypto|card|fx|banking|money|financial|settlement|stablecoins?|guard)[ -]$/i },
  express: { before: /\bamerican $/i },
  spring: { after: new RegExp(`^${NOT_A_SKILL_BEFORE.spring}\\b`, "i") },
  spark: { after: /^ (?:hire|joy|interest|curiosity|ideas|conversations?)\b/i },
  rag: { after: /^ (?:status|ratings?|reports?)\b/i },
  dsa: { elsewhere: /digital services act|online safety|\bgdpr\b|\bai act\b/i },
  apollo: { near: /\b(?:graphql|client|server|federation)\b/i },
  openai: { near: LLM_WORK },
  anthropic: { near: LLM_WORK },
  claude: { near: LLM_WORK },
};

interface Alias {
  text: string;
  skill: string;
  /** The only spellings that count outside a list. */
  spelled?: string[];
}
/** Every alias, by the word it starts with. */
const byFirstWord: Map<string, Alias[]> = (() => {
  const m = new Map<string, Alias[]>();
  for (const [skill, aliases] of Object.entries(SKILL_ALIASES)) {
    const exact = CASE_SENSITIVE[skill] ?? [];
    for (const text of new Set([skill.toLowerCase(), ...aliases])) {
      const spelled = exact.filter((e) => e.toLowerCase() === text);
      if (text.length <= 2 && !spelled.length) continue;
      const first = text.match(/^\.?[a-z0-9+#]+/)![0];
      m.set(first, [...(m.get(first) ?? []), { text, skill, ...(spelled.length ? { spelled } : {}) }]);
    }
  }
  return m;
})();

/** "python, react and node": a word that stands next to another skill in a list. */
function inList(lower: string, start: number, end: number): boolean {
  const words = [lower.slice(Math.max(0, start - 30), start).match(/([a-z0-9+#.]+)\s*[,/|&+•·]\s*(?:(?:and|or) )?$/)?.[1], lower.slice(end, end + 30).match(/^\s*[,/|&+•·]\s*(?:(?:and|or) )?([a-z0-9+#.]+)/)?.[1]];
  return words.some((w) => w && aliasIndex.has(w.replace(/\.$/, ""))) || lower.trim() === lower.slice(start, end);
}

/**
 * Skills mentioned in free text, in the order they come up. In a company's own posting its name isn't a
 * skill: "GitLab is…" doesn't ask for Git.
 */
export function extractSkills(text: string, company?: string | null): string[] {
  const found = new Set<string>();
  const lower = text.replace(/[A-Z]+/g, (m) => m.toLowerCase()); // same length as the text, whatever the script
  const own = company?.toLowerCase().trim();
  for (const m of lower.matchAll(/[a-z0-9+#.]+/g)) {
    const options = byFirstWord.get(m[0].match(/^\.?[a-z0-9+#]+/)?.[0] ?? "");
    if (!options) continue;
    const start = m.index;
    for (const a of options) {
      const end = start + a.text.length;
      if (found.has(a.skill) || a.text === own || !lower.startsWith(a.text, start) || /[a-z0-9+#]/.test(lower[end] ?? "") || LINK.test(lower.slice(end, end + 6))) continue;
      const listed = inList(lower, start, end);
      if (a.spelled && !a.spelled.includes(text.slice(start, end)) && !listed) continue;
      const doubt = DOUBTS[a.text];
      if (doubt && !(listed && doubt.near)) {
        const before = text.slice(Math.max(0, start - 60), start);
        const after = text.slice(end, end + 60);
        if (doubt.before?.test(before) || doubt.after?.test(after) || doubt.elsewhere?.test(text) || (doubt.near && !doubt.near.test(`${before} ${after}`))) continue;
      }
      found.add(a.skill);
    }
  }
  return [...found];
}

/** A tag or list entry as a skill we know, else null. */
export const knownSkill = (raw: string): string | null => aliasIndex.get(raw.trim().toLowerCase()) ?? null;

/** Skills that imply related skills, used for partial credit in matching. */
export const RELATED_SKILLS: Record<string, string[]> = {
  "Next.js": ["React", "TypeScript", "JavaScript"],
  React: ["JavaScript", "Next.js"],
  TypeScript: ["JavaScript"],
  "Node.js": ["JavaScript", "Express", "TypeScript"],
  Express: ["Node.js"],
  NestJS: ["Node.js", "TypeScript"],
  PostgreSQL: ["SQL", "MySQL"],
  MySQL: ["SQL", "PostgreSQL"],
  PyTorch: ["TensorFlow", "Deep Learning", "Python"],
  TensorFlow: ["PyTorch", "Deep Learning", "Python"],
  LLMs: ["RAG", "LangChain", "NLP"],
  RAG: ["LLMs", "LangChain"],
  "Vue.js": ["React", "Nuxt"],
  Docker: ["Kubernetes"],
  Kubernetes: ["Docker"],
  AWS: ["GCP", "Azure"],
  "React Native": ["React", "Flutter"],
  Flutter: ["React Native", "Dart"],
};
