/** Skills by their usual name, with the other ways to write the same thing (lowercase). */
export const SKILL_ALIASES: Record<string, string[]> = {
  JavaScript: ["javascript", "js", "es6", "ecmascript"],
  TypeScript: ["typescript", "ts"],
  Python: ["python", "python3"],
  Java: ["java"],
  Go: ["golang", "go lang"],
  Rust: ["rust", "rustlang"],
  "C++": ["c++", "cpp"],
  "C#": ["c#", "csharp"],
  Ruby: ["ruby"],
  PHP: ["php"],
  Kotlin: ["kotlin"],
  Swift: ["swift"],
  Dart: ["dart"],
  SQL: ["sql"],
  React: ["react", "react.js", "reactjs", "react js"],
  "Next.js": ["next.js", "nextjs", "next js"],
  "Vue.js": ["vue", "vue.js", "vuejs", "vue js"],
  Nuxt: ["nuxt", "nuxt.js"],
  Angular: ["angular", "angularjs"],
  Svelte: ["svelte"],
  Redux: ["redux"],
  "Tailwind CSS": ["tailwind", "tailwindcss", "tailwind css"],
  HTML: ["html", "html5"],
  CSS: ["css", "css3"],
  "Node.js": ["node", "node.js", "nodejs", "node js"],
  Express: ["express", "express.js", "expressjs", "express js"],
  NestJS: ["nestjs", "nest.js"],
  Fastify: ["fastify"],
  Django: ["django"],
  Flask: ["flask"],
  FastAPI: ["fastapi"],
  Spring: ["spring"],
  Rails: ["rails", "ruby on rails"],
  GraphQL: ["graphql"],
  REST: ["rest", "rest api", "rest apis", "restful", "restful api", "restful apis"],
  gRPC: ["grpc"],
  PostgreSQL: ["postgres", "postgresql", "psql"],
  MySQL: ["mysql"],
  MongoDB: ["mongodb", "mongo"],
  Redis: ["redis"],
  SQLite: ["sqlite"],
  Prisma: ["prisma"],
  Drizzle: ["drizzle", "drizzle orm"],
  Elasticsearch: ["elasticsearch", "elastic search"],
  OpenSearch: ["opensearch"],
  Kafka: ["kafka"],
  RabbitMQ: ["rabbitmq"],
  Docker: ["docker"],
  Containers: ["containers", "containerization", "containerisation", "containerized", "containerised"],
  Kubernetes: ["kubernetes", "k8s"],
  AWS: ["aws", "amazon web services"],
  GCP: ["gcp", "google cloud", "google cloud platform"],
  Azure: ["azure"],
  Vercel: ["vercel"],
  Terraform: ["terraform"],
  "CI/CD": ["ci/cd"],
  Linux: ["linux"],
  Git: ["git"],
  "Machine Learning": ["machine learning", "ml"],
  "Deep Learning": ["deep learning"],
  PyTorch: ["pytorch", "torch"],
  TensorFlow: ["tensorflow"],
  Keras: ["keras"],
  "scikit-learn": ["scikit-learn", "sklearn"],
  LLMs: ["llm", "llms", "large language model", "large language models"],
  LangChain: ["langchain"],
  LlamaIndex: ["llamaindex"],
  RAG: ["rag", "retrieval augmented generation"],
  "Vector databases": ["vector database", "vector databases"],
  NLP: ["nlp", "natural language processing"],
  "Computer Vision": ["computer vision"],
  Pandas: ["pandas"],
  NumPy: ["numpy"],
  Spark: ["spark"],
  Airflow: ["airflow"],
  "React Native": ["react native", "react-native"],
  Flutter: ["flutter"],
  Android: ["android"],
  iOS: ["ios"],
  Figma: ["figma"],
  Jest: ["jest"],
  Vitest: ["vitest"],
  Mocha: ["mocha"],
  Playwright: ["playwright"],
  Cypress: ["cypress"],
  Selenium: ["selenium"],
  WebSockets: ["websocket", "websockets"],
  Microservices: ["microservices", "microservice"],
  "System Design": ["system design"],
  "Data Structures": ["data structures", "dsa"],
  Solidity: ["solidity"],
  Web3: ["web3"],
};

/**
 * Tools that count when a job asks for the general skill, but keep their own name: whoever lists Jenkins
 * knows CI/CD, and their resume still says Jenkins. Two rivals (Selenium, Playwright) never go here.
 */
