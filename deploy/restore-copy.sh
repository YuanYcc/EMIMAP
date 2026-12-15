#!/bin/sh
# Restore a trusted custom pg_dump into a NEW database. No live target is changed.
set -eu
cd "$(dirname "$0")/.."
archive=${1:?请指定备份文件路径}
target=${2:-emimap_restore_$(date -u +%Y%m%d_%H%M%S)}
case "$target" in *[!a-z0-9_]*) echo "无效恢复库名" >&2; exit 1;; esac
if ! printf '%s' "$target" | grep -Eq '^emimap_restore_[a-z0-9_]{1,40}$' || [ "${#target}" -gt 55 ]; then
  echo "恢复库名应以 emimap_restore_ 开头，只能使用小写字母、数字与下划线" >&2
  exit 1
fi
test -f "$archive" && test -f "$archive.sha256" || { echo "需要备份文件及同名的 .sha256 文件" >&2; exit 1; }
actual=$(sha256sum < "$archive" | cut -d' ' -f1)
expected=$(head -n 1 "$archive.sha256" | cut -d' ' -f1)
[ "$actual" = "$expected" ] || { echo "校验失败，已停止恢复" >&2; exit 1; }
docker compose exec -T postgres pg_restore --list < "$archive" > /dev/null
# createdb refuses existing names. Restore without superuser or role creation privileges.
docker compose exec -T postgres createdb -U omnikit -O emimap_app -T template0 "$target"
docker compose exec -T postgres pg_restore -U emimap_app -d "$target" --no-owner --no-privileges --exit-on-error --single-transaction < "$archive"
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U emimap_app -d "$target" -Atc "SELECT count(*) || ' 个内置站点' FROM site_bookmarks WHERE is_builtin"
printf '已恢复到独立数据库 %s。在线站点仍使用原库。切换前请验证数据并选择未使用的缓存编号。\n' "$target"
