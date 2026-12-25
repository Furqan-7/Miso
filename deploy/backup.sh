#!/bin/sh
# Runs inside the "backup" service: one copy a day into deploy/backups, and copies older than KEEP_DAYS go.
# `docker compose exec backup sh /backup.sh now` makes one right away.
set -u
umask 077

copy() {
  name=/backups/miso-$(date -u +%Y-%m-%d-%H%M%S)
  # Under another name until it's complete, so that half a copy never looks like a whole one
  if pg_dump --format=custom --file="$name.part" && tar -czf "$name-files.part" -C /files . && mv "$name.part" "$name.dump" && mv "$name-files.part" "$name-files.tar.gz"; then
    echo "backup done: $name.dump ($(du -h "$name.dump" | cut -f1))"
    # Only after a good one: when copies fail, the old ones stay
    find /backups -maxdepth 1 -name 'miso-*' -mtime "+${KEEP_DAYS:-14}" -delete
  else
    echo "BACKUP FAILED" >&2
    rm -f "$name.part" "$name-files.part"
    return 1
  fi
}

if [ "${1:-}" = now ]; then
  copy
  exit
fi
trap 'exit 0' TERM INT
while true; do
  # Tries again in an hour when it didn't work
  if copy; then wait=86400; else wait=3600; fi
  sleep "$wait" &
  wait $!
done
