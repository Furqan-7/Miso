import { describe, expect, it } from "vitest";
import { checkFacts, extractSkills, normalizeSkill, parseResumeText, sectionOf, skillName, skillNames, skillsNamed, tailorResume, templateCoverLetter, templateEmail, type EmailContext, type Project } from "../src/index";
import { datesIn, monthOf } from "../src/resumeLines";
import { aboutProject, iBuilt } from "../src/projectWords";

describe("skills under their own names", () => {
  it("knows other ways to write a skill", () => {
    for (const [raw, name] of [["reactjs", "React"], ["React JS", "React"], ["Node js", "Node.js"], ["Mongo DB", "MongoDB"], ["My SQL", "MySQL"], ["type script", "TypeScript"], ["Google Cloud Platform", "GCP"], ["REST APIs", "REST"]]) expect(skillName(raw), raw).toBe(name);
  });
  it("keeps the word somebody used, and compares by the general one", () => {
    for (const [name, skill] of [["Jenkins", "CI/CD"], ["GitHub Actions", "CI/CD"], ["Spring Boot", "Spring"], ["OpenCV", "Computer Vision"], ["Socket.io", "WebSockets"], ["Bash", "Linux"], ["S3", "AWS"], ["Sass", "CSS"], [".NET", "C#"]]) {
      expect(skillName(name.toLowerCase()), name).toBe(name);
      expect(normalizeSkill(name), name).toBe(skill);
    }
    expect(skillNames(["jenkins", "Jenkins", "reactjs", "React", "Raspberry Pi"])).toEqual(["Jenkins", "React", "Raspberry Pi"]);
  });
  it("never turns one tool into its rival", () => {
    for (const s of ["Selenium", "Cypress", "Vitest", "Mocha", "NumPy", "Keras", "LlamaIndex", "OpenSearch", "Web3"]) {
      expect(normalizeSkill(s), s).toBe(s);
      expect(extractSkills(`We use ${s} here.`), s).toEqual([s]);
    }
  });
  it("names what a text says, and matches by what it means", () => {
    const text = "APIs in Spring Boot, tests in GitHub Actions and chat over Socket.io";
    expect(skillsNamed(text)).toEqual(["Spring Boot", "GitHub Actions", "Socket.io"]);
    expect(extractSkills(text)).toEqual(expect.arrayContaining(["Spring", "CI/CD", "WebSockets"]));
  });
  it("tells the library from the verb", () => {
    expect(extractSkills("Moved the invoice screens to React and TypeScript")).toEqual(["React", "TypeScript"]);
    expect(extractSkills("You will react to alerts at night")).toEqual([]);
  });
  it("counts containers as a skill only in software", () => {
    expect(extractSkills("Deploy containers to the cloud")).toContain("Containers");
    expect(extractSkills("Unload containers at the port")).toEqual([]);
  });

  const sender: EmailContext["sender"] = { name: "Asha Verma", skills: ["Jenkins", "Java"], projects: [], links: {}, experienceLevel: "experienced" };
  const ctx: EmailContext = { sender, recipient: { name: "Riya Sen" }, company: { name: "PayNest" }, tone: "casual" };
  const problems = (body: string) => checkFacts(body, ctx).filter((c) => c.status === "not_found").length;
  it("lets somebody with Jenkins speak of CI/CD, but not of GitHub Actions", () => {
    expect(problems("Hi Riya,\n\nI work with CI/CD.\n\nAsha")).toBe(0);
    expect(problems("Hi Riya,\n\nI work with Jenkins.\n\nAsha")).toBe(0);
    expect(problems("Hi Riya,\n\nI work with GitHub Actions.\n\nAsha")).toBe(1);
  });
  it("looks at every place where a tool is named", () => {
    const uses = { ...ctx, company: { name: "PayNest", techStack: ["Kubernetes"] } };
    const said = (body: string) => checkFacts(body, uses).flatMap((c) => c.problems);
    expect(said("Hi Riya,\n\nYour team runs Kubernetes.\n\nAsha")).toEqual([]);
    expect(said("Hi Riya,\n\nYour team runs Kubernetes, and I have run Kubernetes for years.\n\nAsha")).toContain("Kubernetes isn't in your resume");
    expect(said("Hi Riya,\n\nI run k8s every day.\n\nAsha")).toContain("Kubernetes isn't in your resume");
  });
  it("wants an employer to be in the resume as an employer", () => {
    const worked: EmailContext["sender"] = {
      ...sender, skills: ["Stripe", "React"], projects: [{ name: "Zomato Clone", description: "Food ordering with maps", technologies: ["React"] }],
      experience: [{ company: "Razorpay", title: "Software Intern", description: "Built dashboards" }], headline: "Developer, ex-Freshworks",
    };
    const said = (s: string) => checkFacts(`Hi Riya,\n\n${s}\n\nAsha`, { ...ctx, sender: worked }).flatMap((c) => c.problems).filter((p) => /working at/.test(p));
    for (const ok of ["I interned at Razorpay.", "I worked at Freshworks.", "I work with React.", "I worked with Stripe."]) expect(said(ok), ok).toEqual([]);
    expect(said("I worked at Zomato.")).toEqual(["Your resume doesn't mention working at Zomato"]);
    expect(said("I worked at Stripe.")).toEqual(["Your resume doesn't mention working at Stripe"]);
    expect(said("I interned with Swiggy.")).toEqual(["Your resume doesn't mention working at Swiggy"]);
  });
  it("puts a matching tool first in a tailored resume, under its own name", () => {
    const r = tailorResume({ name: "Asha Verma", links: {}, skills: ["Java", "Spring Boot", "Jenkins"], projects: [], experience: [], education: [] }, { title: "Platform Engineer", company: "PayNest", description: "We run CI/CD and Terraform for everything" });
    expect(r.skills).toEqual(["Jenkins", "Java", "Spring Boot"]);
    expect(r.missing).toEqual(["Terraform"]);
  });
});

