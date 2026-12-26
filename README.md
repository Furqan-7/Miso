# Miso: AI job-search automation

Upload a resume once. Miso finds jobs that fit, finds the founder / CTO / hiring manager, checks their email address, writes a personal cold email that ties your best project to their product, sends it from **your own** mailbox at a good time in their time zone once you've approved it, follows up on day 3 / 7 / 14, sorts the replies, and tracks everything to the offer.

There are two ways to use it, both made from the code you see here:

| | On your laptop | Online |
|---|---|---|
| Price | Free. You pay the AI company for what you use, with a daily limit you set | $12 a month, with a trial of 10 AI emails |
| AI | Your own key for Claude, OpenAI or Gemini | Included |
| Your data | Stays on your computer | On our server. The text of an email goes a day after it was sent or read, and resumes are encrypted |
| Works while your laptop is closed | No. It catches up when it wakes | Yes |
| Account | None | Yes |

The installers and the online version aren't out yet. [The website](https://miso-wine.vercel.app) says what's ready.

**Stack:** Node.js + TypeScript (Express 5, Drizzle ORM, PostgreSQL, BullMQ on Redis) for the API · Next.js 16 + TypeScript + Tailwind CSS 4 for the web app · Claude, OpenAI or Gemini for AI · Electron for the laptop · a Manifest V3 Chrome extension.

## Install

**Windows** 10 or later · **Mac** with macOS 13 or later · **Linux**, 64-bit, with a desktop

