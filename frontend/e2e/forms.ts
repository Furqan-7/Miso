/**
 * Small copies of the application forms on the hiring systems the extension fills in. The names, labels and
 * nesting are the real ones (December 2026); the companies and questions are made up.
 */

/** Like React: the page keeps its own copy of every answer, and puts it back if a box changes without telling it. */
const KEEPS_OWN_COPY = `<script>
  const kept = new Map();
  addEventListener("input", (e) => e.target.type !== "file" && kept.set(e.target, e.target.value), true);
  setInterval(() => document.querySelectorAll("input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea").forEach((el) => { const v = kept.get(el) ?? ""; if (el.value !== v) el.value = v; }), 30);
</script>`;
const HIDDEN = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)";

const ghText = (id: string, label: string, o = "") =>
  `<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper"><label id="${id}-label" for="${id}" class="label">${label}</label><input id="${id}" class="input input__single-line" type="text" ${o}></div></div></div>`;
const ghSelect = (id: string, label: string) =>
  `<div class="field-wrapper"><div class="select"><div class="select__container"><label id="${id}-label" for="${id}" class="label select__label">${label}</label><div class="select-shell"><div class="select__control"><div class="select__value-container"><div class="select__placeholder">Select...</div><input id="${id}" class="select__input" role="combobox" aria-autocomplete="list" aria-haspopup="true" aria-required="true" type="text"></div></div></div></div></div></div>`;
const ghFile = (id: string, label: string) =>
  `<div role="group" aria-labelledby="upload-label-${id}" class="file-upload"><div id="upload-label-${id}" class="label upload-label">${label}</div><button type="button">Attach</button><div><label style="${HIDDEN}" for="${id}">Attach</label><input id="${id}" style="${HIDDEN}" type="file" accept=".pdf,.doc,.docx,.txt,.rtf"></div></div>`;

export const greenhouse = `<!doctype html><html><head><title>Job Application for Frontend Engineer at Paperkite</title></head><body>
  <main class="main job-post"><div class="job__header"><h1 class="section-header">Frontend Engineer</h1><div class="job__location">Remote, India</div></div>
  <div class="job__description"><p>You will build our web app with React and TypeScript.</p></div>
  <form id="application-form" class="application--form"><div class="application--questions">
    ${ghText("first_name", 'First Name<span aria-hidden="true">*</span>', 'autocomplete="given-name" aria-required="true"')}
    ${ghText("last_name", 'Last Name<span aria-hidden="true">*</span>', 'autocomplete="family-name" aria-required="true"')}
    ${ghText("preferred_name", "Preferred First Name")}
    ${ghText("email", 'Email<span aria-hidden="true">*</span>', 'autocomplete="email" aria-required="true"')}
    ${ghSelect("country", "Country")}
    <div class="phone-input"><label for="phone">Phone</label><input id="phone" type="tel" autocomplete="tel"></div>
    ${ghFile("resume", 'Resume/CV<span class="required">*</span>')}
    ${ghFile("cover_letter", "Cover Letter")}
    ${ghText("question_101", "LinkedIn Profile")}
    ${ghText("question_102", "Website")}
    ${ghText("question_103", "How did you hear about us? (LinkedIn, a friend...)")}
    ${ghText("question_104", 'What are your salary expectations?<span aria-hidden="true">*</span>', 'aria-required="true"')}
    ${ghSelect("question_105", 'Will you need visa sponsorship?<span aria-hidden="true">*</span>')}
  </div><input type="text" name="website_url" tabindex="-1" style="position:absolute;left:-9999px" autocomplete="off">
  <button type="submit" class="btn">Submit application</button></form></main>
  <form class="newsletter"><label for="news">Email</label><input id="news" type="email"></form>${KEEPS_OWN_COPY}</body></html>`;

const leverText = (label: string, name: string, o = "") => `<li class="application-question"><label><div class="application-label">${label}</div><div class="application-field"><input type="text" name="${name}" ${o}></div></label></li>`;
/** A question the company added: nothing on the page ties it to its box. */
const leverAsk = (kind: string, question: string, answer: string) =>
  `<li class="application-question custom-question"><div><div class="application-label full-width ${kind}"><div class="text">${question}<span class="required">✱</span></div></div><div class="application-field full-width required-field">${answer}</div></div></li>`;
