import { call, getSettings, SignedOut, signOut } from "./api.js";
import { extractPage } from "./extract.js";
import { fillForm } from "./fill.js";

const app = document.getElementById("app");
/** tab, page: what's open. form: is there a form to fill in. kit: the answers for it. filled, found: what we did. */
const s = { webUrl: "", token: null, name: "", tab: null, page: null, form: false, kit: null, filled: null, found: null, appliedTo: null, copied: "", busy: "", error: "" };

/** Everything here is added as plain text, so nothing on a page or in an answer can become part of the popup. */
function h(tag, props, ...children) {
  const el = Object.assign(document.createElement(tag), typeof props === "string" ? { className: props } : props);
  el.append(...children.flat().filter((c) => c || c === 0));
  return el;
}
const button = (id, label, onclick, className = "") => h("button", { type: "button", className, onclick, disabled: Boolean(s.busy) }, s.busy === id ? "One moment…" : label);
const open = (href, label, className = "button") => h("a", { href, className, target: "_blank", rel: "noreferrer" }, label);

/** One thing at a time; what goes wrong is shown, and a sign-in that ended brings back the first screen. */
async function run(id, fn) {
  if (s.busy) return;
  Object.assign(s, { busy: id, error: "" });
  draw();
  try {
    await fn();
  } catch (e) {
    if (e instanceof SignedOut) s.token = null;
    s.error = e.message;
  }
  s.busy = "";
  draw();
}

const inPage = async (func, ...args) => (await chrome.scripting.executeScript({ target: { tabId: s.tab.id }, func, args }))[0].result;
const base64 = (bytes) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};

async function start() {
  const { signInError } = await chrome.storage.session.get("signInError");
  await chrome.storage.session.remove("signInError");
  Object.assign(s, await getSettings());
  if (signInError) s.error = signInError;
  if (!s.token) return draw();
  await run("read", async () => {
    [s.tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    try {
      s.page = await inPage(extractPage);
      s.form = Boolean((await inPage(fillForm, { dry: true }))?.found);
    } catch {
      return; // the browser's own pages and the Web Store are off limits, and so is a page that's still loading
    }
    if (s.page.kind === "job" || s.form || s.page.formUrl) s.kit = await call(`/extension/kit?url=${encodeURIComponent(s.page.formUrl ?? s.page.url)}`);
  });
}

// ---------------------------------------------------------------- what the buttons do
async function signIn() {
  if (s.busy) return;
  Object.assign(s, { busy: "signIn", error: "" });
  draw();
  await chrome.runtime.sendMessage("signIn").catch(() => undefined); // the popup often closes here; the worker carries on
  s.busy = "";
  await start();
}
/** Opened again while the worker was still at it. */
chrome.storage.onChanged.addListener((changes) => {
  if (!s.busy && (changes.token?.newValue || changes.signInError?.newValue)) void start();
});

const fill = () => run("fill", async () => {
  const { kit } = s;
  const pdf = kit.resume && (await call(`/extension/resume.pdf${kit.job ? `?jobId=${kit.job.id}` : ""}`));
  const result = await inPage(fillForm, { fields: kit.fields, coverLetter: kit.coverLetter ?? "", resume: pdf && { name: kit.resume.name, base64: base64(new Uint8Array(pdf)) } });
  if (!result?.found) throw new Error("The form is gone. Open it again, then click Miso.");
  s.filled = result;
});

const applied = (yes) => run("applied", async () => {
  // A job Miso hasn't seen yet is saved first
  const jobId = s.kit?.job?.id ?? s.appliedTo ?? (await call("/extension/capture", { ...s.page, draft: false })).jobId;
  if (!jobId) throw new Error("We can't tell which job this is. Add it in Miso by hand.");
  await call("/extension/applied", { jobId, applied: yes });
  s.kit = await call(`/extension/kit?url=${encodeURIComponent(s.page.formUrl ?? s.page.url)}`);
  s.appliedTo = yes ? jobId : null;
});

const findPerson = () => run("find", async () => {
  s.found = await call("/extension/capture", s.page);
});

const copyButton = (id, label, text) =>
  button(id, s.copied === id ? "Copied" : label, () => run(id, async () => {
    await navigator.clipboard.writeText(text);
    s.copied = id;
  }));

// ---------------------------------------------------------------- what's on screen
const ADDRESS = { valid: ["Confirmed", "ok"], catch_all: ["Can't be confirmed", "warn"], risky: ["Risky", "warn"], invalid: ["Doesn't work", "warn"] };
const day = (d) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });

function whatIsOpen() {
  const { page, kit } = s;
  if (page.person) return [page.person.name || "Somebody's profile", [page.person.title, page.person.company].filter(Boolean).join(" · ")];
  if (kit?.job) return [kit.job.title, kit.job.company];
  if (page.job) return [page.job.title ?? "A job", [page.job.company, page.job.location].filter(Boolean).join(" · ")];
  return [new URL(page.url).hostname.replace(/^www\./, ""), ""];
}

