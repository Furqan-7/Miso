# Publishing the browser extension

One codebase, three stores. Build the store packages locked to your production address:

```bash
EXTENSION_WEB_URL=https://app.example.com node extension/build.mjs
```

This writes `extension/dist/jobpilot-chromium-<version>.zip` (Chrome Web Store, Microsoft Edge Add-ons)
and `extension/dist/jobpilot-firefox-<version>.zip` (Firefox Add-ons), and restricts the extension's host
permission to your app's address only. Without `EXTENSION_WEB_URL` the build asks for every https site,
which stores review much more slowly. Raise `version` in `extension/manifest.json` for every upload.

> Before the first upload: the form filler (`extension/autofill.js`) is built and tested but has no button in
> the popup yet (that is a UI decision still open). Publish once it does, or drop the form-filling lines from
> the listing below.

## Accounts (one-time)

| Store | Sign up | Fee | Review time |
|---|---|---|---|
| Chrome Web Store | chrome.google.com/webstore/devconsole | USD 5 once | 1–3 days, longer on first submission |
| Edge Add-ons | partner.microsoft.com → Microsoft Edge program | free | up to 7 days |
| Firefox Add-ons (AMO) | addons.mozilla.org/developers | free | minutes (automatic) to a few days |

Chrome asks for a verified publisher email and, for a trader (anyone selling a paid service), your
business address and phone number, which are shown publicly on the listing.

## Listing text

**Name:** JobPilot

**Short description (132 characters max):**
> Find the right person to email on any careers page, write a personal note, and fill job applications with your details.

**Full description:**
> JobPilot is the companion to your JobPilot account (jobpilot.app).
>
> On a job post or company website, click the JobPilot button to:
> • find the hiring manager or recruiter for that role, with a verified email address;
> • get a short, personal email drafted from your profile, ready to edit and send;
> • fill the application form on Greenhouse, Lever, Ashby, Workable and most other job sites with your name,
>   contact details, links and resume, and suggest answers to the written questions.
>
> You stay in control: JobPilot never submits an application for you, never overwrites what you have typed,
> and leaves sensitive questions (visa status, salary, gender, ethnicity, disability, veteran status) for you to answer.
> The extension only reads a page when you click its button.
>
> A free JobPilot account is required.

**Category:** Productivity (Chrome) / Productivity (Edge) / Search Tools or Other (Firefox)

**Screenshots (1280×800, at least one):** the popup on a job page with the found contact; the drafted email;
an application form after autofill showing the "needs you" list. Use a demo account, no real personal data.

**Small promo tile (440×280):** logo + "Reach the hiring manager, not the pile".

## Privacy practices form (Chrome) — answers

**Single purpose:**
> Help the user apply to jobs: identify the company and role on the current page, find the right contact,
> draft an outreach email, and fill application forms with the user's own details.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `activeTab` | Reads the job post or company page the user is on, only after they click the extension button. |
| `scripting` | Runs the page reader and the form filler in the current tab, only after the user clicks. |
| `storage` | Keeps the user's sign-in token and app address on their device. |
| Host permission (app address) | Talks to the user's JobPilot account (the API behind the web app). |

**Remote code:** No, all code is in the package.

**Data usage (tick these):**
- Personally identifiable information: yes (the user's own profile, used to fill forms)
- Authentication information: yes (sign-in token, stored locally)
- Website content: yes (text of the page the user chose to capture)
- Everything else: no

**Certifications (all three must be true and are):** not sold to third parties; not used for purposes unrelated
to the single purpose; not used for creditworthiness or lending.

**Privacy policy URL:** `https://app.example.com/privacy` (draft text: [legal/privacy-policy.md](legal/privacy-policy.md)).

## Firefox specifics

- The add-on id comes from `FIREFOX_ADDON_ID` (default `extension@jobpilot.app`); never change it after the first upload.
- The manifest declares `data_collection_permissions` (personally identifying info, website content) as Firefox now requires.
- AMO may ask for source code: the extension is not minified or bundled, so the uploaded zip is the source.

## Edge specifics

Upload the **chromium** zip unchanged. Edge asks for the same privacy answers and a support contact.

## Before each release

```bash
pnpm --filter frontend exec playwright test e2e/extension.spec.ts --trace off
```

Then load `extension/dist/chromium` unpacked, sign in against production and try one Greenhouse and one
Lever application page.