const leverChoice = (name: string, type: string, ...options: string[]) =>
  `<ul data-qa="multiple-choice">${options.map((o) => `<li><label><input type="${type}" name="${name}" value="${o}" required="required"><span class="application-answer-alternative">${o}</span></label></li>`).join("")}</ul>`;
const leverLine = (name: string) => `<input required="required" class="card-field-input" type="text" placeholder="Type your response" value="" name="${name}">`;
export const lever = `<!doctype html><html><head><title>Paperkite - Backend Engineer</title></head><body><div class="page">
  <div class="section page-centered posting-header"><h2>Backend Engineer</h2><div class="posting-categories"><div class="posting-category location">Bengaluru</div></div></div>
  <form id="application-form" method="POST" enctype="multipart/form-data"><h4>Submit your application</h4><ul>
    <li class="application-question resume"><label><div class="application-label">Resume/CV <span class="required">✱</span></div><div class="application-field"><a class="postings-btn">ATTACH RESUME/CV</a><input type="file" name="resume" id="resume-upload-input" class="application-file-input" style="opacity:0;position:absolute" accept=".pdf,.doc,.docx,.txt,.rtf,.odt"></div></label></li>
    ${leverText('Full name<span class="required">✱</span>', "name", "required")}
    ${leverText('Email<span class="required">✱</span>', "email", "required")}
    ${leverText("Phone ", "phone")}
    ${leverText("Current location ", "location", 'id="location-input"')}
    ${leverText("Current company ", "org")}
    ${leverText("LinkedIn URL", "urls[LinkedIn]")}${leverText("Twitter URL", "urls[Twitter]")}${leverText("GitHub URL", "urls[GitHub]")}${leverText("Portfolio URL", "urls[Portfolio]")}${leverText("Other website", "urls[Other]")}
    ${leverAsk("multiple-choice", "Are you legally authorized to work in India?", leverChoice("cards[9f][field0]", "radio", "Yes", "No"))}
    ${leverAsk("textarea", "Tell us about your experience working in a remote or async environment. What challenges have you faced?", '<textarea class="card-field-input" name="cards[9f][field1]" required="required"></textarea>')}
    ${leverAsk("text", "Total Years of experience", leverLine("cards[9f][field2]"))}
    ${leverAsk("text", "Current Compensation (Yearly)", leverLine("cards[9f][field3]"))}
    ${leverAsk("text", "Notice Period (In days)", leverLine("cards[9f][field4]"))}
    ${leverAsk("multiple-select", "Language Skill(s) (Check all that apply)", leverChoice("cards[9f][field5]", "checkbox", "English", "Hindi"))}
    ${leverAsk("multiple-choice", "As part of our commitment to a diverse workplace, we invite you to tell us your gender. It is collected for our records only, e.g. to see whom we reach, and has no part in any decision about your application. Only few people can see your answer.  Please select the option that best describes your gender:", leverChoice("cards[9f][field6]", "radio", "Male", "Female", "Prefer not to disclose"))}
    ${leverAsk("dropdown", "How did you get to know about this role?", '<div class="application-dropdown"><select name="cards[9f][field7]" required=""><option value="">Select...</option><option value="Linkedin">Linkedin</option></select></div>')}
    <div style="display:none">${leverAsk("multiple-choice", "What is your age group?", leverChoice("surveysResponses[1][field0]", "radio", "18-20", "21-29"))}</div>
    <li><label><div class="application-label">Additional information</div><textarea name="comments" id="additional-information"></textarea></label></li>
    <li><label><input type="checkbox" name="consent[marketing]" required>Yes, Paperkite can contact me about future jobs</label></li>
  </ul><button id="btn-submit" type="button">Submit application</button></form></div></body></html>`;

const ashbyField = (id: string, label: string, required = false) =>
  `<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title${required ? " _required" : ""}" for="${id}">${label}</label><input id="${id}" name="${id}" type="text" placeholder="Type here..." ${required ? "required" : ""}></div>`;
