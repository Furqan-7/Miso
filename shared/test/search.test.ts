import { describe, expect, it } from "vitest";
import { searchWords } from "../src/index";

/** Does this search find that title? As a whole word or, with `start`, as the beginning of one. */
const finds = (typed: string, text: string, how: "whole" | "start" = "whole") => {
  const words = searchWords(typed);
  return words.length > 0 && words.every((w) => new RegExp(w[how], "i").test(text));
};

describe("searching jobs", () => {
  it("every word has to be there, in any order", () => {
    expect(finds("react intern", "Frontend Intern. You know React.")).toBe(true);
    expect(finds("react intern", "Frontend Engineer. You know React.")).toBe(false);
    expect(finds("react, intern", "Intern, React")).toBe(true);
    expect(finds("  React   INTERN  ", "react intern")).toBe(true);
  });

  it("a word is a word, not a few letters of another one", () => {
    for (const text of ["Internal tools", "International team", "Our internet product"]) expect(finds("intern", text), text).toBe(false);
    for (const text of ["Intern", "summer interns", "Internship, 6 months", "2 internships"]) for (const typed of ["intern", "interns", "internship", "Internships"]) expect(finds(typed, text), `${typed}: ${text}`).toBe(true);
    expect(finds("ai", "You maintain our email training")).toBe(false);
    expect(finds("ai", "AI/ML engineer")).toBe(true);
    expect(finds("java", "JavaScript")).toBe(false);
    expect(finds("java", "Java, Spring")).toBe(true);
    expect(finds("go", "We are a good category")).toBe(false);
    expect(finds("engineers", "Backend Engineer")).toBe(true);
    expect(finds("business", "Business analyst")).toBe(true);
    expect(finds("devops", "DevOps")).toBe(true);
  });

  it("knows the ways to write one thing", () => {
    for (const typed of ["fullstack", "full stack", "full-stack", "Full Stack"]) for (const text of ["Fullstack Dev", "Full Stack Dev", "Full-stack Dev"]) expect(finds(typed, text), `${typed}: ${text}`).toBe(true);
    for (const typed of ["node.js", "nodejs", "node js"]) for (const text of ["NodeJS", "Node.js"]) expect(finds(typed, text), `${typed}: ${text}`).toBe(true);
    for (const typed of ["react", "reactjs", "react.js"]) for (const text of ["ReactJS", "React.js", "React"]) expect(finds(typed, text), `${typed}: ${text}`).toBe(true);
    expect(finds("nextjs", "Next.js")).toBe(true);
    expect(finds("nextjs", "What comes next")).toBe(false);
    expect(finds("bangalore", "Bengaluru, India")).toBe(true);
    expect(finds("new york", "NYC")).toBe(true);
    expect(finds("new delhi", "Delhi NCR")).toBe(true);
    expect(finds("sf", "San Francisco, CA")).toBe(true);
    expect(finds("postgres", "PostgreSQL")).toBe(true);
    for (const typed of ["sde", "software engineer"]) for (const text of ["SDE II", "Software Engineering Intern", "Software Developer"]) expect(finds(typed, text), `${typed}: ${text}`).toBe(true);
    expect(finds("machine learning", "ML Engineer")).toBe(true);
    expect(finds("e-commerce", "ecommerce platform")).toBe(true);
  });

  it("takes signs as they are typed", () => {
    expect(finds("c++", "C++17 and Rust")).toBe(true);
    expect(finds("c++", "C and Rust")).toBe(false);
    expect(finds("c#", "C#, .NET")).toBe(true);
    expect(finds("c", "C++ and C#")).toBe(false);
    expect(finds("c", "C, Rust")).toBe(true);
    expect(finds(".net", "ASP.NET")).toBe(true);
    expect(finds("ci/cd", "CI/CD pipelines")).toBe(true);
    expect(finds("what is this (?", "what is this")).toBe(true);
    expect(finds("a.c", "abc")).toBe(false);
  });

  it("leaves out words that say nothing, unless there's nothing else", () => {
    expect(searchWords("react jobs in pune")).toEqual(searchWords("react pune"));
    expect(searchWords("jobs")).toHaveLength(1);
    expect(searchWords("?? / --")).toEqual([]);
    expect(searchWords("a b c d e f g h i j k l m")).toHaveLength(8);
  });

  it("everyday words that are skills too count the way the skill is written", () => {
    const inText = (typed: string, text: string) => searchWords(typed).every((w) => new RegExp(w.written ?? w.whole, w.written ? "" : "i").test(text));
    for (const text of ["Services in Go and Rust", "Go, Python", "golang", "Golang"]) for (const typed of ["go", "Go", "golang"]) expect(inText(typed, text), `${typed}: ${text}`).toBe(true);
    for (const text of ["Go to market", "Go-To-Market plans", "we go further", "Go beyond the role"]) expect(inText("go", text), text).toBe(false);
    expect(inText("spring", "Java with Spring Boot")).toBe(true);
    for (const text of ["Spring 2027 intake", "in spring", "Spring internship"]) expect(inText("spring", text), text).toBe(false);
    expect(inText("rest", "REST APIs")).toBe(true);
    expect(inText("rest", "the rest of the team")).toBe(false);
    expect(inText("node", "Node.js, nodejs or Node")).toBe(true);
    expect(inText("python", "PYTHON and python")).toBe(true); // means only one thing
    // A title is short and may be all capitals
    expect(finds("go", "SENIOR GO DEVELOPER")).toBe(true);
    expect(finds("go", "Recruiter, Go-To-Market")).toBe(false);
    expect(finds("rest", "Rest API Engineer")).toBe(true);
  });

  it("finds the beginning of a word while somebody types", () => {
    expect(finds("fron", "Frontend Engineer")).toBe(false);
    expect(finds("fron", "Frontend Engineer", "start")).toBe(true);
    expect(finds("frontend eng", "Front End Engineer", "start")).toBe(true);
    expect(finds("end", "Frontend Engineer", "start")).toBe(false);
    expect(finds("c", "Customer Success", "start")).toBe(false);
    expect(finds("intern", "International Sales", "start")).toBe(true); // they may not be done
    expect(finds("internship", "International Sales", "start")).toBe(false);
    expect(finds("internship", "Software Intern", "start")).toBe(true);
    expect(finds("react fron", "React Frontend Engineer", "start")).toBe(true);
  });
});