function formCard() {
  const { kit, filled } = s;
  const isApplied = Boolean(s.appliedTo || kit.appliedAt);
  if (!s.form && s.page.formUrl && !isApplied) return h("section", "card", h("h2", {}, "Application form"), h("p", "muted", "The form on this page belongs to another site. Open it on its own, then click Miso there to fill it in."), h("div", "row", open(s.page.formUrl, "Open the form", "button main")));
  const resume = !kit.resume ? "You have no resume in Miso yet, so attach one yourself." : kit.resume.tailored ? "Your resume for this job goes with it." : "Your resume goes with it.";
  const attached = { attached: `${kit.resume?.name} is attached.`, already: "A resume was already attached, so we left it.", failed: "We couldn't attach your resume. Add it yourself.", none: "" };
  return h("section", "card",
    h("h2", {}, "Application form"),
    !s.form && !isApplied && h("p", "muted", "No form on this page yet. Open it with the page's own Apply button, then click Miso again to fill it in."),
    s.form && !filled && !isApplied && h("p", "muted", `We fill in the boxes we're sure about and leave the rest to you. ${resume}`),
    filled && h("p", {}, `${filled.filled === 0 ? "Nothing left for us to fill in." : `Filled in ${filled.filled} ${filled.filled === 1 ? "box" : "boxes"}.`} ${attached[filled.resume]}`),
    filled && filled.left.length > 0 && h("div", "muted", "Still yours to answer:", h("ul", {}, filled.left.slice(0, 6).map((q) => h("li", {}, q)), filled.left.length > 6 && h("li", {}, `and ${filled.left.length - 6} more`))),
    filled && !isApplied && h("p", "muted", "Look it over, then press submit on the page yourself."),
    isApplied && h("p", "ok", kit.appliedAt ? `You applied on ${day(kit.appliedAt)}` : "Marked as applied"),
    h("div", "row",
      s.form && !isApplied && button("fill", filled ? "Fill in again" : "Fill in the form", fill, filled ? "" : "main"),
      !isApplied && button("applied", s.form ? "I pressed submit" : "I applied already", () => applied(true), filled ? "main" : ""),
      s.form && !isApplied && kit.coverLetter && copyButton("letter", "Copy cover letter", kit.coverLetter),
      isApplied && button("applied", "I didn't apply", () => applied(false), "link"),
    ),
  );
}

function personCard() {
  const { found, kit } = s;
  const message = kit?.message;
  if (found) {
    const { target, draft } = found;
    const [label, tone] = ADDRESS[target?.emailStatus] ?? ["Not confirmed", ""];
    return h("section", "card",
      target ? h("div", {}, h("h2", {}, target.name), target.title && h("p", "muted", target.title), target.email && h("p", "soft", target.email, " ", h("span", `muted ${tone}`, label))) : h("p", {}, `We found nobody to write to at ${found.company.name} yet.`),
      found.note && h("p", "muted", found.note),
      draft && h("div", "letter", `${draft.subject}\n\n${draft.body}`),
      h("div", "row", open(found.appUrl, draft ? "Check and send in Miso" : "Open in Miso", "button main"), draft && copyButton("copy", "Copy", `${draft.subject}\n\n${draft.body}`)),
    );
  }
  if (message) {
    const state = message.status === "sent" ? `You wrote to ${message.toEmail} on ${day(message.sentAt)}.` : message.status === "scheduled" || message.status === "sending" ? `An email to ${message.toEmail} is on its way.` : `An email to ${message.toEmail} is waiting for your OK.`;
    return h("section", "card", h("h2", {}, "The person hiring"), h("p", "muted", state), h("div", "row", open(`${s.webUrl}/outreach?message=${message.id}`, "Open in Miso")));
  }
  const intro = s.page.person ? "We look for their work email and draft a message for you to check." : "We look for the right person, check the address and draft an email for you to check.";
  return h("section", "card",
    h("h2", {}, s.page.person ? "Write to them" : "The person hiring"),
    h("p", "muted", s.busy === "find" ? "This can take half a minute. You can close this: the draft will be waiting in Miso." : intro),
    h("div", "row", button("find", "Find the email and draft", findPerson, (s.form || s.page.formUrl) && !s.appliedTo && !kit?.appliedAt ? "" : "main")),
  );
}

function draw() {
  document.getElementById("who").replaceChildren(...(s.token ? [h("span", { title: s.name }, s.name), h("button", { type: "button", className: "link", onclick: () => run("out", async () => { await signOut(); Object.assign(s, { token: null, name: "" }); }) }, "Sign out")] : []));
  const error = s.error && h("p", { className: "bad", role: "alert" }, s.error);
  const settings = h("button", { type: "button", className: "link", onclick: () => chrome.runtime.openOptionsPage() }, "Settings");
  if (!s.token) return show(h("h1", {}, "Sign in to start"), h("p", "soft", "You sign in on the Miso website. This extension never sees your password."), error, h("div", "row", button("signIn", "Sign in", signIn, "main"), settings));
  if (s.busy === "read") return show(h("p", "muted", "Reading this page…"));
  const help = "Open a job posting, a company's website or somebody's LinkedIn profile, then click Miso.";
  if (!s.page && s.tab?.status === "loading") return show(h("h1", {}, "One moment"), h("p", "soft", "This page is still loading. Close this and click Miso again when it's done."), error);
  if (!s.page) return show(h("h1", {}, "Nothing to do here"), h("p", "soft", `Miso can't read this page. ${help}`), error);
  if (new URL(s.page.url).origin === new URL(s.webUrl).origin) return show(h("h1", {}, "You're in Miso"), h("p", "soft", help), error);
  const [title, line] = whatIsOpen();
  show(
    h("div", {}, h("h1", {}, title), line && h("p", "soft", line)),
    s.kit?.job?.closedAt && h("p", "warn", "This job looks closed."),
    error,
    s.kit && formCard(),
    personCard(),
  );
}
const show = (...parts) => app.replaceChildren(...parts.filter(Boolean));

void start();