const ashbyYesNo = (id: string, label: string) =>
  `<div class="ashby-application-form-field-entry"><label class="_heading _required_f7cvd_91 ashby-application-form-question-title" for="${id}">${label}</label><div role="group" class="ashby-application-form-input-yesno"><button type="button" aria-pressed="false" data-option="yes">Yes</button><button type="button" aria-pressed="false" data-option="no">No</button><input type="checkbox" style="${HIDDEN};opacity:0" tabindex="-1" name="${id}"></div></div>`;
/** No <form> at all, and a second upload box that only reads the file */
export const ashby = `<!doctype html><html><head><title>Data Engineer @ Paperkite</title></head><body><div id="root"><h1 class="ashby-job-posting-heading">Data Engineer</h1>
  <div id="job-application-form"><div class="ashby-application-form-autofill-pane"><p>Upload your resume here to autofill key application fields.</p><label>Upload file<input type="file"></label></div>
  <div class="ashby-application-form-container">
    ${ashbyField("_systemfield_name", "Name", true)}
    ${ashbyField("_systemfield_email", "Email", true)}
    <div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title" for="_systemfield_resume">Resume</label><input id="_systemfield_resume" type="file" style="display:none" required></div>
    ${ashbyField("ab317b70-8cd9-49f7-9d90-25dc8837a521", "Phone Number")}
    ${ashbyField("bb317b70-8cd9-49f7-9d90-25dc8837a522", "What's your GitHub username, and why do you like open source?")}
    ${ashbyField("cb317b70-8cd9-49f7-9d90-25dc8837a523", "Link to your LinkedIn profile")}
    <div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title" for="cover">Cover letter</label><textarea id="cover"></textarea></div>
    ${ashbyYesNo("db317b70-8cd9-49f7-9d90-25dc8837a524", "Will you be able to work from our Pune office at least three days a week, in line with how all of our teams work?")}
    <div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title" for="edu">Education History</label><div><label>School</label><input placeholder="Search schools..." role="combobox" aria-autocomplete="list" aria-haspopup="listbox"><label for="deg">Degree</label><input id="deg"></div></div>
    <fieldset><legend>Your manager</legend><label for="m1">Name</label><input id="m1" type="text"><label for="m2">Email</label><input id="m2" type="text"></fieldset>
  </div><button type="button">Submit Application</button></div></div>${KEEPS_OWN_COPY}</body></html>`;

const workableField = (name: string, label: string, type = "text", required = true) =>
  `<div><label for="input_${name}_1"><span id="${name}_label">${required ? "<strong>*</strong> " : ""}${label}${required ? "" : " (Optional)"}</span></label><input id="input_${name}_1" name="${name}" data-ui="${name}" type="${type}" aria-labelledby="${name}_label" ${required ? 'aria-required="true" required' : ""}></div>`;
export const workable = `<!doctype html><html><head><title>Product Engineer - Paperkite</title></head><body><main><h1 data-ui="job-title">Product Engineer</h1>
  <form data-ui="application-form"><section><p>Import your resume to autofill</p><input type="file" data-ui="autofill-computer" aria-label="Import resume from"></section>
    ${workableField("firstname", "First name")}${workableField("lastname", "Last name")}${workableField("email", "Email", "email")}${workableField("headline", "Headline", "text", false)}${workableField("phone", "Phone", "tel", false)}${workableField("address", "Address")}
    <div><span id="resume_label"><strong>*</strong> Resume</span><input type="file" data-ui="resume" id="input_files_input_1" aria-labelledby="resume_label" accept=".pdf,.doc,.docx" required></div>
    <div><label for="gh"><span id="CA_1_label">Github profile (Optional)</span></label><textarea id="gh" name="CA_1" data-ui="CA_1" aria-labelledby="CA_1_label"></textarea></div>
    <label for="cl">Cover letter (Optional)</label><textarea id="cl" name="cover_letter" data-ui="cover_letter"></textarea>
  </form></main></body></html>`;

/** The company's own careers page, with the form in a frame that belongs to Greenhouse */
export const embedded = `<!doctype html><html><head><title>Careers | Paperkite</title><meta property="og:site_name" content="Paperkite"></head><body><h1>Join us</h1>
  <iframe id="grnhse_iframe" src="https://job-boards.greenhouse.io/embed/job_app?for=paperkite&token=4012"></iframe></body></html>`;

/** What a page tells search engines about the posting on it */
export const jsonLd = (posting: object) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "JobPosting", ...posting })}</script>`;
