// Fills a job application form (Greenhouse, Lever, Ashby, Workable and most plain HTML forms) with the
// user's own details. Injected into the page with chrome.scripting.executeScript, like extract.js.
//
// Rules it never breaks:
// - It never submits, clicks "Apply" or moves to the next step. The user reviews and submits.
// - It never overwrites something already typed.
// - It never answers sensitive questions (visa, salary, demographics, disability…): those are listed
//   under `needsYou` for the user to answer.
//
// data = {
//   fields: { firstName, lastName, fullName, email, phone, linkedin, github, portfolio, location,
//             currentCompany, currentTitle, school, degree, discipline, graduationYear, yearsExperience },
//   resume: { fileName, base64 } | null,
//   answers: [{ label, answer }]   // drafts for open questions, from /extension/autofill/answers
// }
export function autofillPage(data) {
  const fields = (data && data.fields) || {};
  const answers = (data && data.answers) || [];

  const SENSITIVE = /salary|compensation|\bctc\b|stipend|expected pay|visa|sponsor|authori[sz]ed|right to work|citizen|nationality|gender|\bsex\b|race|ethnic|hispanic|veteran|disab|pronoun|birth|\bage\b|religio|criminal|convict|\bssn\b|social security|aadhaar|\bpan\b|passport|password|marital|caste/i;

  // field key → how to recognise it (tested against label + name + id + placeholder + autocomplete)
  const RULES = [
    ["firstName", /first[\s_-]?name|given[\s_-]?name|\bfname\b|given-name/i],
    ["lastName", /last[\s_-]?name|surname|family[\s_-]?name|\blname\b|family-name/i],
    ["email", /e-?mail/i],
    ["phone", /phone|mobile|\btel\b|contact number/i],
    ["linkedin", /linked\s?in/i],
    ["github", /git\s?hub/i],
    ["portfolio", /portfolio|personal (web)?site|\bwebsite\b|other website|\burl\b|blog/i],
    ["currentCompany", /current (company|employer)|^\s*(org|organi[sz]ation|company)\s*$/i],
    ["currentTitle", /current (title|role|position|job title)/i],
    ["school", /school|university|college|institution/i],
    ["degree", /\bdegree\b/i],
    ["discipline", /discipline|major|field of study|speciali[sz]ation/i],
    ["graduationYear", /graduat/i],
    ["yearsExperience", /years of (professional )?experience|total experience/i],
    ["location", /location|city|where are you (based|located)|current address/i],
    ["fullName", /^\s*(full[\s_-]?)?name\s*\*?\s*$|your name|full[\s_-]?name|legal name/i],
  ];

  const clean = (s) => (s || "").replace(/\s+/g, " ").replace(/\*/g, "").trim();

  function labelFor(el) {
    const parts = [];
    if (el.id) {
      const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (l) parts.push(l.textContent);
    }
    const wrap = el.closest("label");
    if (wrap) parts.push(wrap.textContent);
    const by = el.getAttribute("aria-labelledby");
    if (by) for (const id of by.split(/\s+/)) parts.push(document.getElementById(id)?.textContent);
    parts.push(el.getAttribute("aria-label"));
    // Lever: <li class="application-question"><div class="application-label">…</div><div class="application-field"><input>
    // Only when nothing closer names the field, so one container's label can't leak onto its neighbours.
    if (!parts.filter(Boolean).length) {
      const q = el.closest(".application-question, .field, .form-group, [class*='question']");
      const ql = q?.querySelector(".application-label, label, legend, [class*='label'], [class*='Label']");
      if (ql) parts.push(ql.textContent);
    }
    return clean(parts.filter(Boolean).join(" ")).slice(0, 300);
  }

  function describe(el) {
    return [labelFor(el), el.name, el.id, el.placeholder, el.getAttribute("autocomplete")].filter(Boolean).join(" | ");
  }

  function visible(el) {
    if (el.type === "hidden" || el.disabled || el.readOnly) return false;
    if (el.type === "file") return true; // file inputs are often visually hidden behind a button
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
  }

  /** Set a value the way a person typing would, so React/Vue/Angular forms notice. */
  function setValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    el.focus?.();
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    el.setAttribute("data-jobpilot-filled", "1");
  }

  function pickOption(select, value) {
    const v = clean(String(value)).toLowerCase();
    if (!v) return null;
    const opts = [...select.options].filter((o) => o.value !== "");
    return opts.find((o) => clean(o.textContent).toLowerCase() === v) || opts.find((o) => clean(o.textContent).toLowerCase().startsWith(v)) || null;
  }

  const platform = /greenhouse\.io/.test(location.host) ? "greenhouse" : /lever\.co/.test(location.host) ? "lever" : /ashbyhq\.com/.test(location.host) ? "ashby" : /workable\.com/.test(location.host) ? "workable" : "other";
  const filled = [];
  const needsYou = [];
  const questions = [];
  let resumeAttached = false;
  const used = new Set();

  const controls = [...document.querySelectorAll("input, textarea, select")].filter(visible);
  for (const el of controls) {
    const type = (el.type || "").toLowerCase();
    if (["submit", "button", "reset", "image", "checkbox", "radio", "search", "password"].includes(type)) continue;
    const label = labelFor(el);
    const desc = describe(el);

    if (type === "file") {
      if (/cover/i.test(desc)) continue;
      if (!/resume|cv\b|curriculum/i.test(desc) && document.querySelectorAll('input[type="file"]').length > 1) continue;
      if (!data.resume || !data.resume.base64 || (el.files && el.files.length)) {
        if (!data.resume) needsYou.push({ label: label || "Resume", reason: "Upload your resume in JobPilot first, or attach it here" });
        continue;
      }
      try {
        const bytes = Uint8Array.from(atob(data.resume.base64), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], data.resume.fileName || "resume.pdf", { type: "application/pdf" }));
        el.files = dt.files;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        el.setAttribute("data-jobpilot-filled", "1");
        resumeAttached = true;
        filled.push({ field: "resume", label: label || "Resume" });
      } catch {
        needsYou.push({ label: label || "Resume", reason: "Couldn't attach the file here; attach it yourself" });
      }
      continue;
    }

    if (SENSITIVE.test(desc)) {
      needsYou.push({ label: label || el.name || "Question", reason: "Sensitive question: answer it yourself" });
      continue;
    }
    if (clean(el.value)) continue; // never overwrite

    const byType = type === "email" ? "email" : type === "tel" ? "phone" : null;
    const rule = byType ? [byType] : RULES.find(([, re]) => re.test(desc));
    const key = rule && rule[0];
    if (key && fields[key] && !(used.has(key) && key !== "email")) {
      if (el instanceof HTMLSelectElement) {
        const opt = pickOption(el, fields[key]);
        if (!opt) {
          needsYou.push({ label, reason: "Pick the right option" });
          continue;
        }
        setValue(el, opt.value);
      } else {
        setValue(el, String(fields[key]));
      }
      used.add(key);
      filled.push({ field: key, label });
      continue;
    }

    // An open question we have a drafted answer for
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && label.length > 15)) {
      const a = answers.find((x) => clean(x.label).toLowerCase() === label.toLowerCase());
      if (a && a.answer) {
        const max = el.maxLength > 0 ? el.maxLength : undefined;
        setValue(el, max ? a.answer.slice(0, max) : a.answer);
        filled.push({ field: "answer", label });
      } else if (label && !/cover letter|additional information/i.test(label)) {
        questions.push({ label, maxLength: el.maxLength > 0 ? el.maxLength : undefined });
      } else if (label) {
        needsYou.push({ label, reason: "Optional: add something yourself" });
      }
      continue;
    }
    if (el instanceof HTMLSelectElement && el.required) needsYou.push({ label: label || el.name, reason: "Pick an option" });
  }

  return { platform, filled, needsYou, questions, resumeAttached, submitted: false };
}
