#!/bin/sh
# Usage: sh deploy/backup.sh [destination-directory] [database-if-web-is-down]
set -eu
umask 077
cd "$(dirname "$0")/.."
folder=${1:-backups}
db=${2:-}
if [ -z "$db" ]; then
  db=$(docker compose exec -T web node -p 'new URL(process.env.DATABASE_URL).pathname.substring(1)')
fi
case "$db" in
  ''|*[!a-zA-Z0-9_]*) echo "无效的数据库名称" >&2; exit 1 ;;
esac
mkdir -p "$folder"
base="emimap-${db}-$(date -u +%Y%m%dT%H%M%SZ).dump"
target="$folder/$base"
temp=$(mktemp "$folder/.emimap-dump-XXXXXXXX")
trap 'rm -- "$temp"' EXIT HUP INT TERM
docker compose exec -T postgres pg_dump -U emimap_app -d "$db" --format=custom --no-owner --no-privileges > "$temp"
docker compose exec -T postgres pg_restore --list < "$temp" > /dev/null
# A hard link fails safely on an existing name, even with concurrent backups.
ln "$temp" "$target"
(
  cd "$folder"
  set -C
  sha256sum "$base" > "$base.sha256"
  sha256sum -c "$base.sha256"
)
printf '备份完成 %s\n' "$target"
