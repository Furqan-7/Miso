#!/usr/bin/env bash
# Asks for your address and writes deploy/.env with fresh secrets. It never touches a .env that's already there.
set -euo pipefail
cd "$(dirname "$0")"

if [ -e .env ]; then
  echo "deploy/.env is already there, so nothing was changed. Open it to add or change a setting."
  exit
fi
command -v openssl > /dev/null || { echo "openssl is missing. Install it first (Ubuntu: apt install openssl)."; exit 1; }

domain=${1:-}
admin=${2:-}
[ -n "$domain" ] || read -rp "Your website's address, without https:// (for example miso.example.com): " domain
[ -n "$admin" ] || read -rp "Your own email address (you'll see the admin page with it): " admin
domain=$(echo "$domain" | tr '[:upper:]' '[:lower:]' | sed -E 's#^https?://##; s#/.*$##')
[[ $domain =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "That isn't an address like miso.example.com"; exit 1; }
[[ $admin =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "That isn't an email address"; exit 1; }

umask 077
sed -e "s|^DOMAIN=.*|DOMAIN=$domain|" \
  -e "s|^ADMIN_EMAILS=.*|ADMIN_EMAILS=$admin|" \
  -e "s|^MAIL_FROM=.*|MAIL_FROM=Miso <no-reply@$domain>|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 32)|" \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 48)|" \
  -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -hex 48)|" \
  -e "s|^SMTP_VERIFY_FROM=.*|SMTP_VERIFY_FROM=verify@$domain|" \
  -e "s|^VAPID_SUBJECT=.*|VAPID_SUBJECT=mailto:$admin|" \
  -e "s|^GOOGLE_PUBSUB_VERIFICATION_TOKEN=.*|GOOGLE_PUBSUB_VERIFICATION_TOKEN=$(openssl rand -hex 24)|" \
  .env.example > .env.new
mv .env.new .env

cat << EOF

Written: deploy/.env, for https://$domain

Now keep a copy of that file somewhere safe, away from this server. ENCRYPTION_KEY in it opens the resumes,
the emails and the mailboxes. If it's lost or changed, nobody can read them again, not even with a backup.

Then put in your AI key and the other keys you have (deploy/README.md says where to get them), and start with:
  docker compose up -d --build
EOF