const TOOLS_OF: Record<string, Record<string, string[]>> = {
  "C#": { ".NET": [".net", "dotnet"] },
  Svelte: { SvelteKit: ["sveltekit"] },
  CSS: { Sass: ["sass", "scss"] },
  Spring: { "Spring Boot": ["spring boot", "springboot"] },
  GraphQL: { Apollo: ["apollo", "apollo client", "apollo server"] },
  MongoDB: { Mongoose: ["mongoose"] },
  AWS: { EC2: ["ec2"], S3: ["s3"], "AWS Lambda": ["lambda", "aws lambda"] },
  "CI/CD": { "GitHub Actions": ["github actions", "github action"], Jenkins: ["jenkins"], CircleCI: ["circleci"] },
  Linux: { Bash: ["bash"], "Shell scripting": ["shell scripting"] },
  Git: { GitHub: ["github"], GitLab: ["gitlab"] },
  "Deep Learning": { "Neural networks": ["neural networks"] },
  LLMs: { GPT: ["gpt"], Claude: ["claude"], OpenAI: ["openai"], Anthropic: ["anthropic"] },
  "Vector databases": { Pinecone: ["pinecone"], pgvector: ["pgvector"] },
  "Computer Vision": { OpenCV: ["opencv"] },
  Spark: { PySpark: ["pyspark"] },
  WebSockets: { "Socket.io": ["socket.io"] },
  "System Design": { "Distributed systems": ["distributed systems"] },
  "Data Structures": { Algorithms: ["algorithms"] },
  Web3: { Ethereum: ["ethereum"] },
};

/** Every way to write a skill: the skill to compare by, and the name to show. */
const SPELLINGS: { text: string; skill: string; name: string }[] = [
  ...Object.entries(SKILL_ALIASES).flatMap(([skill, others]) => [...new Set([skill.toLowerCase(), ...others])].map((text) => ({ text, skill, name: skill }))),
  ...Object.entries(TOOLS_OF).flatMap(([skill, tools]) => Object.entries(tools).flatMap(([name, others]) => [...new Set([name.toLowerCase(), ...others])].map((text) => ({ text, skill, name })))),
];
const spelling = new Map(SPELLINGS.map((s) => [s.text, s]));
/** "React JS", "type script" and "Mongo DB" are the usual names with a space in them. */
const lookUp = (raw: string) => {
  const key = raw.trim().toLowerCase();
  return spelling.get(key) ?? spelling.get(key.replace(/[\s-]+/g, ""));
};
const unique = (raw: string[], name: (s: string) => string) => [...new Set(raw.filter((s) => s?.trim()).map(name))];

/** The skill to compare by: "Jenkins" counts as CI/CD. To show somebody's skills, use `skillName`. */
export const normalizeSkill = (raw: string): string => lookUp(raw)?.skill ?? raw.trim();
export const normalizeSkills = (raw: string[]): string[] => unique(raw, normalizeSkill);

/** The usual name of what somebody wrote: "reactjs" is React, and Jenkins stays Jenkins. */
export const skillName = (raw: string): string => lookUp(raw)?.name ?? raw.trim();
export const skillNames = (raw: string[]): string[] => unique(raw, skillName);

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
  /** `before` only counts for the word in small letters: "moved it to React" is about the library. */
  small?: true;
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
    small: true,
    after: /^ (?:to|quickly|fast|swiftly|rapidly|accordingly|appropriately|when|as|well|calmly|proactively|immediately|in real|under)\b/,
  },
  rails: { before: /\b(?:payments?|fiat|crypto|card|fx|banking|money|financial|settlement|stablecoins?|guard)[ -]$/i },
  express: { before: /\bamerican $/i },
  spring: { after: new RegExp(`^${NOT_A_SKILL_BEFORE.spring}\\b`, "i") },
  spark: { after: /^ (?:hire|joy|interest|curiosity|ideas|conversations?)\b/i },
  rag: { after: /^ (?:status|ratings?|reports?)\b/i },
  dsa: { elsewhere: /digital services act|online safety|\bgdpr\b|\bai act\b/i },
  containers: { near: /\b(?:docker|kubernetes|k8s|orchestrat\w*|cloud|linux|micro-?services?|deploy\w*|infrastructure|virtual machines?|vms?|serverless|devops)\b/i },
  apollo: { near: /\b(?:graphql|client|server|federation)\b/i },
  openai: { near: LLM_WORK },
  anthropic: { near: LLM_WORK },
  claude: { near: LLM_WORK },
};

