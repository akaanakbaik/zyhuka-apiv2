#!/usr/bin/env bash
# Backup harian database Zyhuka (container zyhuka-api-v2-db-1).
# Dipasang di /usr/local/sbin/zyhuka-backup-db lewat cron /etc/cron.d/zyhuka-backup.
set -euo pipefail
umask 077

destination=/var/backups/zyhuka
retention_days=7
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="$destination/zyhuka-$stamp.sql.gz"

install -d -m 0700 "$destination"
docker exec zyhuka-api-v2-db-1 pg_dump -U postgres -d zyhuka --no-owner --no-privileges \
  | gzip -9 > "$file"
# Gagal keras kalau hasil dump tidak masuk akal (mis. container mati).
if [[ ! -s "$file" ]] || ! gzip -t "$file"; then
  echo "Backup Zyhuka gagal: file kosong atau rusak" >&2
  exit 1
fi
find "$destination" -name 'zyhuka-*.sql.gz' -mtime +"$retention_days" -delete
echo "$(date -u +%FT%TZ) ok $(du -h "$file" | cut -f1) $file"
