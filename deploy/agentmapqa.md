# Muse 交接单 · agentmapqa.xyz · 0.5.1

目标是升级 https://agentmapqa.xyz 的网页、API、榜单、设备配对和下载中心。客户端只填写这个 HTTPS 根地址，无需额外端口。Windows 设置与榜单、Android 在线工作台首次使用会预填该地址，用户主动验证才连接。保留现有域名、证书、HTTPS 反向代理、数据库、管理员和工作区。不要把服务器目录直接作为静态文件根目录。

## 1　准备

本次只需更新 EMIMAP 的 web 镜像。新版「玩机器」支持设备在本地保存配对密钥、重连和双向传输。继续使用同一 HTTPS 域名可保留浏览器数据。无需在服务器安装 OrbitRun、导入设备密钥、新开端口或添加用户表。OrbitRun 的本机授权仅存在于桌面端。

先确认实际运行版本、部署方式和最近备份。将交付的 `EMIMAP-0.5.1-server.tar.gz` 和同批 `SHA256SUMS` 放在空目录，核对站点所有者提供的校验值。

```sh
set -eu
umask 077
file=EMIMAP-0.5.1-server.tar.gz
grep "  $file$" SHA256SUMS | sha256sum -c -
test ! -e EMIMAP-0.5.1-server
tar -xzf "$file"
export NEW="$PWD/EMIMAP-0.5.1-server"
docker compose ls
docker ps --format '{{.Names}} {{.Image}} {{.Ports}}'
```

在旧部署目录中沿用原来的 Compose 项目名、配置文件组合和环境文件。确认 web、postgres、redis 属于现有项目。若非本仓库的 Compose 栈，请按第 3 节判断。不要运行 down -v，不要重新初始化现有 .env，不要打印密钥。先备份旧配置及代理配置，确认有足够磁盘空间和回退窗口。

## 2　已有 EMIMAP Docker Compose 栈

在旧目录执行，保留上面的 NEW 变量。先检查旧配置会使用指定镜像。若检测失败，停止操作，核对实际配置。下面用预编译文件构建镜像，避免 4 GB 主机编译 Next.js。只替换 web，短暂中断期间暂停写入。

```sh
set -eu
docker compose ps
old_id=$(docker compose ps -q web)
test -n "$old_id"
rollback=emimap-web:rollback-$(date -u +%Y%m%d%H%M%S)
docker image tag "$(docker inspect -f '{{.Image}}' "$old_id")" "$rollback"
echo "保留回退镜像 $rollback"
export EMIMAP_IMAGE=emimap-web:0.5.1
docker compose config --images | grep -Fx "$EMIMAP_IMAGE"
docker build -f "$NEW/deploy/Dockerfile.runtime" -t "$EMIMAP_IMAGE" "$NEW/runtime"
sh deploy/backup.sh "$NEW/../backups"
docker compose up -d --no-build --no-deps --wait --wait-timeout 150 web
```

验收后把原 .env 的 EMIMAP_IMAGE 更新为 emimap-web:0.5.1，保留其他设置。后续不要用旧源码重新构建同名镜像。已有 Caddy 或 Nginx 保持原上游。数据库和 Redis 仅限内部网络，不新增公网监听。保留现有 DEVICE_PAIRING 策略。若旧 Compose 未传入该变量，新版默认启用设备配对。

如需回退，在旧目录执行下列命令，使用之前记录的回退镜像名，并恢复原 .env。数据库若需恢复，请按 deploy/README.md 在新库中验证备份，保留当前库及新增数据。

```sh
EMIMAP_IMAGE="$rollback" docker compose up -d --no-build --no-deps --wait web
```

## 3　其他部署方式

若旧站由 Node.js 24 直接托管，请先备份数据库，沿用原进程管理器、服务用户、端口、数据目录及安全环境变量。停旧服务后将启动入口切换到新目录的 runtime/start.cjs，再启动。PGlite 数据目录同一时刻只能由一个进程打开。回退时停新服务并恢复原入口。若为全新主机，按 deploy/README.md 初始化，设置 OMNIKIT_SITE_ADDRESS=agentmapqa.xyz，已有代理时不要再启动第二个 Caddy。

## 4　验收

在有 Node.js 24 的机器、完整解压目录中执行下列命令。若主机只有 Docker，可在解压根目录用 docker run --rm -v "$PWD:/check:ro" -w /check node:24-bookworm-slim node deploy/verify.mjs https://agentmapqa.xyz --match-package 运行。

```sh
cd "$NEW"
node deploy/verify.mjs https://agentmapqa.xyz --match-package
for route in api/admin/console api/desktop/orbit; do
  test "$(curl -sS -o /dev/null -w '%{http_code}' "https://agentmapqa.xyz/$route")" = 403
done
```

如需逐字节核对所有下载再加 --downloads，约 225 MiB。确认 /map、/library、/wanjiqi 可用，匿名管理接口返回 403，客户端清单是 0.5.1。清理 CDN 旧清单缓存。Windows 在设置里验证，Android 在在线工作台点「验证并保存」后打开地图并读取榜单。设备直传用两个系统浏览器打开同一 HTTPS 域名，确认无需管理员登录即可在「玩机器」发起配对。双方核对、确认后各传一个小文件，撤销测试设备。向站点所有者反馈版本、健康状态、备份位置和回退镜像名，不要发送 .env 内容。

Windows 包未签名。Android 正式版与预览版使用独立包名和签名，数据不互通。旧版用户应先导出再考虑卸载，卸载会清空本地记录。内置 WebView 不兼容时使用系统浏览器。