interface Alias {
  text: string;
  skill: string;
  name: string;
  /** The only spellings that count outside a list. */
  spelled?: string[];
}
/** Every alias, by the word it starts with. */
const byFirstWord: Map<string, Alias[]> = (() => {
  const m = new Map<string, Alias[]>();
  for (const { text, skill, name } of SPELLINGS) {
    const spelled = (CASE_SENSITIVE[skill] ?? []).filter((e) => e.toLowerCase() === text);
    if (text.length <= 2 && !spelled.length) continue;
    const first = text.match(/^\.?[a-z0-9+#]+/)![0];
    m.set(first, [...(m.get(first) ?? []), { text, skill, name, ...(spelled.length ? { spelled } : {}) }]);
  }
  return m;
})();

/** "python, react and node": a word that stands next to another skill in a list. */
function inList(lower: string, start: number, end: number): boolean {
  const words = [lower.slice(Math.max(0, start - 30), start).match(/([a-z0-9+#.]+)\s*[,/|&+•·]\s*(?:(?:and|or) )?$/)?.[1], lower.slice(end, end + 30).match(/^\s*[,/|&+•·]\s*(?:(?:and|or) )?([a-z0-9+#.]+)/)?.[1]];
  return words.some((w) => w && spelling.has(w.replace(/\.$/, ""))) || lower.trim() === lower.slice(start, end);
}

/** Every skill a text mentions, in the order they come up: the first time, or `every` time. */
function mentioned(text: string, company?: string | null, every = false): (Alias & { start: number; end: number })[] {
  const found: (Alias & { start: number; end: number })[] = [];
  const seen = new Set<string>();
  const lower = text.replace(/[A-Z]+/g, (m) => m.toLowerCase()); // same length as the text, whatever the script
  const own = company?.toLowerCase().trim();
  for (const m of lower.matchAll(/[a-z0-9+#.]+/g)) {
    const options = byFirstWord.get(m[0].match(/^\.?[a-z0-9+#]+/)?.[0] ?? "");
    if (!options) continue;
    const start = m.index;
    for (const a of options) {
      const end = start + a.text.length;
      if ((seen.has(a.text) && !every) || a.text === own || !lower.startsWith(a.text, start) || /[a-z0-9+#]/.test(lower[end] ?? "") || LINK.test(lower.slice(end, end + 6))) continue;
      const listed = inList(lower, start, end);
      if (a.spelled && !a.spelled.includes(text.slice(start, end)) && !listed) continue;
      const doubt = DOUBTS[a.text];
      if (doubt && !(listed && doubt.near)) {
        const before = text.slice(Math.max(0, start - 60), start);
        const after = text.slice(end, end + 60);
        if ((doubt.before?.test(before) && !(doubt.small && /^\p{Lu}/u.test(text.slice(start)))) || doubt.after?.test(after) || doubt.elsewhere?.test(text) || (doubt.near && !doubt.near.test(`${before} ${after}`))) continue;
      }
      seen.add(a.text);
      found.push({ ...a, start, end });
    }
  }
  return found;
}

/**
 * Skills mentioned in free text, to compare by. In a company's own posting its name isn't a skill:
 * "GitLab is…" doesn't ask for Git.
 */
export const extractSkills = (text: string, company?: string | null): string[] => [...new Set(mentioned(text, company).map((a) => a.skill))];

/** "Spring Boot", without the Spring in it. */
const longest = <T extends { start: number; end: number }>(all: T[]): T[] => all.filter((a) => !all.some((b) => b.start <= a.start && b.end >= a.end && b.end - b.start > a.end - a.start));

/** The same under the names the text uses: "Spring Boot" and "GitHub Actions", not Spring, Git and CI/CD. */
export const skillsNamed = (text: string, company?: string | null): string[] => [...new Set(longest(mentioned(text, company)).map((a) => a.name))];

/** Every place where a text names a skill. */
export const skillsAt = (text: string): { name: string; start: number; end: number }[] => longest(mentioned(text, null, true)).map(({ name, start, end }) => ({ name, start, end }));

/** A tag or list entry as a skill we know, else null. */
export const knownSkill = (raw: string): string | null => lookUp(raw)?.skill ?? null;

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
  PyTorch: ["TensorFlow", "Keras", "Deep Learning", "Python"],
  TensorFlow: ["Keras", "PyTorch", "Deep Learning", "Python"],
  Keras: ["TensorFlow", "PyTorch", "Deep Learning"],
  Pandas: ["NumPy"],
  NumPy: ["Pandas"],
  LLMs: ["RAG", "LangChain", "LlamaIndex", "NLP"],
  RAG: ["LLMs", "LangChain", "LlamaIndex", "Vector databases"],
  LangChain: ["LlamaIndex", "LLMs"],
  LlamaIndex: ["LangChain", "LLMs"],
  "Vector databases": ["RAG"],
  Elasticsearch: ["OpenSearch"],
  OpenSearch: ["Elasticsearch"],
  Jest: ["Vitest", "Mocha"],
  Vitest: ["Jest", "Mocha"],
  Mocha: ["Jest", "Vitest"],
  Playwright: ["Cypress", "Selenium"],
  Cypress: ["Playwright", "Selenium"],
  Selenium: ["Playwright", "Cypress"],
  Solidity: ["Web3"],
  Web3: ["Solidity"],
  "Vue.js": ["React", "Nuxt"],
  Docker: ["Kubernetes", "Containers"],
  Kubernetes: ["Docker"],
  Containers: ["Docker", "Kubernetes"],
  AWS: ["GCP", "Azure"],
  "React Native": ["React", "Flutter"],
  Flutter: ["React Native", "Dart"],
};
