#!/usr/bin/env bash
# Puts a copy back on a new, empty server. The .env has to be the old one, or its texts and resumes stay unreadable.
#   bash restore.sh backups/miso-2027-01-31-020000.dump
set -euo pipefail
dump=$(realpath "${1:?Which copy? For example: bash restore.sh backups/miso-2027-01-31-020000.dump}")
files=${dump%.dump}-files.tar.gz
cd "$(dirname "$0")"
[ -r "$dump" ] && [ -r "$files" ] || { echo "Both files have to be there: $dump and $files"; exit 1; }

docker compose up -d --wait db
tables=$(docker compose exec -T db psql -U miso -d miso -Atc "select count(*) from information_schema.tables where table_schema = 'public'")
if [ "$tables" != 0 ]; then
  echo "This server already has data, so nothing was changed. Use a new server, or give this one another project name (COMPOSE_PROJECT_NAME)."
  exit 1
fi
docker compose exec -T db pg_restore -U miso -d miso --exit-on-error --single-transaction < "$dump"
docker compose build -q api
docker compose run --rm --no-deps -T --user root api sh -c 'tar -xzf - -C /app/backend/uploads && chown -R node:node /app/backend/uploads' < "$files"
echo "Everything is back. Start Miso with: docker compose up -d --build"