describe("headings", () => {
  it("finds the section under the many names it goes by", () => {
    const names = {
      summary: ["SUMMARY", "Career Objective", "About Me", "Professional Summary:"],
      skills: ["TECHNICAL SKILLS & TOOLS", "Core Competencies", "Skills Summary", "Programming Languages", "Tech Stack", "S K I L L S"],
      experience: ["WORK EXPERIENCE", "Professional Experience", "Employment History", "Internships", "E X P E R I E N C E", "Research Experience", "Career History"],
      projects: ["ACADEMIC PROJECTS", "Selected Projects", "Personal Projects", "Project Experience", "PROJECTS UNDERTAKEN"],
      education: ["EDUCATION", "Academic Qualifications", "Educational Background", "E D U C AT I O N"],
      other: ["Interests", "References", "POSITIONS OF RESPONSIBILITY", "Open Source Contributions", "ACHIEVEMENTS & CERTIFICATIONS", "Languages", "Declaration", "Extra-curricular Activities", "Soft Skills", "Personal Details", "Honors-Awards"],
    };
    for (const [section, list] of Object.entries(names)) for (const h of list) expect(sectionOf(h), h).toBe(section);
  });
  it("doesn't take other lines for headings", () => {
    for (const l of ["Skills: React, Node.js", "Programming Languages : C, Java", "Software Engineering Intern", "Web Development Internship", "Rohan Kulkarni", "Project Atlas", "Razorpay", "2021 - 2025", "Volunteered at a school", "Experience with React"]) expect(sectionOf(l), l).toBeNull();
  });
});

