#!/bin/sh
# Generate credentials once. Never print them or replace an existing environment.
set -eu
umask 077
cd "$(dirname "$0")/.."
target=${1:-.env}
if [ -e "$target" ] || [ -L "$target" ]; then
  echo "文件已存在，已保留原配置。请使用新路径。" >&2
  exit 1
fi
command -v openssl >/dev/null 2>&1 || { echo "需要安装 openssl" >&2; exit 1; }
pg=$(openssl rand -hex 32)
app=$(openssl rand -hex 32)
redis=$(openssl rand -hex 32)
admin=$(openssl rand -hex 24)
set -C
{
  printf 'POSTGRES_PASSWORD=%s\nEMIMAP_DB_PASSWORD=%s\nREDIS_PASSWORD=%s\nADMIN_PASSWORD=%s\n' "$pg" "$app" "$redis" "$admin"
  sed -e '/^POSTGRES_PASSWORD=/d' -e '/^EMIMAP_DB_PASSWORD=/d' -e '/^REDIS_PASSWORD=/d' -e '/^ADMIN_PASSWORD=/d' .env.example
} > "$target"
printf '已生成 %s，权限仅限当前用户。请保管好文件并配置域名与数据源联系信息。\n' "$target"
