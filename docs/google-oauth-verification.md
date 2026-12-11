# Google OAuth verification

Until the app is verified, Google shows an "unverified app" warning and caps the app at 100 test users.
JobPilot asks for two kinds of access, verified separately:

| Scope | Used for | Google's category | What verification needs |
|---|---|---|---|
| `openid`, `email`, `profile` | "Continue with Google" sign-in | non-sensitive | brand verification only (logo, domain, privacy policy) |
| `gmail.send` | sending the user's outreach from their own address | **sensitive** | brand verification + scope justification + demo video |
| `gmail.readonly` | spotting replies to that outreach so follow-ups stop and the user is told | **restricted** | all of the above + an annual **CASA** security assessment by an approved lab |

Sign-in and mailbox connection use the same OAuth client but ask at different times: sign-in asks only
for `openid email profile`; Gmail scopes are asked only when the user clicks **Connect Gmail**.

## Plan the order

1. **Now**: verify the brand with only the sign-in scopes. Takes a few days. This removes the warning for sign-in.
2. **Launch option A (fast)**: add `gmail.send` only and ship reply tracking for Outlook users (Microsoft has
   no equivalent review). Gmail users would mark replies themselves, which needs a "Mark as replied" control
   on the outreach screen (not built yet: it is a UI change). Sensitive-scope review usually takes 1–4 weeks.
3. **Launch option B (complete)**: add `gmail.readonly` too and go through CASA. Budget 4–8 weeks and a fee
   (a Tier 2 assessment by an authorized lab currently costs from roughly USD 500 to several thousand a year).
   Restricted scopes must be re-assessed every 12 months.

Option A is recommended for launch; apply for `gmail.readonly` once there are paying users.
(Option A needs a small code change: drop `gmail.readonly` from `GOOGLE_SCOPES` in
`backend/src/services/mail/providers.ts` and skip the Gmail watch when the scope wasn't granted.)

## Before you apply (checklist)

- [ ] Domain verified in Google Search Console for the app's domain, owned by the Google Cloud project owner.
- [ ] OAuth consent screen: app name "JobPilot", logo (120×120), support email, app home page, privacy policy
      and terms URLs on the **same verified domain**, authorized domains listed.
- [ ] Privacy policy is public, mentions Google user data by name and contains the Limited Use statement below
      (draft: [legal/privacy-policy.md](legal/privacy-policy.md)).
- [ ] Home page explains what the app does without signing in (the landing page does).
- [ ] Redirect URIs only on https and the verified domains (see [deploy.md](deploy.md#4-third-party-callbacks-to-register)).
- [ ] Only the scopes actually used are listed on the consent screen.
- [ ] Demo video uploaded to YouTube (unlisted is fine).

## Scope justifications (paste into the form)

**gmail.send**
> JobPilot helps job seekers send short, personal emails to hiring managers and recruiters. The user writes
> or edits each email in JobPilot and chooses when it is sent; JobPilot then sends it from the user's own
> Gmail address with gmail.send so the recipient sees a normal email from the user and can reply to them
> directly. We never send email the user has not approved, and we do not use this scope for any other
> purpose. A narrower scope is not available: sending as the user requires gmail.send.

**gmail.readonly**
> After the user sends an outreach email, JobPilot must know when the recipient replies so that it stops
> any scheduled follow-up (sending a follow-up after someone has replied would be harmful to the user) and
> tells the user about the reply. We use Gmail push notifications and the history API to look at new inbox
> messages; a message is kept only when it belongs to a thread JobPilot sent, and every other message is
> discarded immediately without being stored or read by people. gmail.metadata is not enough, because the
> app classifies the reply (interested / not now / out of office / unsubscribe) to decide whether to cancel
> or postpone follow-ups, which requires the body of that reply.

**openid, email, profile**
> Used for "Continue with Google" sign-in: we read the verified email address and name to create or
> sign in to the user's JobPilot account.

## Demo video script (3–5 minutes, English, show the real production app)

1. Show the browser address bar with the production domain. Open the home page, then sign in.
2. Open **Settings → Mailboxes**, click **Connect Gmail**. On Google's consent screen, **pause and show the
   OAuth client ID in the URL** (`client_id=`), and the scopes listed. Approve.
3. Open a job, pick a contact, show the drafted email, edit a word, click **Send**.
4. Switch to Gmail: show the email in the **Sent** folder, sent from the user's address.
5. From another account, reply to that email. Back in JobPilot show the reply under **Inbox** and the
   follow-up that was cancelled.
6. Show an unrelated email arriving in Gmail and that it does **not** appear in JobPilot.
7. Show **Settings → Mailboxes → Disconnect**, and **Settings → Account → Delete account** (removes all data
   and revokes Google access).

## Limited Use disclosure

This exact sentence must appear in the privacy policy (and is in the draft):

> JobPilot's use and transfer to any other app of information received from Google APIs will adhere to the
> [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
> including the Limited Use requirements.

What Limited Use means for the code, and how JobPilot complies:

| Requirement | How |
|---|---|
| Use Gmail data only for user-facing features | only reply detection and classification |
| No transfer to others except to provide the feature, for security, or by law | reply text goes to the AI provider (Anthropic) only to classify the reply and draft a suggested answer; Anthropic's API does not train on API data |
| No advertising, no selling, no use for credit decisions | none |
| No humans read the data | except with the user's consent for support, for security, or by law; say so in the support process |
| No training of general AI models | Gmail content is never used for training |

## CASA assessment (only for gmail.readonly)

1. Google emails the project owner when the restricted-scope review reaches the security step.
2. Pick an authorized lab from the App Defense Alliance list; Tier 2 is usually enough for web apps.
3. Typical items they check, already in place: TLS everywhere (Caddy), OAuth tokens encrypted at rest
   (`ENCRYPTION_KEY`), hashed passwords (bcrypt) and one-time tokens, session revocation, rate limits on login,
   no secrets in the repository, dependency updates, error reports without request bodies (Sentry `beforeSend`),
   account deletion that revokes Google grants. Prepare a short security doc and the results of a dependency
   scan (`pnpm audit`).
4. Fix what the scan reports, get the Letter of Validation, upload it to the verification form.