describe("dates on a resume", () => {
  it("reads the common ways to write them", () => {
    const cases: [string, string, string][] = [
      ["Jan 2023 - Present", "Jan 2023", "Present"], ["May – July 2024", "May 2024", "July 2024"], ["06/2021 – till date", "06/2021", "Present"],
      ["2021–25", "2021", "2025"], ["Jan '24 to Mar '24", "Jan '24", "Mar '24"], ["January 2023 - Present (2 years 4 months)", "January 2023", "Present"], ["Since March 2022", "March 2022", "Present"],
    ];
    for (const [line, start, end] of cases) expect(datesIn(line), line).toMatchObject({ start, end });
  });
  it("leaves grades, versions and phone numbers alone", () => {
    for (const line of ["CGPA: 8.94/10", "Python 3.11", "+91 98200 12345", "20-25 engineers"]) expect(datesIn(line).start, line).toBeUndefined();
    expect(datesIn("CGPA: 8.94/10\tAug. 2021 – May 2025")).toMatchObject({ start: "Aug. 2021", end: "May 2025" });
  });
  it("counts months", () => {
    expect(monthOf("Mar 2024")! - monthOf("12/2023")!).toBe(3);
    expect(monthOf("Jan '24")).toBe(monthOf("January 2024"));
    expect(monthOf("someday")).toBe(new Date().getFullYear() * 12 + new Date().getMonth());
  });
});

