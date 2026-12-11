#!/bin/sh
# Runs inside the `backup` container: once a day at BACKUP_HOUR_UTC, dump the database
# (pg_dump custom format) and archive the uploaded resumes, then delete copies older than
# BACKUP_KEEP_DAYS. Restore: see docs/deploy.md.
set -eu
KEEP="${BACKUP_KEEP_DAYS:-14}"
HOUR="${BACKUP_HOUR_UTC:-2}"

backup() {
  stamp=$(date -u +%Y-%m-%dT%H%MZ)
  pg_dump --format=custom --no-owner --file="/backups/jobpilot-$stamp.dump.partial"
  mv "/backups/jobpilot-$stamp.dump.partial" "/backups/jobpilot-$stamp.dump"
  tar -czf "/backups/uploads-$stamp.tar.gz.partial" -C /uploads . 2>/dev/null || true
  [ -f "/backups/uploads-$stamp.tar.gz.partial" ] && mv "/backups/uploads-$stamp.tar.gz.partial" "/backups/uploads-$stamp.tar.gz"
  find /backups -type f \( -name 'jobpilot-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP" -delete
  echo "backup $stamp done: $(du -sh /backups | cut -f1) in /backups"
}

[ "${1:-}" = "now" ] && { backup; exit 0; }
echo "backups: daily at ${HOUR}:00 UTC, keeping ${KEEP} days"
while true; do
  now_h=$(date -u +%H | sed 's/^0//')
  now_m=$(date -u +%M | sed 's/^0//')
  wait_min=$(( ((HOUR - now_h + 24) % 24) * 60 - now_m ))
  [ "$wait_min" -le 0 ] && wait_min=$(( wait_min + 1440 ))
  sleep $(( wait_min * 60 ))
  backup || echo "backup failed" >&2
done
