# Gmail for a Miso server: Google's approval

Miso asks for two Gmail permissions: `gmail.send` to send, and `gmail.readonly` to see the answers. Google calls the second
one "restricted", because it opens a whole mailbox. An app that asks for it from strangers needs Google's approval, and a
security assessment by a company that Google accepts,
[at least every 12 months](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification).

For Miso on somebody's own computer none of this is needed.

## 1. Make the keys

In the [Google Cloud console](https://console.cloud.google.com), with an account that belongs to your company:

1. Make a project and switch on the **Gmail API**.
2. Under "Google Auth Platform", set the user type to **External** and fill in the name, logo, support email, your address,
   and the links `https://your-address/privacy` and `https://your-address/terms`.
3. Add the permissions `gmail.send`, `gmail.readonly`, `openid` and `email`. No others: Google asks about each one.
4. Add an OAuth client of the type **Web application** with the redirect address
   `https://your-address/api/oauth/google/callback`.
5. Put its id and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `deploy/.env`, and run `docker compose up -d`.

## 2. Try it with a few people

While the app is in "Testing", only the test users you list can connect, and they have to connect again after seven days.
Published but not approved yet, it works for [up to 100 people](https://support.google.com/cloud/answer/13464323?hl=en), who
first see a warning that Google hasn't checked the app.

## 3. Ask for approval

Google wants to see:

- **Your address is yours:** confirm it in [Search Console](https://search.google.com/search-console).
- **A front page** that says what Miso does and links to the privacy policy, on the same address.
- **A privacy policy** that says what happens with Gmail data. Miso's has a part about it, with the "Limited Use" sentence
  that Google looks for. Fill in the placeholders first.
- **Why you need each permission.** You can use this:
  > `gmail.send`: Miso sends the job applications and follow-ups that the user has approved, from the user's own address.
  > `gmail.readonly`: Miso looks for answers and bounces to the emails it sent for the user, so that it stops following up
  > when somebody has replied, and shows the answer. Messages that have nothing to do with those emails are ignored and not
  > stored. No narrower permission lets an app find the answers to its own emails.
- **A video,** in English and unlisted on YouTube, that shows the whole way: signing in, Google's page with the permissions
  and your app's name, an email being approved and sent, an answer appearing in Miso, and disconnecting the mailbox.

Send it off in the console and answer Google's emails quickly.

## 4. The security assessment

After that Google tells you which kind of assessment you need, and who may do it. You pay that company directly, so ask
several for a price. They test the running website and ask how it's built. What helps:

- Only ports 22, 80 and 443 are open, and the server gets its updates.
- Mailbox keys, resumes and email texts are encrypted, and texts go after a day (see "What the server keeps" in the
  [guide](README.md#what-the-server-keeps)).
- Two-step sign-in is on for everybody who can reach the server, the console and the code.
- People can delete their account and everything in it by themselves.

Put the date into your calendar: without a new assessment every year, Gmail stops working for your users.

## 5. Optional: hear about answers at once

Without this Miso looks into each mailbox about once an hour. With it, Google says when there's something new:

1. In the same project, make a **Pub/Sub** topic, and let `gmail-api-push@system.gserviceaccount.com` publish to it.
2. Add a push subscription to `https://your-address/api/webhooks/gmail?token=…` with the value of
   `GOOGLE_PUBSUB_VERIFICATION_TOKEN` from `deploy/.env`.
3. Set `GOOGLE_PUBSUB_TOPIC=projects/<project>/topics/<topic>`.

Google's [rules for Gmail data](https://developers.google.com/terms/api-services-user-data-policy) change now and then. Read
them again each year, before the assessment.