// All people, companies' facts and links here are made up. Tabs are wide gaps, as they come out of a PDF
describe("reading a resume", () => {
  it("reads the common LaTeX template", () => {
    const r = parseResumeText(`Rohan Kulkarni
+91 98200 12345 | rohan.k@example.com | linkedin.com/in/rohan-kulkarni | github.com/rohank-dev
Education
Pune Institute of Computer Technology\tPune, India
Bachelor of Engineering in Computer Engineering, CGPA: 8.94/10\tAug. 2021 – May 2025
Experience
Undergraduate Research Assistant\tJune 2024 – Present
Pune Institute of Computer Technology\tPune, India
• Developed a REST API using FastAPI to store data from learning management systems
Software Development Engineer Intern\tJan 2024 – May 2024
Meesho\tBengaluru, India
• Cut the p95 latency of the catalogue service from 420 ms to 180 ms with Redis caching
• Wrote integration tests in Go for 12 endpoints
Projects
GitLens Lite | Python, Flask, React, PostgreSQL, Docker\tJune 2023 – Present
• Developed a full-stack web application with Flask serving a REST API and React as the frontend
• Visualised GitHub data to show collaboration
Rate Limiter | Go, Redis\tJan 2023 – Mar 2023
• Built a distributed rate limiter that handles 20k requests per second on one node
Technical Skills
Languages: Java, Python, C/C++, SQL (Postgres), HTML/CSS
Developer Tools: Git, Docker, TravisCI, Google Cloud Platform`);
    expect(r).toMatchObject({ name: "Rohan Kulkarni", email: "rohan.k@example.com", phone: "+91 98200 12345", yearsExperience: 0 });
    expect(r.links).toEqual({ github: "https://github.com/rohank-dev", linkedin: "https://linkedin.com/in/rohan-kulkarni", portfolio: undefined });
    expect(r.education).toEqual([{ institution: "Pune Institute of Computer Technology", degree: "Bachelor of Engineering", field: "Computer Engineering", start: "Aug. 2021", end: "May 2025", grade: "CGPA: 8.94/10" }]);
    expect(r.experience.map((e) => [e.title, e.company, e.start, e.end])).toEqual([
      ["Undergraduate Research Assistant", "Pune Institute of Computer Technology", "June 2024", "Present"],
      ["Software Development Engineer Intern", "Meesho", "Jan 2024", "May 2024"],
    ]);
    expect(r.experience[1].description).toBe("Cut the p95 latency of the catalogue service from 420 ms to 180 ms with Redis caching. Wrote integration tests in Go for 12 endpoints.");
    expect(r.projects.map((p) => [p.name, p.technologies])).toEqual([["GitLens Lite", ["Python", "Flask", "React", "PostgreSQL", "Docker", "REST"]], ["Rate Limiter", ["Go", "Redis"]]]);
    expect(r.skills.slice(0, 11)).toEqual(["Java", "Python", "C", "C++", "SQL", "PostgreSQL", "HTML", "CSS", "Git", "Docker", "TravisCI"]);
    expect(r.skills).not.toContain("GitHub");
  });

  it("reads a Word resume with a table, numbered projects and labels", () => {
    const r = parseResumeText(`PRIYANKA NAIR
Email: priyanka.nair@example.com
Mobile: 9876501234
CAREER OBJECTIVE
To work in a team that lets me grow.
ACADEMIC QUALIFICATIONS
Degree\tInstitution\tYear\tPercentage
B.Tech (CSE)\tCollege of Engineering, Trivandrum\t2024\t82%
Class XII\tKendriya Vidyalaya, Pattom\t2020\t94%
TECHNICAL SKILLS
Programming Languages : C, Java, Python
Web Technologies : HTML, CSS, React JS
ACADEMIC PROJECTS
1. Online Examination Portal
Technologies Used: Java, Spring Boot, MySQL
Description: A web portal where teachers set papers and students write exams.
2. Smart Attendance System
Technologies Used: Python, OpenCV
Description: Marks attendance by recognising faces from the classroom camera.
INTERNSHIP
Web Development Intern at Keltron, Trivandrum (June 2023 - July 2023)
• Developed the complaint registration module using Spring Boot
POSITIONS OF RESPONSIBILITY
• Student coordinator, Tathva 2023 (technical festival)
HOBBIES
Reading, carnatic music
DECLARATION
I hereby declare that the information given above is true.`);
    expect(r).toMatchObject({ name: "Priyanka Nair", phone: "9876501234", summary: "To work in a team that lets me grow." });
    expect(r.links.portfolio).toBeUndefined();
    expect(r.education.map((e) => [e.institution, e.degree, e.field, e.start, e.end, e.grade])).toEqual([
      ["College of Engineering, Trivandrum", "B.Tech", "CSE", undefined, "2024", "82%"],
      ["Kendriya Vidyalaya, Pattom", "Class XII", undefined, undefined, "2020", "94%"],
    ]);
    expect(r.projects).toMatchObject([
      { name: "Online Examination Portal", technologies: ["Java", "Spring Boot", "MySQL"], description: "A web portal where teachers set papers and students write exams." },
      { name: "Smart Attendance System", technologies: ["Python", "OpenCV"], description: "Marks attendance by recognising faces from the classroom camera." },
    ]);
    expect(r.experience).toMatchObject([{ title: "Web Development Intern", company: "Keltron", start: "June 2023", end: "July 2023" }]);
    expect(r.skills).toEqual(["C", "Java", "Python", "HTML", "CSS", "React", "Spring Boot", "MySQL", "OpenCV"]);
  });

  it("reads LinkedIn's own PDF, with several jobs at one company", () => {
    const r = parseResumeText(`Contact
rahul.verma@example.com
www.linkedin.com/in/rahul-verma-7a1b2c (LinkedIn)
rahulverma.dev (Portfolio)
Top Skills
Go (Programming Language)
Kubernetes
Languages
English (Full Professional)
Certifications
AWS Certified Solutions Architect
Rahul Verma
Senior Backend Engineer at Zepto | Go, Kubernetes
Bengaluru, Karnataka, India
Summary
I build order and payment systems.
Experience
Zepto
Senior Backend Engineer
January 2023 - Present (3 years 11 months)
Bengaluru, Karnataka, India
Own the order service, which handles 9,000 orders a minute.
Dunzo
3 years 6 months
Software Engineer II
April 2021 - December 2022 (1 year 9 months)
Bangalore Urban, Karnataka, India
- Led the move of payments to event sourcing
Software Engineer
July 2019 - March 2021 (1 year 9 months)
Page 1 of 2
Hasura
Software Engineering Intern
January 2019 - June 2019 (6 months)
Education
Indian Institute of Information Technology, Allahabad
Bachelor of Technology - BTech, Information Technology · (2015 - 2019)`, { biggest: "Rahul Verma" });
    expect(r).toMatchObject({ name: "Rahul Verma", headline: "Senior Backend Engineer at Zepto", summary: "I build order and payment systems." });
    expect(r.links).toMatchObject({ linkedin: "https://www.linkedin.com/in/rahul-verma-7a1b2c", portfolio: "https://rahulverma.dev" });
    expect(r.experience.map((e) => [e.title, e.company, e.start, e.end, e.description])).toEqual([
      ["Senior Backend Engineer", "Zepto", "January 2023", "Present", "Own the order service, which handles 9,000 orders a minute."],
      ["Software Engineer II", "Dunzo", "April 2021", "December 2022", "Led the move of payments to event sourcing."],
      ["Software Engineer", "Dunzo", "July 2019", "March 2021", ""],
      ["Software Engineering Intern", "Hasura", "January 2019", "June 2019", ""],
    ]);
    expect(r.education).toMatchObject([{ institution: "Indian Institute of Information Technology, Allahabad", degree: "Bachelor of Technology", field: "Information Technology", start: "2015", end: "2019" }]);
    expect(r.skills.slice(0, 2)).toEqual(["Go", "Kubernetes"]);
    expect(r.skills).not.toContain("English");
  });

  it("reads dates on the left, and a company before the title", () => {
    const left = parseResumeText(`Nikhil Joshi
Experience
07/2022 – Present\tData Engineer, Druva, Pune
• Built the pipeline that loads 2 TB a day into Snowflake with Airflow
06/2021 – 12/2021\tData Science Intern, Tiger Analytics, Chennai
• Compared two churn models for a telecom client
Projects
2023\tdbt-cost: shows what each model costs per run.
2021\tMandi Prices: a dashboard of crop prices from 300 markets.
Skills
Languages\tPython, SQL, Scala
Tools\tAirflow, Snowflake
Spoken\tMarathi, Hindi`);
    expect(left.experience).toMatchObject([{ title: "Data Engineer", company: "Druva", technologies: ["Airflow", "Snowflake"] }, { title: "Data Science Intern", company: "Tiger Analytics" }]);
    expect(left.projects.map((p) => p.name)).toEqual(["dbt-cost", "Mandi Prices"]);
    expect(left.skills).toEqual(["Python", "SQL", "Scala", "Airflow", "Snowflake"]);

    const first = parseResumeText(`Arjun Menon
arjun.menon@example.com | arjunmenon.dev
EXPERIENCE
Freshworks, Chennai — Senior Software Engineer
APRIL 2022 - PRESENT
• Lead a team of 4 that owns the ticket search service
Zoho, Chennai — Software Engineer
JULY 2019 - MARCH 2022
• Built the import tool that 9,000 customers used to move their data`);
    expect(first.experience).toMatchObject([{ title: "Senior Software Engineer", company: "Freshworks", start: "April 2022" }, { title: "Software Engineer", company: "Zoho", end: "March 2022" }]);
    expect(first.links.portfolio).toBe("https://arjunmenon.dev");
  });

  it("reads blocks without bullets, and takes an internship for what it is", () => {
    const r = parseResumeText(`Sahil Khan
sahil.khan@example.com
INTERNSHIPS
Web Development
YoungMinds Technologies, Virtual
May 2024 - Jul 2024 (3 months)
Worked on the student dashboard with React and Firebase.
PROJECTS
Campus Lost & Found
Jan 2024 - Mar 2024
https://lostfound.example.app
A website where students post lost items. Built with React and Firebase.
Bus Tracker
Shows where the college bus is. Used by 300 students.`);
    expect(r.experience).toMatchObject([{ title: "Web Development Intern", company: "YoungMinds Technologies", start: "May 2024", end: "Jul 2024" }]);
    expect(r.yearsExperience).toBe(0);
    expect(r.projects).toMatchObject([
      { name: "Campus Lost & Found", url: "https://lostfound.example.app", description: "A website where students post lost items. Built with React and Firebase." },
      { name: "Bus Tracker", description: "Shows where the college bus is. Used by 300 students." },
    ]);
  });

  it("reads bullets below bullets, and projects that are bullets", () => {
    const r = parseResumeText(`Ishita Banerjee
Experience
• Postman\tBengaluru, India
  Software Engineer\tJul 2023 - Present
    ◦ API Monitoring: Rebuilt the scheduler in Go so that checks start on time.
• Samsung Research\tNoida, India
  Summer Intern\tMay 2022 - Jul 2022
    ◦ Camera: Wrote a tool in Python that finds blurred photos.
Projects
• Bangla OCR: Reads printed Bangla from phone photos with 94% accuracy. PyTorch, OpenCV.
• Metro Map: Shortest routes on the Kolkata metro as an Android app in Kotlin.`);
    expect(r.experience).toMatchObject([{ title: "Software Engineer", company: "Postman" }, { title: "Summer Intern", company: "Samsung Research" }]);
    expect(r.projects).toMatchObject([{ name: "Bangla OCR", technologies: ["PyTorch", "OpenCV"] }, { name: "Metro Map", technologies: ["Android", "Kotlin"] }]);
  });

  it("takes links, numbers and dates out of a project's name", () => {
    const r = parseResumeText(`Karan Bedi
PROJECTS
EduConnect – Learning Management System (Live | GitHub)\tMar 2025
• Built a learning platform using Next.js and Prisma
• Tech Stack: Next.js, Prisma, Razorpay
Stock Dashboard https://stocks.example.dev\tDec 2024
• Interactive dashboard for Indian equities
ChatterBox - Real-time chat application (React, Socket.io)\tAug 2024
• Created a chat app with read receipts
OPEN SOURCE CONTRIBUTIONS
• Merged 6 pull requests in Cal.com
ACHIEVEMENTS & CERTIFICATIONS
• Solved 600+ problems on LeetCode`);
    expect(r.projects).toMatchObject([
      { name: "EduConnect", technologies: ["Next.js", "Prisma", "Razorpay"], description: "Learning Management System. Built a learning platform using Next.js and Prisma." },
      { name: "Stock Dashboard", url: "https://stocks.example.dev", description: "Interactive dashboard for Indian equities." },
      { name: "ChatterBox", technologies: ["React", "Socket.io"], description: "Real-time chat application. Created a chat app with read receipts." },
    ]);
  });

  it("knows a label in a project from the skills section", () => {
    const r = parseResumeText(`Karan Bedi
Projects
ShopEase
Tech Stack
React, Redis
• Built a shop with cart and payments
Mandi Prices
Technologies:
Django, PostgreSQL
A dashboard of crop prices from 300 markets.
Tech Stack
Python, JavaScript, Docker
Education
VIT Vellore, B.Tech in Computer Science, 2021 - 2025`);
    expect(r.projects).toMatchObject([{ name: "ShopEase", technologies: ["React", "Redis"] }, { name: "Mandi Prices", technologies: ["Django", "PostgreSQL"], description: "A dashboard of crop prices from 300 markets." }]);
    expect(r.skills.slice(0, 3)).toEqual(["Python", "JavaScript", "Docker"]);
    expect(r.education).toHaveLength(1);
  });

  it("leaves out what it can't tell instead of guessing", () => {
    const r = parseResumeText("Some notes\nmeera@acme-mail.com\nwww.leetcode.com/u/meera\nI like maps and long walks.");
    expect(r.links).toEqual({ github: undefined, linkedin: undefined, portfolio: undefined });
    expect(r).toMatchObject({ headline: undefined, summary: undefined, phone: undefined, projects: [], experience: [], education: [], yearsExperience: 0 });
    expect(parseResumeText("")).toMatchObject({ name: undefined, skills: [], projects: [] });
    const empty = parseResumeText("Asha Verma\nExperience\nJan 2023 - Present\n• Answered phones");
    expect(empty.experience).toEqual([]);
  });

  it("counts working years once, without internships and research at college", () => {
    const r = parseResumeText(`Asha Verma
EXPERIENCE
Software Engineer, Zeta\tJan 2021 - Jan 2023
Freelance Developer, Upwork\tJul 2022 - Jul 2023
Research Assistant, IIT Delhi\tJan 2019 - Jan 2020
Software Intern, Razorpay\tJan 2020 - Jul 2020`);
    expect(r.yearsExperience).toBe(2.5);
  });
});