1. Download the file for your computer from the [newest release](https://github.com/Furqan-7/Miso/releases/latest). If there isn't one yet, [run it from the source code](#run-it-from-the-source-code).
2. Open it. The database comes along, and Miso opens in your browser. The installers aren't signed with Apple and Microsoft yet, so your computer asks the first time:
   - **Windows:** press **More info**, then **Run anyway**.
   - **Mac:** drag Miso into Applications and open it. After the warning, go to System Settings → Privacy & Security, scroll down and press **Open Anyway**.
   - **Linux:** `sudo apt install ./Miso-Linux.deb`, or make the AppImage executable (`chmod +x Miso-Linux.AppImage`) and start it.
3. Add your AI key and connect a mailbox. Miso explains both on its pages. Gmail and most other mailboxes connect with an app password.

Miso keeps running in the menu bar or next to the clock while your laptop is awake. It looks for a new version twice a day and says there when one is ready. On a Mac you download it yourself until the app is signed.

| | |
|---|---|
| Your data | `%LOCALAPPDATA%\Miso` on Windows, `~/Library/Application Support/Miso` on a Mac, `~/.local/share/miso` on Linux. Removing the app leaves it there. Anybody who can use your account on this computer can read it, so lock your screen and encrypt your disk |
| At most | 100 emails a day, so that your mailbox isn't taken for a spammer's. That's a safety limit, not a plan |
| Different there | No open tracking. People unsubscribe by answering instead of with a button, and a page you make for a company goes along as a PDF |
| Never | A free Gemini key: people at Google may read what it sends, your resume included ([Google's terms](https://ai.google.dev/gemini-api/terms)). Miso warns you about it |

### Run it from the source code

You need [Node](https://nodejs.org) 22.18 or later, [pnpm](https://pnpm.io/installation) and git. No database, no Docker.

```bash
git clone https://github.com/Furqan-7/Miso.git && cd Miso
```

```bash
pnpm install
```

```bash
pnpm laptop
```

It builds everything, which takes a few minutes, and then prints a link that opens Miso in your browser. Leave the terminal open while you use it, and press Ctrl+C to stop. It works like the installed one and shares its data; to keep the data somewhere else, set `MISO_HOME` to a folder. To start it again without building, run `node desktop/app/run.mjs`.

## Run it for others

[deploy/README.md](deploy/README.md) sets up the online version on a server of your own: https, payments, nightly copies, and Google's approval for Gmail.

## Project structure

```
backend/                 Express + TypeScript API and background worker  (port 3001)
  src/index.ts           starts the API (applies migrations first)
  src/app.ts             Express app: middleware + routers
  src/worker.ts          BullMQ worker: sending, discovery, reminders, digests, reports
  src/tasks.ts           what the worker does, and when
  src/routes/            HTTP routes (auth, profile, jobs, companies, outreach, inbox, crm, mailboxes…)
  src/ingest/            job sources (Greenhouse, Lever, Ashby, Workable, HN, YC, X, RSS…) + discovery
  src/services/          domain logic: people finder, writer, sequencer, dispatch, replies, deliverability…
  src/lib/               auth, llm + ai/ (Claude, OpenAI, Gemini), http (SSRF-safe fetch), storage, rate limit, logger…
  src/config/            environment variables
  src/laptop.ts          what's different on a laptop: its own clock, no worker, no Redis
  test/                  vitest unit + integration tests (real Postgres, pretend Gmail, Outlook, AI companies and Stripe)
  Dockerfile
frontend/                Next.js App Router + Tailwind  (port 3000)
  app/                   pages: (app)/dashboard, jobs, outreach, campaigns, inbox, tracker, network, analytics…
  app/(app)/AppShell.tsx signed-in layout (sidebar, notifications, pause switch)
  app/components/        by feature: site/ (landing page), auth/, jobs/, outreach/, inbox/… + common.tsx, ui/
  app/hooks/             useApi, useAction, useSend…
  app/services/api.ts    the only place that calls the API (via the /backend proxy)
  app/types/             API response types
  e2e/                   Playwright tests (app + extension)
  Dockerfile
db/                      Drizzle schema, migrations and client  (import from "db", "db/schema")
shared/                  pure TypeScript used by both sides: scoring, dedupe, scam, ghost-job & spam checks,
                         the check before every send, email patterns, time zones, reply classification…
extension/               Chrome extension (popup, page reader, form filler) → pnpm build:extension
desktop/                 Miso for the laptop: packs server, website and PostgreSQL, makes the installers
deploy/                  Miso for others: one server with https, database, worker and backups
docker-compose.yml       Postgres + Redis + API + worker + web, to try things out
```

`MISO_EDITION` decides which Miso runs: `cloud` (accounts, plans, colleges) or `local` (one person, their own AI key). The same setting is needed when the website is built.

The browser only talks to the Next.js app. Requests to `/backend/*` are proxied to the Express API (`BACKEND_URL`, default `http://localhost:3001`, needed both when you build and when you start), so the session cookie stays first-party.

## Work on the code

Requirements: Node 22.18+, pnpm, PostgreSQL 16, Redis 7 (or `docker compose up -d`).

```bash
pnpm install
cp backend/.env.example backend/.env       # defaults work for local dev
docker compose up -d db redis               # Postgres + Redis (skip if you run them yourself)
pnpm db:migrate
pnpm db:seed                                # demo account: demo@jobpilot.dev / demo12345
pnpm dev                                    # frontend :3000, backend :3001, worker
```

Open http://localhost:3000. Without any API keys, everything works using rule-based fallbacks, and the **test mailbox** (Settings → Mailboxes → "Add a test mailbox") captures emails instead of sending them, so you can try the full flow safely. Add `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY` to switch every AI feature on; `pnpm ai:compare` writes the same emails with each of them, side by side, with what they cost. Links from account emails (confirm your address, reset your password) are printed in the API's log until you set `RESEND_API_KEY`.

Without Redis you can still run sending and reminders inside the API: `RUN_SCHEDULER_INLINE=true pnpm --filter backend dev`.

Everything in Docker instead: `docker compose up --build`, then open http://localhost:3000.

## Tests

```bash
pnpm test                                   # shared + backend
pnpm --filter backend test                  # needs Postgres; uses database jobpilot_test
pnpm test:e2e                               # Playwright: the app (needs a running, seeded stack) + the extension
pnpm typecheck && pnpm lint                 # TypeScript everywhere, ESLint on the frontend
```

The backend suite runs the real HTTP app against a real Postgres, with a pretend internet (`test/web.ts`) and pretend Gmail and Outlook servers (`test/mailServer.ts`), AI companies (`test/aiServers.ts`) and Stripe (`test/stripeServer.ts`) that can be slow, refuse, lose an answer or crash halfway. Nothing leaves the machine.

- `sending`, `replies`, `addresses`, `security`, `discovery`, `features`, `api`, `fixes`, `units`: what each part must do, with regression tests for the bugs found along the way.
- `never`: random clicks, delays, crashes and answers, checked after every step against the rules that must always hold: never the same email twice, never after a reply, never after cancel or pause, never outside hours, never over a limit. Longer run: `NEVER_SEEDS=200 pnpm --filter backend exec vitest run test/never.test.ts`.
- `ai`, `plans`, `billing`, `texts`: the three AI companies and what they may cost, trial and limits, payments, and that email texts go when they should.
- `laptop`, `mailbox`: one person without an account, waking up, and mailboxes with an app password.
- `migration`: an old database, with the kind of data real ones hold, upgrades without losing anything.
- `desktop/test`: the packed laptop version starts, survives a power cut, updates its database and starts only once. [GitHub](.github/workflows/installers.yml) runs it on Windows, Mac and Linux, also with the finished installers.
- `frontend/e2e`: the main paths through the app in a browser, and the extension on copies of Greenhouse, Lever, Ashby and Workable forms.

## Feature map

| # | Feature | Where |
|---|---------|-------|
| 1 | Resume PDF → skills, projects, experience, education (the AI reads the PDF; text parser fallback) | `backend/src/services/resume.ts`, `shared/src/resumeParser.ts` |
| 1 | GitHub (repos, languages, topics), portfolio, LinkedIn link | `backend/src/services/enrich.ts` |
| 1 | Fresher/experienced, years, target roles, work mode, cities, stipend/CTC, company size, industries, employment type | onboarding: `frontend/app/onboarding`, `backend/src/routes/profile.ts` |
| 1 | Writing-style sample → style profile used by the writer | `enrich.ts` (`analyzeWritingStyle`), `writer.ts` |
| 2 | Greenhouse, Lever, Ashby, Workable, Remotive, RemoteOK, HN "Who's Hiring", YC hiring companies, X hiring posts | `backend/src/ingest/sources.ts` |
| 2 | Funding news (TechCrunch, Crunchbase News, Inc42 RSS) → "newly funded" flags | `sources.ts` (`parseFundingRss`), dashboard |
| 2 | Cross-platform dedupe, 0–100 match score with reasons, daily feed, scam detection | `shared/src/dedupe.ts`, `shared/src/scoring.ts`, `shared/src/scam.ts`, `backend/src/ingest/index.ts` |
| 2 | **Real or ghost job**: is the posting still up, how old is it, does it keep coming back, and the signs behind the verdict | `shared/src/ghost.ts`, `backend/src/ingest/jobCheck.ts` |
| 3 | People finder: website team pages, GitHub org members, job posts, optional Apollo / Hunter | `backend/src/services/people.ts` |
| 3 | Email pattern detection (from commit emails / known addresses), candidates, MX + SMTP check, confidence | `shared/src/emailPatterns.ts`, `backend/src/services/emailVerify.ts` |
| 3 | **Warm introductions**: import your LinkedIn connections file, see who you know at a company, and get the message to ask them | `backend/src/services/intros.ts`, `shared/src/connections.ts`, `frontend/app/(app)/network` |
| 3 | **Company reply scores**: how often a company answers, once there's enough to go on | `shared/src/replyScore.ts` |
| 3 | Recent posts (GitHub, blog RSS, X), company research card (product, stack, news, size) | `people.ts` (`fetchRecentPosts`), `research.ts` |
| 4 | Personalised emails, best-project matching, 3 tones, 3–5 subjects, A/B, spam checker, LinkedIn notes/DMs, cover letters | `backend/src/services/writer.ts`, `shared/src/templates.ts`, `shared/src/spam.ts` |
| 4 | **Every claim traced** to a line in the resume or a page Miso read, with the source next to the sentence; what can't be traced is taken out | `writer.ts`, `shared/src/facts.ts` |
| 4 | **Truthful tailored resume** for each job: reorders and rewords what's in your resume, lists every change and what's missing, never adds skills | `backend/src/services/tailor.ts`, `resumePdf.ts` |
| 4 | **Apply and email together**: the answers for the application form, the tailored resume and the email to the hiring manager in one place | `backend/src/services/applyKit.ts`, `extension/fill.js` |
| 4 | **Proof-of-work page** for one company, private until you publish it | `backend/src/services/proof.ts`, `/for/[slug]` |
| 5 | Sending through Gmail / Outlook sign-in or any mailbox with an app password, recipient-time-zone scheduling, day 3/7/14 follow-ups that stop on reply, daily limits, random gaps, bulk campaigns, one-click pause | `backend/src/services/mail/`, `dispatch.ts`, `sequencer.ts`, `followups.ts`, `shared/src/timezone.ts`, `shared/src/sending.ts` |
| 5 | **The check before every send**, holds with a reason, five-minute undo, autopilot that has to be earned | `shared/src/sendGate.ts`, `backend/src/services/gate.ts`, `shared/src/autopilot.ts` |
| 6 | "Email health": SPF / DKIM / DMARC checks + setup guides, warm-up ramp, bounce handling + suppression list, inbox placement tests, health score | `backend/src/services/deliverability.ts`, `replies.ts`, `frontend/app/(app)/deliverability` |
| 7 | Replies from Gmail Pub/Sub and Outlook Graph webhooks, plus a look into each mailbox about once an hour and before every follow-up; reply classification, suggested replies, Cal.com / Google Calendar links, push + email + WhatsApp notifications | `backend/src/routes/inbox.ts`, `backend/src/services/sync.ts`, `replies.ts`, `notify.ts` |
| 8 | Kanban (Found → Emailed → Replied → Interview → Offer → Rejected), notes, reminders, timeline, manual applications | `backend/src/routes/crm.ts`, `frontend/app/(app)/tracker` |
| 9 | Interview prep pack (company brief, likely questions, STAR stories from your projects, questions to ask), stipend/salary negotiation tips | `backend/src/services/prep.ts` |
| 10 | Open / reply rates per template, subject, role, company size, contact role, tone, step; A/B significance; weekly report; AI suggestions | `backend/src/services/analytics.ts`, `shared/src/insights.ts`, `frontend/app/(app)/analytics` |
| 11 | Chrome extension: fills in application forms (you press submit), finds who to email and drafts the message, on the page you're looking at | `extension/`, `backend/src/routes/extension.ts` |
| 11 | Alumni referral finder, public profile page, trial and Pro limits, College plan with admin dashboard and invite codes | `people.ts` (`referralCandidates`), `/p/[slug]`, `shared/src/plans.ts`, `backend/src/routes/org.ts` |
| 12 | Accounts: Google sign-in, confirmed address, password reset, two-step sign-in, sign out everywhere, download or delete everything | `backend/src/routes/auth.ts`, `account.ts`, `backend/src/services/accounts.ts` |
| 12 | Payments through Stripe: checkout, cancelling, a week of grace for failed cards | `backend/src/services/billing.ts`, `backend/src/routes/billing.ts` |
| 12 | Emails' texts leave the server after a day; resumes and waiting emails are encrypted | `backend/src/services/texts.ts`, `db/src/secret.ts` |
| 12 | Laptop version: one person, own AI key with a daily limit, own mailbox | `desktop/`, `backend/src/laptop.ts`, `backend/src/routes/ai.ts` |
| 12 | Admin page for whoever runs Miso: stop all sending, AI spending, worker status, college requests | `backend/src/routes/admin.ts`, `frontend/app/(app)/admin` |

## What needs your own setup (honest limits)

For a server, [deploy/README.md](deploy/README.md) goes through all of this step by step.

- **Production settings**: with `NODE_ENV=production` the API refuses to start until `JWT_SECRET` and `ENCRYPTION_KEY` are your own (32+ characters, different from each other) and both addresses use https. Set `RESEND_API_KEY` + `MAIL_FROM` for account emails, `ADMIN_EMAILS` for the admin page, `AI_DAILY_BUDGET_USD` for the most all users together may spend on AI in a day, and `TRUST_PROXY` to the number of web servers in front of the API. Everything is explained in `backend/.env.example`.
- **Real sending** needs a Google Cloud OAuth client (Gmail API) and/or an Azure app registration (Microsoft Graph with `Mail.Send`, `Mail.ReadWrite`, `User.Read`, `offline_access`). Set redirect URIs to `$API_URL/api/oauth/google/callback` and `$API_URL/api/oauth/microsoft/callback`.
- **Google's approval**: Miso reads Gmail to see replies (`gmail.readonly`), which Google calls a restricted scope. Before strangers can connect Gmail you need Google's OAuth verification and a yearly security assessment. Until then only the test users you list can. Gmail's rules also forbid unsolicited commercial mail, and new rules for AI agents take effect on 1 February 2027: check whether they cover you.
- **Faster replies** need a Pub/Sub topic with `gmail-api-push@system.gserviceaccount.com` as publisher, plus a push subscription to `$API_URL/api/webhooks/gmail?token=<GOOGLE_PUBSUB_VERIFICATION_TOKEN>`. Outlook uses Graph change notifications (renewed by the worker), so `API_URL` must be publicly reachable over HTTPS. Without either, the worker finds replies about once an hour.
- **LinkedIn and Wellfound** have no public APIs and forbid scraping, so Miso doesn't scrape them. Jobs and people from those sites come in through the Chrome extension (it reads the page you're looking at) or manual entry. LinkedIn messages are generated for you to copy and send yourself. **X** posts use the official API (`X_BEARER_TOKEN`). **YC** uses the community yc-oss "hiring companies" dataset; their actual roles come in through their ATS boards.
- **Remotive's terms** forbid showing their jobs only after a sign-up, which is how Miso shows jobs. Ask them before you open Miso to others, or set `DISCOVERY_SKIP=remotive`. Every other source can be left out the same way.
- **SMTP mailbox checks** need outbound port 25, which many cloud hosts block. When blocked, addresses stay "not confirmed", and Miso asks before it writes to one.
- **Payments** need a Stripe account and its three keys. Without them the website says "coming soon", and plans only change with a click outside production (`POST /api/billing/plan`).
- **Terms and privacy**: your company's name, address, emails and governing law go into `frontend/app/components/legal/company.ts`. Have a lawyer read both pages.
- **Signed installers** need a paid Apple developer account and a certificate for Windows. [The workflow](.github/workflows/installers.yml) uses them once their secrets are in the repository.
- **The Chrome extension** isn't in the Web Store yet. Build it with your address (`APP_URL=https://your-miso pnpm build:extension`), publish it, then put its id into `EXTENSION_IDS`. Its form filler was tested on copies of Greenhouse, Lever, Ashby and Workable forms.
- **Mock interviews**: the prep pack produces the question list. Plugging in a mock-interview product (e.g. DevPrep) is left as an integration point.
- **WhatsApp** alerts use Twilio's WhatsApp API (sandbox or an approved sender).

## Sending safety

Every email goes from the user's own mailbox, never a shared server.

**Before each email leaves**, Miso checks it again: right person and company, job still open, address confirmed, no reply or opt-out yet, a good hour for them, under every limit, no leftover placeholders, every claim backed up, nothing that looks like spam. If something is wrong the email is held and the user sees why. A template written because the AI was unavailable never goes out by itself.

**The user stays in charge**

- Everyone starts by approving each email. An approved email waits five minutes, with an Undo.
- Autopilot (Pro, College and on a laptop) unlocks after 10 approved emails with few changes and few bounces, and still shows every tenth one.
- Addresses that couldn't be confirmed need an extra yes. Addresses known not to work are refused.
- One switch stops all of a user's sending; an admin can stop everybody's.

**Limits**

- Caps: trial 15 a day, Pro 80, College 60, on a laptop 100, counted over the last 24 hours.
- Per-mailbox caps and a warm-up: 5 a day at first, about 20% more each day it sends.
- 1.5 to 7 minutes between sends, on weekdays from 9 to 5 where the recipient lives, usually around 10 in the morning.
- A mailbox whose health drops may send less. When bounces, complaints or angry replies pile up it pauses itself and says why.
- One person per company per campaign.

**Being left alone**

- Online: `List-Unsubscribe` on every first email and follow-up, so that mail apps show an unsubscribe button: one click from Gmail (RFC 8058), and a link to our page from Outlook, where Microsoft allows no more. That page asks for confirmation, so corporate link scanners can't unsubscribe people by accident. The link keeps working after the sender has closed their account.
- On a laptop there's no page to open, so the button in the mail app writes an email to the sender instead, and Miso treats it like any other "please stop".
- Whoever unsubscribes, or clearly answers that they don't want more, is never emailed by any user of that server again. A laptop only knows about its own emails.

## Security notes

- Every server-side fetch of a user-supplied URL (portfolio, company site, careers page) is checked against private, loopback and link-local addresses on every redirect hop (SSRF protection).
- Sign-in, sign-up, password resets and codes are rate-limited in Postgres, so the limits hold across several API processes.
- Sessions can be ended everywhere at once, and end by themselves after a password change. The extension gets a short sign-in of its own that opens only the extension's routes.
- Mailbox tokens, AI keys, two-step secrets, resumes and the texts of emails are encrypted at rest (AES-256-GCM); passwords are hashed.
- On a laptop Miso answers only the computer it runs on, and opening it from the menu or the terminal signs you in with a link that works once.
- Text from web pages, job posts and replies is marked as untrusted for the AI, and nothing it writes is sent without the checks above.
- Companies and people found in public sources are shared across accounts so research isn't repeated. People a user adds are visible to that user only.

## Useful scripts

| Command | What it does |
|---|---|
| `pnpm dev` | backend + worker + frontend with reload |
| `pnpm laptop` | build and start Miso for this computer |
| `pnpm ai:compare` | the same emails written by every AI you have a key for |
| `pnpm build` | Type-check shared and db, bundle the backend (`backend/dist`), build the frontend |
| `pnpm typecheck` · `pnpm lint` | TypeScript across all packages · ESLint on the frontend |
| `pnpm db:generate` | Generate a migration in `db/migrations` after editing `db/src/schema.ts` |
| `pnpm db:migrate` / `pnpm db:seed` | Apply migrations / load demo data |
| `node backend/dist/index.js` · `node backend/dist/worker.js` | Production API and worker |
| `APP_URL=https://… pnpm build:extension` | Package the extension for your address into `extension/dist/chromium` |

Load the extension: open `chrome://extensions`, enable Developer mode, click **Load unpacked**, and pick the `extension/` folder (or `extension/dist/chromium`). Click its icon and choose **Sign in**: you sign in on the website, never in the extension. Set the address in its settings if it isn't `http://localhost:3000`.

## Take part

Found something that doesn't work, or miss something? [Tell us](https://github.com/Furqan-7/Miso/issues/new/choose). We don't take code from others yet: [CONTRIBUTING.md](CONTRIBUTING.md) says why. Security problems go to us [in private](SECURITY.md).

## Licence

Miso is free software under the [GNU Affero General Public License, version 3](LICENSE). Use it, change it and pass it on. If you pass on a changed version, or let others use one over the internet, offer them its source code under the same licence.
