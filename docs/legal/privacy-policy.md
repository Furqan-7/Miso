> **DRAFT: not legal advice.** Written from what the code actually does, to give a lawyer a head start.
> Have it reviewed for every country you sell in (India's DPDP Act 2023, the EU/UK GDPR, US state laws)
> before publishing. Replace everything in [brackets].

# Privacy Policy

_Last updated: [date]_

JobPilot ("we", "us") is operated by [legal entity name], [address] ("the Company"). This policy explains
what we collect when you use the JobPilot website, apps and browser extension (the "Service"), why, who we
share it with, and the choices you have. Contact: [privacy@yourdomain.com].

## 1. What we collect

**Your account**
- Name, email address, password (stored only as a one-way hash) or your Google account's email and name if
  you sign in with Google.
- Plan and billing status. Card details are collected and stored by Stripe, never by us.

**Your job-search profile**
- The resume you upload and what we extract from it (education, experience, skills, links), your target roles,
  locations, salary expectations and other preferences you enter.
- Phone number, if you choose WhatsApp alerts; Telegram chat id, if you connect Telegram.

**Your email account, if you connect it (Gmail or Outlook)**
- An access token that lets us send email as you and see replies. Tokens are encrypted at rest.
- Emails you send through JobPilot, and replies to those emails. We look at new messages in your inbox only
  to recognise replies to emails JobPilot sent; any other message is discarded immediately and never stored.

**People you contact**
- When you look for a contact at a company, we find names, job titles, work email addresses and public profile
  links of employees from public sources and data providers. See section 6.

**Use of the Service**
- Applications, outreach and follow-ups you create; whether outreach emails were opened (a small tracking image in
  the email) and whether they were answered.
- Practice interview answers you type.
- Technical data: IP address, browser type, error reports (with request contents removed).

**Browser extension**
- When you click the extension on a page, the text of that page (job title, company, description) is sent to
  your account. The extension does not read pages you don't click it on, and does not track your browsing.
- When you ask it to fill an application form, your profile details are put into that page's form on your
  device. We don't receive what you then submit to the employer.

## 2. Why we use it (and legal basis, for GDPR)

| Purpose | Basis |
|---|---|
| Run your account, match jobs to your profile, find contacts, draft and send the emails you approve, track replies, remind you | performance of our contract with you |
| Send account emails (verification, password reset), job alerts and reply notifications you enabled | contract; your choice of channels |
| Billing and tax records | legal obligation; contract |
| Keep the Service secure, prevent spam and abuse, fix errors | legitimate interest |
| Improve matching and features using aggregate, de-identified statistics | legitimate interest |

We do **not** sell personal data, show ads, or use your data to train AI models.

## 3. AI processing

Some features (job matching, email drafting, reply classification, resume tailoring, interview feedback) send
the relevant text to AI providers: Anthropic (text generation) and Voyage AI (text similarity for matching).
They process it on our behalf to return a result, and under their API terms do not use it to train their models.
Every AI feature also has a non-AI fallback.

## 4. Google user data

If you connect Gmail or sign in with Google:
- **Sign in** (`openid`, `email`, `profile`): to create and access your account.
- **gmail.send**: to send outreach emails you wrote or approved, from your address.
- **gmail.readonly**: to detect replies to those emails, so follow-ups stop and you are notified.

We use Google data only to provide these user-facing features. We don't use it for advertising, don't sell
it, and don't let people read it except with your permission, for security, or where the law requires.
Reply text may be processed by Anthropic only to classify the reply and suggest an answer.

JobPilot's use and transfer to any other app of information received from Google APIs will adhere to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements.

You can disconnect Gmail at any time in Settings → Mailboxes, or at
[myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## 5. Who we share data with

Service providers that process data for us under contract (sub-processors):

| Provider | What for | Location |
|---|---|---|
| [Hosting provider] | servers and backups | [region] |
| Anthropic | AI text generation | USA |
| Voyage AI | job–profile matching | USA |
| Stripe | payments | USA / [region] |
| [SMTP provider] | account and alert emails | [region] |
| Sentry | error reports (no request contents) | USA / EU |
| Twilio | WhatsApp alerts, if enabled | USA |
| Telegram | Telegram alerts, if enabled | [region] |
| Apollo.io, Hunter.io | finding work contacts at companies | USA |

The emails you send go to the recipients you choose. Your public profile page (if you turn it on) is visible
to anyone with the link. We disclose data when the law requires it or to protect rights and safety, and to a
buyer if the Company is sold (you will be told).

International transfers use the safeguards the law requires (for example EU Standard Contractual Clauses).

## 6. If we found your work email (people contacted through JobPilot)

JobPilot users may email you about job opportunities at your company. To make that possible we process your
name, job title, employer, work email address and public professional profile links, collected from public
web pages and business-contact data providers, on the basis of legitimate interest (helping candidates reach
the right person for a job). Every email sent through JobPilot has a one-click unsubscribe link; once you use
it, no JobPilot user can email you through the Service again. To get a copy of or delete your data, write to
[privacy@yourdomain.com].

## 7. How long we keep it

- Account data: until you delete your account. Deleting your account removes your profile, resume, emails,
  contacts, applications and connected-mailbox tokens immediately, revokes our Google access and cancels any
  subscription.
- Backups: deleted data disappears from backups within [14] days.
- Billing records: as long as tax law requires ([8] years in India), held by Stripe and in our records.
- Unsubscribe records: kept so we can honour them.

## 8. Your rights

In Settings → Account you can **download all your data** (JSON) and **delete your account**. You can also ask
us to correct data, or object to or restrict a use, by writing to [privacy@yourdomain.com]; we answer within
30 days. Depending on where you live you may complain to a data protection authority (in India, the Data
Protection Board; in the EU/UK, your local supervisory authority).

[India DPDP: name your Grievance Officer here: name, email, address.]

## 9. Security

Encrypted connections (HTTPS) everywhere, encrypted mailbox tokens, hashed passwords and links, sign-out of
all devices, rate limits on sign-in, and daily backups. No system is perfectly secure; we'll tell you and the
authorities without undue delay if a breach affects your data.

## 10. Children

The Service is not for people under 18 [or 16 in the EU, adjust per market]. Students under 18 may use it only
through their institution with a parent's or guardian's consent where the law requires.

## 11. Changes

We'll notify you by email or in the app before material changes take effect.