describe("how a project is said", () => {
  const project = (description: string, technologies: string[] = []): Project => ({ name: "ShopEase", description, technologies });
  it("makes a sentence out of what a resume says", () => {
    const cases: [string, string][] = [
      ["Built a full-stack shop with cart and payments. Implemented JWT login.", "I built ShopEase, a full-stack shop with cart and payments, using React and Node.js."],
      ["Designed and implemented a rate limiter using Go.", "I built ShopEase, a rate limiter using Go."],
      ["Finds duplicate invoices in a folder of PDFs.", "I built ShopEase with React and Node.js: it finds duplicate invoices in a folder of PDFs."],
      ["The app detects potholes from a phone's camera.", "I built ShopEase with React and Node.js: it detects potholes from a phone's camera."],
      ["Learning Management System. Built a learning platform with quizzes.", "I built ShopEase, a learning platform with quizzes, using React and Node.js."],
      ["Android app to split bills between flatmates.", "I built ShopEase (Android app to split bills between flatmates) with React and Node.js."],
      ["Interactive dashboard for equities", "I built ShopEase (interactive dashboard for equities) with React and Node.js."],
      ["🚀 A blazing fast JSON viewer", "I built ShopEase, a blazing fast JSON viewer, using React and Node.js."],
      ["A bot built with React that answers questions", "I built ShopEase, a bot built with React that answers questions."],
      ["Records management for clinics", "I built ShopEase (records management for clinics) with React and Node.js."],
      ["RAG chatbot over 400 pages of rules", "I built ShopEase (RAG chatbot over 400 pages of rules) with React and Node.js."],
    ];
    for (const [text, sentence] of cases) expect(iBuilt(project(text), ["React", "Node.js"]), text).toBe(sentence);
  });
  it("says only the name when the text is about something else", () => {
    for (const text of ["", "Portfolio", "Trained a CNN on 20,000 photos. Reached 96% accuracy.", "Selected for the state science fair.", "Developed using MERN stack.", "Worked on the payments screen of an open source shop."]) expect(iBuilt(project(text), ["React"]), text).toBe("I built ShopEase with React.");
  });
  it("ends a long description where a part of it ends", () => {
    const s = iBuilt(project("Built a distributed rate limiter that handles 20k requests per second on one node, with Lua scripts in Redis, a Go client library, and a dashboard for each of the 14 teams that use it."), []);
    expect(s).toBe("I built ShopEase, a distributed rate limiter that handles 20k requests per second on one node, with Lua scripts in Redis.");
  });
  it("writes whole sentences in a letter", () => {
    expect(aboutProject(project("Built a shop with cart and payments. Implemented JWT login. Used by 300 students. Reduced load time by 40%.", ["React", "MongoDB"]))).toBe("ShopEase, a shop with cart and payments. I implemented JWT login. It's used by 300 students. It uses React and MongoDB.");
    expect(aboutProject(project("Open source. A command line tool that groups log lines. 1.2k stars on GitHub."))).toBe("ShopEase, a command line tool that groups log lines. It got 1.2k stars on GitHub.");
    // A tool is named once
    expect(aboutProject(project("Built a dashboard with React. Pulls prices from Redis.", ["React", "Redis"]))).toBe("ShopEase, a dashboard with React. It pulls prices from Redis.");
    expect(aboutProject(project("Built a dashboard with React.", ["React", "Redis", "Go"]))).toBe("ShopEase, a dashboard with React. It also uses Redis and Go.");
    expect(aboutProject(project("Selected for the state science fair. Won second prize among 200 teams."))).toBe("ShopEase. I won second prize among 200 teams.");
  });
  it("still passes the check of every claim", () => {
    for (const p of [
      project("Built a full-stack shop with cart and Razorpay payments. Reduced page load time by 40%. Used by 300 students.", ["React", "Node.js", "MongoDB"]),
      { ...project("Shows where the college bus is. Used by 300 students."), name: "Bus Tracker" },
      { ...project("Trained a CNN on 20,000 leaf photos. 1.2k stars on GitHub.", ["PyTorch"]), name: "Leaf" },
    ]) {
      const ctx: EmailContext = { sender: { name: "Asha Verma", skills: ["React", "Node.js"], projects: [p], links: {}, experienceLevel: "fresher" }, recipient: { name: "Riya Sen" }, company: { name: "PayNest" }, job: { title: "Full Stack Developer", description: "React and Node.js" }, tone: "casual" };
      for (const body of [templateEmail(ctx).body, templateCoverLetter(ctx)]) expect(checkFacts(body, ctx).filter((c) => c.status === "not_found"), body).toEqual([]);
    }
  });
});
