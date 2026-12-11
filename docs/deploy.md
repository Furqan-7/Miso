# Deploying JobPilot

One Linux server runs the whole stack with Docker Compose: Caddy (HTTPS), Postgres, Redis, the API,
the worker, the web app and a daily backup job. A 2 vCPU / 4 GB VPS (Hetzner, DigitalOcean, Lightsail…)
is enough for the first few thousand users.

```
Internet ──443──▶ Caddy ─┬─ app.example.com ─▶ frontend:3000 ──/backend/*──▶ backend:3001
                         └─ api.example.com ─▶ backend:3001  (OAuth callbacks, webhooks, tracking links)
                                               backend ─▶ db (Postgres) · redis ◀─ worker
```

## 1. Server and DNS

1. Create the server (Ubuntu 24.04), install Docker: `curl -fsSL https://get.docker.com | sh`.
2. Allow only SSH, 80 and 443 in the firewall (`ufw allow OpenSSH && ufw allow 80,443/tcp && ufw allow 443/udp && ufw enable`).
3. Add two DNS records pointing at the server's IP: `app.example.com` and `api.example.com`.
   Caddy requests the certificates when it first starts, so the records must resolve before step 3.

## 2. Configure

```bash
git clone <your repo> jobpilot && cd jobpilot
cp deploy/.env.example deploy/.env
```

Fill in `deploy/.env`. The required lines are the two domains, `ACME_EMAIL`, `POSTGRES_PASSWORD`,
`JWT_SECRET` and `ENCRYPTION_KEY` (generate each secret with `openssl rand -base64 48`).
**Never change `ENCRYPTION_KEY` after launch**: connected Gmail/Outlook tokens are encrypted with it.
Every other key switches on one feature and can be added later; `backend/.env.example` says what each one does.

## 3. Start

```bash
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.prod.yml logs -f backend
```

The API applies database migrations on start. Open `https://app.example.com` and sign up.

To update later:

```bash
git pull && docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

The API stops gracefully on deploy (finishes in-flight requests, up to 10 s); the worker finishes its
current task and BullMQ re-runs anything interrupted.

## 4. Third-party callbacks to register

| Service | Where | Value |
|---|---|---|
| Google (mailboxes) | Cloud Console → Credentials → OAuth client → Redirect URIs | `https://api.example.com/api/oauth/google/callback` |
| Google (sign in) | same OAuth client | `https://app.example.com/backend/auth/google/callback` |
| Gmail push | Pub/Sub push subscription endpoint | `https://api.example.com/api/webhooks/gmail?token=<GOOGLE_PUBSUB_VERIFICATION_TOKEN>` |
| Microsoft | Entra app → Authentication → Redirect URIs | `https://api.example.com/api/oauth/microsoft/callback` |
| Stripe | Developers → Webhooks → endpoint | `https://api.example.com/api/webhooks/stripe` with events `checkout.session.completed`, `customer.subscription.created/updated/deleted`, `invoice.payment_failed` |
| Telegram | nothing to do | registered automatically on API start when `TELEGRAM_BOT_TOKEN` is set |

Google sign-in and Gmail use the same OAuth client. Before public launch the Gmail scopes need Google's
verification: see [google-oauth-verification.md](google-oauth-verification.md).

## 5. Email for the app itself

Password resets, email confirmation and job alerts go out through `SMTP_URL` (any provider: Resend,
Postmark, Amazon SES, Mailgun). Add the provider's SPF and DKIM records to your domain and use a
`SYSTEM_EMAIL_FROM` address on that domain. Without `SMTP_URL` these emails are only written to the API log.

## 6. Backups

The `backup` container dumps the database (`pg_dump -Fc`) and archives uploaded resumes every day at
`BACKUP_HOUR_UTC`, keeping `BACKUP_KEEP_DAYS` days in the `backups` volume.

Run one now:

```bash
docker compose -f deploy/docker-compose.prod.yml exec backup sh /backup.sh now
```

**Copy backups off the server.** A backup on the same disk does not survive losing the server. For
example, with `rclone` configured for any S3-compatible bucket (Backblaze B2, Cloudflare R2, S3), add a
daily cron on the host:

```bash
15 3 * * * docker run --rm -v jobpilot_backups:/backups:ro -v /root/.config/rclone:/config/rclone rclone/rclone copy /backups remote:jobpilot-backups
```

### Restore

```bash
# 1. stop what writes to the database
docker compose -f deploy/docker-compose.prod.yml stop backend worker
# 2. restore the dump (drops and recreates every table it contains)
docker compose -f deploy/docker-compose.prod.yml exec -T db \
  pg_restore -U jobpilot -d jobpilot --clean --if-exists --no-owner < jobpilot-2026-12-11T0200Z.dump
# 3. restore resumes into the uploads volume
docker run --rm -v jobpilot_uploads:/uploads -v "$PWD":/in alpine \
  tar -xzf /in/uploads-2026-12-11T0200Z.tar.gz -C /uploads
# 4. start again
docker compose -f deploy/docker-compose.prod.yml start backend worker
```

Test a restore on a spare server once before you need it.

## 7. Monitoring

- **Errors**: set `SENTRY_DSN`. API 500s and failed worker tasks are reported; request bodies, cookies and
  auth headers are stripped before sending.
- **Task queue**: users listed in `ADMIN_EMAILS` can open `https://app.example.com/backend/admin/queues`
  (while signed in) to see scheduled, running and failed tasks and retry them.
- **Uptime**: point any uptime checker at `https://api.example.com/api/health`.
- **Logs**: `docker compose -f deploy/docker-compose.prod.yml logs --since 1h backend worker`.

## 8. Scaling later

- Several API containers: rate limits are already shared through Redis (`RATE_LIMIT_REDIS`).
- Add more worker containers if the queue backs up: BullMQ shares the work between them, and the
  schedules are registered idempotently, so tasks don't run twice.
- Move Postgres to a managed database (change `DATABASE_URL` under `x-backend-env` in the compose file and drop the `db` service) when you
  want point-in-time recovery.
- Resumes are stored on the `uploads` volume; switch to object storage before running API containers on
  more than one server.
