# Run Miso as a website for others

This sets up the online version on one server: the website, the API, the worker that sends the emails, the database,
https and a copy of everything each night. For Miso on your own computer you need none of this: see [Install](../README.md#install).

## What you need

- **A server** with Ubuntu 24.04, 2 processors, 4 GB of memory and 40 GB of disk, from any hosting company that lets you
  run your own programs. Vercel can't do this part: it only runs websites, and Miso also needs a database and a worker
  that never sleeps. Pick a place near your users, and write its country into the privacy policy.
- **An address** of your own, for example `miso.example.com`. At the company where you bought it, add an `A` record that
  points to the server's IP address.
- **An AI key** (Claude, OpenAI or a paid Gemini key). You pay for everybody's AI, up to `AI_DAILY_BUDGET_USD` a day.

## Start it

On the server, install [Docker](https://docs.docker.com/engine/install/ubuntu/), and then:

```bash
git clone https://github.com/Furqan-7/Miso.git
```

```bash
cd Miso/deploy && bash setup.sh
```

It asks for your address and your email, and writes `deploy/.env` with fresh secrets. **Keep a copy of that file away from
the server.** `ENCRYPTION_KEY` in it opens the resumes, emails and mailboxes: if it's lost or changed, nobody can read
them again, not even with a backup.

Put your AI key into `deploy/.env` and start everything. The first time takes several minutes:

```bash
docker compose up -d --build
```

Open your address and sign up with the email address you gave to `setup.sh`. Once you've confirmed it (for that, Miso has to
be able to send its own emails, see below), you'll find the admin page in the menu. For a few minutes after the first
start, the front page can still say that signing up is coming soon.

| To | Run this in `Miso/deploy` |
|---|---|
| See what's running | `docker compose ps` |
| Read what happened | `docker compose logs -f api worker` |
| Use a changed `.env` | `docker compose up -d` |
| Get a newer version | `git pull && docker compose up -d --build` |
| Stop everything | `docker compose stop` |

`https://your-address/api/health/worker` answers with an error when emails have stopped going out. Let an uptime monitor
look at it.

## Connect the other services

Each needs an account of your own. Put the keys into `deploy/.env`, then run `docker compose up -d`.

**Miso's own emails** (confirm your address, forgot password, failed card): make an account at [resend.com](https://resend.com),
add your address there, and set `RESEND_API_KEY`. Without it nobody can reset a password.

**Gmail:** see [google.md](google.md). It takes the longest, because Google checks apps that read email. Start early.

**Outlook:** in the [Microsoft Entra admin center](https://entra.microsoft.com) add an app registration for personal and
work accounts, with the web redirect address `https://your-address/api/oauth/microsoft/callback` and the permissions
`Mail.Send`, `Mail.ReadWrite`, `User.Read` and `offline_access`. Set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`.

**Payments:** Miso uses [Stripe](https://stripe.com). Not every country can open an account; in India, for example, new
businesses [need an invitation](https://support.stripe.com/questions/stripe-accounts-are-invite-only-in-india). Try all of
this with Stripe's test mode first.

1. Add a product "Miso Pro" with a price of 12 US dollars every month. Put the price's id into `STRIPE_PRICE_ID`. Miso
   refuses any other price, because the website says 12 dollars. To change it, change `priceMonthlyUsd` in
   `shared/src/plans.ts` too.
2. Add a webhook to `https://your-address/api/webhooks/stripe` with these events: `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and
   `invoice.payment_failed`. Its signing secret goes into `STRIPE_WEBHOOK_SECRET`.
3. Put the secret key into `STRIPE_SECRET_KEY`. As soon as all three are there, people can pay.
4. If you have to collect sales tax or VAT, switch on Stripe Tax and set `STRIPE_TAX=true`.

When a card fails, Stripe [tries again](https://docs.stripe.com/billing/revenue-recovery/smart-retries) by itself. Miso
writes to the person, keeps Pro for seven days and then goes back to the trial. When people cancel, they keep Pro until the
end of the month they paid for. A deleted account stops being charged at once.

**The Chrome extension:** build it for your address with `APP_URL=https://your-address pnpm build:extension`, publish
`extension/dist/chromium` in the Chrome Web Store, and put its id into `EXTENSION_IDS`.

Everything else in `deploy/.env` is optional.

## Copies, and getting them back

Every night a copy of the database and the resumes goes into `deploy/backups`, and stays there for 14 days. That helps
against mistakes, but not when the server is gone, so also copy that folder to another place, for example once a day with
`rsync` or `rclone`. Look now and then whether today's copy is there. To make one right away:

```bash
docker compose exec backup sh /backup.sh now
```

To put a copy back, take a new, empty server. Get Miso as above, but instead of running `setup.sh` put your saved `.env`
into `deploy`, and the two files of the copy into `deploy/backups`. Then:

```bash
bash restore.sh backups/miso-2027-01-31-020000.dump
```

```bash
docker compose up -d --build
```

Try this once before you have real users.

## Before you let people in

- [ ] Fill in `frontend/app/components/legal/company.ts` and let a lawyer read the terms and the privacy policy. They
      name the company, the country the data is in, who hosts it and which AI you use.
- [ ] Sign up, confirm the address, reset the password, and send yourself an email from a real mailbox.
- [ ] Pay with a test card, cancel, and delete the account. Then switch Stripe to live keys.
- [ ] Put a copy back on a second server.
- [ ] Ask [Remotive](https://remotive.com) whether you may show their jobs. Until then `DISCOVERY_SKIP=remotive` leaves them out.
- [ ] Check whether your hosting company allows connections to port 25. Without it Miso can't check whether an address
      exists, shows it as "not confirmed" and asks before writing to it.
- [ ] Switch on two-step sign-in for your own account: it can stop everybody's sending.

## What the server keeps

The text of an email goes a day after it was sent or read, and an answer that nobody opens after 30 days. Later Miso shows
the text straight from the person's own mailbox. Subject, addresses, dates and a one-line summary stay. Resumes, waiting
emails and the keys to the mailboxes are encrypted with `ENCRYPTION_KEY`. Whoever has both the server and that key can read
them, so protect the server: sign in with keys instead of passwords, install updates, and open only ports 22, 80 and 443.

Changed Miso and running it for others? Its licence, the [AGPL](../LICENSE), asks you to offer them your changed source code.
