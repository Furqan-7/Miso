/**
 * Runs inside the page (chrome.scripting.executeScript). Fills in an application form with the user's own
 * details and attaches the resume. It writes only into empty boxes whose meaning is clear, leaves every
 * question about the person (visa, pay, gender, consent) to them, and never presses submit.
 * It must stand on its own: no imports, nothing from outside. With `dry` it only looks.
 */
export async function fillForm({ fields = {}, coverLetter = "", resume = null, dry = false }) {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const textOf = (ids) => (ids || "").split(/\s+/).map((id) => clean(id && document.getElementById(id)?.textContent)).filter(Boolean).join(" ");
  const groupOf = (el) => {
    const group = el.closest('fieldset, [role="group"], [role="radiogroup"]');
    return clean(group?.querySelector(":scope > legend")?.textContent) || textOf(group?.getAttribute("aria-labelledby")) || clean(group?.getAttribute("aria-label"));
  };
  /** What a part of the page says, without the choices and buttons in it. */
  const wordsOf = (part, answers = []) => {
    const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    let words = "";
    while (texts.nextNode()) {
      const at = texts.currentNode.parentElement;
      if (!at.closest("select, button, textarea, script, style") && !answers.some((a) => a.contains(at))) words += ` ${texts.currentNode.data}`;
    }
    return clean(words);
  };
  /** The part of the page with the question for these boxes, when nothing ties the two together. Not one that holds other boxes too. */
  const askedIn = (boxes) => {
    const answers = boxes.flatMap((x) => [...(x.labels ?? [])]);
    let part = boxes[0].parentElement;
    for (let i = 0; part && i < 6; i++, part = part.parentElement) {
      if ([...part.querySelectorAll("input, textarea, select")].some((x) => x.type !== "hidden" && !boxes.includes(x))) return null;
      if (boxes.every((x) => part.contains(x)) && wordsOf(part, answers).length > 3) return { words: wordsOf(part, answers), part };
    }
    return null;
  };
  /** The question as the user reads it. */
  const labelOf = (el) => {
    const label = [...(el.labels ?? [])].map((l) => wordsOf(l.querySelector(".application-label") ?? l)).join(" ").trim();
    const own = label || textOf(el.getAttribute("aria-labelledby")) || clean(el.getAttribute("aria-label"));
    const hint = clean(el.placeholder);
    // "Type your response" says nothing about the question
    return own || (hint && !/^(?:type|enter|start|search|select|choose|write|your (?:answer|response|text))\b/i.test(hint) ? hint : askedIn([el])?.words || hint);
  };
  const bare = (label) => clean(label.replace(/[*✱]|\((?:required|optional|if any|if applicable)\)|\b(?:required|optional)$/gi, " ").replace(/[:?.\s]+$/, ""));
  const machine = (el) => [el.name, el.id, el.dataset.ui, el.dataset.qa].filter(Boolean);

  // ---- What each box is for. The form's own names first, then the words beside the box.
  const NAMES = {
    fullName: /^(?:name|full_?name|candidate_?name|_systemfield_name)$/i,
    firstName: /^(?:first_?name|fname|given_?name)$/i,
    lastName: /^(?:last_?name|lname|family_?name|surname)$/i,
    email: /^(?:e-?mail|email_?address|_systemfield_email)$/i,
    phone: /^(?:phone|phone_?number|mobile|telephone|input_phone|_systemfield_phone)$/i,
    linkedin: /^(?:urls\[linkedin\]|linkedin(?:_?(?:url|profile))?)$/i,
    github: /^(?:urls\[github\]|github(?:_?(?:url|profile))?)$/i,
    portfolio: /^(?:urls\[portfolio\]|portfolio(?:_?url)?)$/i,
    currentCompany: /^(?:org|current_?company)$/i,
    coverLetter: /^cover_?letter(?:_text)?$/i,
  };
  const AUTOCOMPLETE = { name: "fullName", "given-name": "firstName", "family-name": "lastName", email: "email", tel: "phone", organization: "currentCompany", "organization-title": "currentTitle" };
  const link = (site) => new RegExp(`^(?:(?:please )?(?:share|add|enter|provide|link to) )?(?:your |a link to your |the url (?:to|of) your )?${site}(?:[ /-]*(?:profile|url|link|page|account|address|username|handle|website))*$`, "i");
  const NOW = "(?:current|present|latest|last|most recent)(?: ?(?:or|/) ?(?:latest|last|most recent|previous))?";
  const LABELS = {
    fullName: /^(?:your |candidate |applicant )?(?:full |legal |full legal |complete )?name$|^(?:first (?:and|&) last|name and surname|first name (?:and|&) last name)(?: name)?$/i,
    firstName: /^(?:your |legal )?(?:first|given)[ -]name$/i,
    lastName: /^(?:your |legal )?(?:last|family)[ -]name$|^surname$/i,
    email: /^(?:(?:confirm|re-?enter|repeat) )?(?:your |contact |personal )?e-?mail(?: address| id)?$/i,
    phone: /^(?:your |contact )?(?:phone|mobile|cell|telephone|contact)(?: phone)?(?: (?:number|no))?$/i,
    linkedin: link("linked ?in"),
    github: link("git ?hub"),
    portfolio: link("(?:portfolio|personal (?:web ?)?site|website|blog|portfolio (?:or|and|/|&) (?:personal )?website|website (?:or|and|/|&) portfolio)"),
    currentCompany: new RegExp(`^(?:your )?${NOW} (?:company|employer|organi[sz]ation)(?: name)?$`, "i"),
    currentTitle: new RegExp(`^(?:your )?${NOW} (?:job )?(?:title|role|position|job|designation)$`, "i"),
    school: /^(?:your )?(?:school|university|college|college or university|university or college|university\/college|college\/university)(?: name)?$/i,
    degree: /^degree$/i,
    yearsExperience: /^(?:total )?(?:number of )?years of (?:total |professional |work )?experience$/i,
    coverLetter: /^(?:your |write a |paste your )?cover(?:ing)? letter$/i,
  };
  // Somebody else's name or address, whatever the box is called
  const NOT_THEIRS = /referr|reference|manager|emergency|parent|guardian|spouse|preferred|pronounc|nick ?name|middle/i;
  const meaning = (el) => {
    const label = bare(labelOf(el));
    const byLabel = label && Object.keys(LABELS).find((k) => LABELS[k].test(label));
    const own = machine(el);
    const key = byLabel || (Object.keys(NAMES).find((k) => own.some((n) => NAMES[k].test(n))) ?? AUTOCOMPLETE[(el.autocomplete || "").split(" ").pop()]);
    const around = `${byLabel ? "" : label} ${groupOf(el)}`;
    if (!key || NOT_THEIRS.test(around) || (key !== "currentCompany" && /compan|employer/i.test(around))) return null;
    return key;
  };

  // ---- Which boxes a person can see and type into. Traps for robots are neither.
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && r.right + scrollX > 0 && r.bottom + scrollY > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !el.closest('[aria-hidden="true"]');
  };
  const typed = (el) => el.matches("textarea") || (el.matches("input") && ["text", "email", "tel", "url", "number", "search"].includes(el.type));
  const picksFromList = (el) => el.getAttribute("role") === "combobox" || /list|both/.test(el.getAttribute("aria-autocomplete") ?? "") || el.getAttribute("aria-haspopup") === "listbox";
  const isResume = (el) => {
    const words = `${machine(el).join(" ").replace(/_/g, " ")} ${labelOf(el)} ${groupOf(el)}`;
    return el.type === "file" && (!el.accept || /pdf|\*/i.test(el.accept)) && /resume|résumé|\bcv\b|curriculum/i.test(words) && !/cover|auto-?fill|parse|import|photo|transcript|portfolio|certificate/i.test(words);
  };

  /**
   * The application form as it is right now, or null: pages redraw their boxes while we're at it.
   * It takes a resume, or asks for a name, an email and more on a page about applying. Not the newsletter, not "Contact us".
   */
  const look = () => {
    const everything = [...document.querySelectorAll("input, textarea, select")].filter((el) => !el.disabled && el.type !== "hidden");
    const formOf = (el) => el.closest("form");
    const looksRight = (form, els) =>
      els.some(isResume) ||
      (els.some((el) => meaning(el) === "email") &&
        els.some((el) => ["fullName", "firstName"].includes(meaning(el))) &&
        els.filter((el) => typed(el) && seen(el)).length > 3 &&
        /\bappl(?:y|ying|ication|icant)\b|\bresume\b|\bcv\b|\bcareers?\b|\bjobs?\b/i.test(`${location.href} ${document.title} ${(form ?? document.body).innerText}`));
    const form = [...new Set(everything.map(formOf))].find((f) => looksRight(f, everything.filter((el) => formOf(el) === f)));
    if (form === undefined) return null;
    const controls = everything.filter((el) => formOf(el) === form);
    const uploads = controls.filter(isResume);
    return {
      controls,
      // The box called "resume" before one that only says so: the other may just read the file
      upload: uploads.find((el) => machine(el).some((n) => /resume|cv/i.test(n))) ?? uploads[0],
      // One box for each answer: a second "Name" further down is somebody else's. Only the email is asked twice.
      boxes: controls
        .filter((el) => typed(el) && seen(el) && !el.readOnly && !picksFromList(el))
        .map((el) => ({ el, key: meaning(el) }))
        .filter(({ el, key }, i, all) => key && (all.findIndex((b) => b.key === key) === i || /^(?:confirm|re-?enter|repeat)/i.test(labelOf(el))))
        // Where the school has to be picked from a list, a degree alone is half an entry
        .filter(({ key }, _, all) => key !== "degree" || all.some((b) => b.key === "school")),
    };
  };
  const before = look();
  if (!before) return { found: false };
  if (dry) return { found: true, boxes: before.boxes.filter((b) => !b.el.value).length, resume: Boolean(before.upload) };

  // ---- Fill in. The resume goes first: some forms read it and fill in boxes themselves.
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const tell = (el, ...events) => events.forEach((name) => el.dispatchEvent(new Event(name, { bubbles: true })));
  const { upload } = before;
  let attached = "none";
  if (upload && resume) {
    if (upload.files.length) attached = "already";
    else {
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.from(atob(resume.base64), (c) => c.charCodeAt(0))], resume.name, { type: "application/pdf" }));
      upload.files = files.files;
      tell(upload, "input", "change");
      await pause(500);
      // Some pages take the file and empty the box, and show the name instead
      attached = upload.files.length || !upload.isConnected || document.body.innerText.includes(resume.name) ? "attached" : "failed";
    }
  }
  const values = { ...fields, coverLetter, yearsExperience: fields.yearsExperience === "0" ? "" : fields.yearsExperience }; // 0 can also mean we don't know
  const written = new Set();
  const fillEmpty = () => {
    for (const { el, key } of look()?.boxes ?? []) {
      const value = values[key];
      if (el.value || !value || (el.maxLength > 0 && value.length > el.maxLength)) continue;
      // The browser's own setter, so frameworks that watch the box notice the change
      Object.getOwnPropertyDescriptor(el.matches("textarea") ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set.call(el, value);
      tell(el, "input", "change", "focusout");
      written.add(`${key} ${labelOf(el)}`);
    }
  };
  fillEmpty();
  await pause(300);
  fillEmpty(); // the page may have redrawn itself
  await pause(100);

  // ---- What's left for the user: questions the form insists on that still have no answer
  const { controls, boxes } = look() ?? before;
  const togetherWith = (el) => controls.filter((x) => x === el || (x.name && x.name === el.name && x.type === el.type));
  const chosen = (el) => el.closest('[class*="control" i]')?.querySelector('[class*="single-value" i], [class*="singleValue" i], [class*="multi-value" i], [class*="multiValue" i]');
  /** Only the question: it comes first, or last after a long introduction. */
  const short = (words) => {
    if (bare(words).length <= 80) return bare(words);
    const parts = words.split(/(?<=[.?!:][*✱]?)(?<!\b(?:e\.g|i\.e|etc|incl|vs)\.)\s+(?=[A-Z])/);
    const question = bare((words.length > 200 && parts.findLast((p) => /[?:][\s*✱]*$/.test(p))) || parts[0]);
    return question.length <= 80 ? question : `${question.slice(0, 79).replace(/[\s,;(–-]+\S*$/, "")}…`;
  };
  const left = new Set();
  for (const el of controls) {
    const choice = ["radio", "checkbox"].includes(el.type);
    const several = choice && (el.type === "radio" || togetherWith(el).length > 1);
    const above = askedIn(several ? togetherWith(el) : [el]);
    const label = (choice && groupOf(el)) || (several && above?.words) || (isResume(el) ? "Resume" : "") || labelOf(el) || groupOf(el);
    const marked = [...(el.labels ?? []), ...(above?.part.querySelectorAll("label, legend") ?? [])].some((l) => /(?<!\bno[nt])(?:^|[\s_-])required/i.test(l.className));
    if (!(el.required || el.getAttribute("aria-required") === "true" || el.closest('[role="radiogroup"][aria-required="true"], fieldset[aria-required="true"]') || marked || /[*✱]\s*$/.test(label))) continue;
    // A box to tick is often drawn by something else, so there it's the question that has to be on the screen
    if (choice ? !(above?.part ?? el.parentElement).checkVisibility({ checkVisibilityCSS: true }) : el.type !== "file" && !seen(el)) continue;
    const done = choice ? togetherWith(el).some((x) => x.checked) || el.closest('[role="group"]')?.querySelector('[aria-pressed="true"]') : el.type === "file" ? el.files.length > 0 || (el === upload && attached === "attached") : Boolean(el.value || (picksFromList(el) && chosen(el)));
    if (!done && bare(label)) left.add(short(label));
  }
  return { found: true, filled: boxes.filter(({ el, key }) => el.value && written.has(`${key} ${labelOf(el)}`)).length, resume: attached, left: [...left] };
}
