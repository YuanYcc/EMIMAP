# EMIMAP 0.5 · 自托管与回退

适用于一台 Linux 主机上的开发预览。推荐先在本机回环地址验收，再接入自己的域名。此交付未创建 AWS 资源，未更改域名，也没有自动发布工作流。

## 1　先辨认交付物

- **预编译服务器包**解压后根目录包含 `runtime/start.cjs` 和 `deploy/`。已装配网页、API、数据库迁移、地图、Worker、许可和三个下载文件。只想试用时，在空闲的 3000 端口用 Node.js 24 运行 `node runtime/start.cjs`，访问 http://127.0.0.1:3000 。无需运行 pnpm。默认写入当前用户的 `~/.cache/omnikit-ai/pgdata`，同一个 PGlite 目录仅供一个进程使用。希望隔离验收数据时，见下方示例。
- **源码包**包含根目录 Dockerfile、pnpm 工作区与客户端源码。可直接构建网页，独立基米大师随源码提供。完整客户端通过本地构建或校验后登记，缺失时下载页会明确说明。要直接提供全部下载，使用预编译服务器包。
- 以下命令均在解压后的项目根目录执行。保护好主机账号、Docker 权限和配置文件。启动前从可信渠道核对交付清单中的 SHA-256。

```sh
# 仅供一次性本地验收，不会保存数据库。首次不访问内置公开数据源。
DATABASE_URL=memory:// PUBLIC_DATA_OFFLINE=1 PORT=3000 node runtime/start.cjs
# 在另一终端运行，可选 --downloads 会实际下载、校验约 224 MiB。
node deploy/verify.mjs http://127.0.0.1:3000 --downloads
```

Node 直接运行时按需通过进程环境或 `node --env-file=/安全路径/standalone.env runtime/start.cjs` 传值。独立模式连接外部存储需写完整 `DATABASE_URL`、`REDIS_URL`。Compose 使用分开的密码字段组装连接地址。只通过本机反向代理开放服务。试用结束按 Ctrl+C 后再使用同一端口或数据目录。

## 2　准备 Linux / AWS

1. 先确认区域、预算、域名和访问范围。小规模试运行可从 x86_64、2 vCPU、4 GiB 内存和 30 GiB 加密磁盘起步，按实际数据、镜像缓存和备份扩容。源码编译或并发访问需要额外余量。预留快照空间，注意桌面包下载的出站流量费用。站点可无 AI 密钥运行。
2. 安装有安全更新的 Linux、Docker Engine、Compose v2、OpenSSL。建议使用 AWS Systems Manager 或把 SSH 限定为自己的来源地址。仅向期望的访问者开放服务，公网站点通常需要 TCP 80、443，HTTP/3 可选 UDP 443。不要把 3000、5432、6379、OrbitRun、Ollama 或 Docker 守护端口开放到公网。
3. 准备独立绝对路径，固定工作目录或 Compose 项目名。不同发布目录默认会产生不同命名卷。下例固定为 `emimap`，已有环境先核实 `docker compose ls` 和卷名。首次使用空卷初始化时才会运行 `postgres-init.sql`。
4. 新环境执行下面的命令。初始化工具只写不存在的文件，生成随机管理员、数据库和缓存凭据。请把 .env 加密备份，使用私密编辑器填写运营者信息 `OSM_USER_AGENT`。不要将 .env 纳入源码、构建上下文或工单。首次生成后请勿反复初始化。

```sh
export COMPOSE_PROJECT_NAME=emimap
sh deploy/init-env.sh
chmod 600 .env
# 预编译包
export COMPOSE_FILE=docker-compose.yml:deploy/compose.runtime.yml
# 如用源码包，改用下一行
# export COMPOSE_FILE=docker-compose.yml
docker compose config -q
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
```

PostgreSQL 容器先把只读挂载的初始化 SQL 复制到容器内部，再由官方入口初始化新卷。即使本机以 `umask 077` 解压，也不需要放宽 .env 权限。探针实际使用 `emimap_app` 登录并执行查询。若数据库进程存在但探针失败，先核对应用凭据与初始化日志。已有卷不会重新执行初始化 SQL。保留原卷，按第 5 节在另一个项目恢复副本，不要直接删除卷重试。

每个新终端重复设置相同的 `COMPOSE_PROJECT_NAME` 和 `COMPOSE_FILE`。正常时返回 HTTP 200 与 healthy。数据库或缓存不可用时返回 503 与 degraded。网页进程以非 root 用户运行，根文件系统只读。数据库与 Redis 在独立内部网络，PostgreSQL 应用角色为 `emimap_app`，超级用户只用于初始化与建恢复库。未设置 Redis 时用进程内缓存，已配置但宕机时会保护限额和权限，并报告故障。

若构建网络有专用 CA，源码构建可用 `docker build --secret id=registry_ca,src=/受信路径/ca.crt -t emimap-web:0.5.0-dev.1 .`，不会将 CA 写入发布包。禁止关闭 TLS 校验。预编译包还可用下列路径直接构建，再通过 `docker compose up -d --no-build` 运行。

```sh
docker build -f deploy/Dockerfile.runtime -t emimap-web:0.5.0-dev.1 ./runtime
```

## 3　域名、TLS 与私测

在 .env 设置 `OMNIKIT_SITE_ADDRESS` 为自己的完整域名，不带路径。A 记录指向服务器的固定公网地址，只有配置了可达 IPv6 才设置 AAAA。确保 DNS 生效且 80、443 未被其他服务占用。以下两个入口二选一，基于上节的 COMPOSE_FILE 设置一次。

```sh
# 公开 HTTPS
export COMPOSE_FILE="$COMPOSE_FILE:deploy/compose.https.yml"
docker compose config -q
docker compose up -d --no-build
docker compose logs --tail 50 caddy
# 在有 Node.js 24 的机器上把示例域名换为实际地址
node deploy/verify.mjs https://example.com --downloads
```

Caddy 自动申领并续签证书，目录挂在命名卷。提供自己的 Nginx 时，可参考 `deploy/nginx.conf` 替换域名、证书与上游地址，保持 Web 端口绑定 127.0.0.1。反向代理需覆盖转发头，清理 Authorization 和 X-EMIMAP-Desktop，不要共享缓存动态页面或 API。不要记录请求体、Cookie、URL 查询词和密钥。生产管理会话需 HTTPS。

私测可运行 `docker run --rm -it caddy:2-alpine caddy hash-password` 交互生成独立密码摘要。把结果用单引号包住写入 .env 的 `OMNIKIT_PREVIEW_PASSWORD_HASH`，并设置 `OMNIKIT_PREVIEW_USER`。在**第 2 节的基础文件列表**上追加 `:deploy/compose.private.yml`，运行同样的 config、up 命令。未认证的健康探针也会返回 401，可在本机 3000 验收或用 `curl -u review https://example.com/api/health` 交互输入私测密码。客户端直连未实现网关 Basic 认证，需通过可直接访问的 HTTPS 站点进行联调。Caddy 认证与站内管理权限分开。

## 4　运行与费用边界

- `GET /api/health` 实际查询数据库并检查缓存。健康返回 200，失败返回 503。并发探针共享同一轮检查，数据库使用 PostgreSQL 时等待上限为 3.5 秒，PGlite 为 6.5 秒。为冷启动和网络往返留出时间，不要在一次失败后立即循环重启。依赖恢复后再次探测。
- `DEVICE_PAIRING=0` 可关闭[设备直传](../docs/transfer.md)。启用时只交换最长 120 秒的配对信息，不在站点落盘传输文件。多实例请使用同一个 Redis 6 以上数据库，并保留请求的 Origin 与原始主机信息。两端浏览器需要可信 HTTPS 和可互通的网络。

- 浏览器访问 `/login`，用户名 `Admin`，密码在 .env 的 ADMIN_PASSWORD。少于 16 个字符会禁用登录。会话为 8 小时。管理员可查看 `/admin` 的进程资源、服务状态、新闻来源及 OrbitRun。日志只用于诊断，导出前检查敏感信息。
- 默认 `NEWS_AUTO_REFRESH=1`，进程启动后每 15 分钟检查一次。成功来源通常每 3 天更新一次，可将 `NEWS_REFRESH_DAYS` 改为 1 至 14。解析失败、超时或空响应保留上次有效快照，30 分钟后再具备重试条件。关掉后台刷新后，用户访问仍可触发到期更新。管理员可手动刷新，限制每分钟一次。调整 .env 后使用 `docker compose up -d --no-deps --no-build web` 重建 Web 容器。这里的新闻同步、数据库迁移和数据库备份是三项不同操作。
- `PUBLIC_DATA_OFFLINE=1` 关闭服务器内置公开数据请求，仍能读取本机资料和已有快照。用户主动加载的街道图、外链、个人搜索与模型，以及单独配置的 OrbitRun 或测速站点有各自的网络行为。公共 Nominatim 限速每秒一次，流量大时请改用自托管或合约服务，遵守 [数据与服务使用说明](../THIRD_PARTY_NOTICES.md)。
- 站点 AI 默认关闭。需要承担获邀用户的简报费用时才设置 `NEWS_AI_PROVIDER` 及对应的 OpenAI 或 Gemini 密钥与模型。用 `node apps/web/scripts/create-news-invite.mjs` 在安全终端生成授权码。明文私下分发，只把 SHA-256 摘要加入 `NEWS_AI_ALLOWLIST`，多个用逗号分开。删除摘要并重建 Web 后撤销，授权会话最长 12 小时。管理员也可使用站点简报模型。默认每个身份每日 12 次，全站 100 次，按 UTC 日期计数。一次多国简报通常调用两次模型，额度按简报计，不等同于费用上限，需在提供商侧另设预算。
- 硬件解读、地点问答、资源问答、标题译读及个人搜索使用用户自己的配置。浏览器通过所信任的 EMIMAP 后端转发个人请求，桌面端可在本机处理。避免在不可信站点填写凭据。服务器无需为硬件判断配置密钥。
- OrbitRun 是独立服务。默认留空。管理员已部署受信任的 OrbitRun 后设置 `ORBITRUN_BASE_URL`、`ORBITRUN_USER` 和 `ORBITRUN_PASSWORD`。优先用 HTTPS。容器的 127.0.0.1 指向容器自身。只有在内部网络确实使用名为 `orbitrun` 的受控服务时才可选 `ORBITRUN_ALLOW_INTERNAL_HTTP=1`。队列功能取决于上游版本和配置，`ORBITRUN_QUEUE_WRITE=1` 会允许确认后预约。无需向本容器挂载 Docker 套接字。
- 公共榜单接受匿名浏览器单线程挑战。校验计算证明可以发现错误结果，用时、操作系统和线程数仍由客户端提供。正式开放前建议做入口限流、滥用监控、数据保留策略和真实流量压测。部署开发包前先决定访问范围，避免误将预览包当作稳定版分发。

## 5　备份、升级、恢复

**单机 Node.js 运行**　先关闭使用同一个目录的服务。无 `DATABASE_URL` 时完整复制 `~/.cache/omnikit-ai/pgdata` 到新位置。自定义 `pglite://` 时复制实际目录。保留原目录和旧程序，在副本验证后再切换。不要让两份程序同时写入同一 PGlite 库。浏览器里的项目资料库、任务和书签在各自页面另行导出。浏览器按协议、主机及端口区分存储，换域名或端口前请先备份。

**Compose 与 PostgreSQL**

以下命令沿用第 2、3 节的 Compose 环境。备份依赖 Linux 的 `sha256sum`。保存数据库、.env、当前镜像标识与域名配置，并将可信备份加密复制到异机。应用不会代管云端备份或自动创建计划任务。可按运营需求把备份命令接入自己的运维系统，定期做还原演习。Redis 中的授权、限额与缓存，浏览器端看板、会话密钥和本机记录均不在数据库备份中。

```sh
sh deploy/backup.sh
# Web 已停止时，显式指定当前数据库名
# sh deploy/backup.sh backups omnikit
# 路径替换为刚生成的受信任备份，保留同名 .sha256
sh deploy/restore-copy.sh backups/实际文件名.dump emimap_restore_trial
docker compose exec -T postgres psql -X -U emimap_app -d emimap_restore_trial -c 'SELECT count(*) FROM site_bookmarks'
```

1. `backup.sh` 使用 pg_dump 自定义格式，校验归档可读性与 SHA-256。恢复脚本只新建 `emimap_restore_*` 命名的独立库，拒绝覆盖原库和已有同名库。验证内置站点、收藏、历史和数据量后再切流。
2. 升级前记录并保留旧镜像，例如 `docker image tag "$(docker compose images -q web | head -n 1)" emimap-web:rollback`。为新镜像设置不同的 EMIMAP_IMAGE。先在备份的副本上验证数据库升级。单实例换版存在短暂中断，切换前暂停写入并做最终备份。使用 `docker compose up -d --no-deps --build web`，再验证健康、登录、旧收藏、地图及三项下载。
3. 需要回退时选择与旧数据库结构兼容的镜像及数据库副本，设置 `EMIMAP_IMAGE=emimap-web:rollback`、`EMIMAP_DB=emimap_restore_trial` 并选择未使用的 `EMIMAP_CACHE_DB`（默认 Redis 支持 0 至 15）。使用 `docker compose up -d --no-deps --no-build web`，重新核验。恢复旧快照会丢失该快照之后的写入，应先单独保存和评估差异。旧库与数据卷原样保留。不要使用带删除卷选项的停机命令。
4. 从原项目旧版迁移时，旧卷不会重跑初始化 SQL。先用旧环境有权限的数据库角色导出自定义归档，再在新项目名、全新卷和不同回环端口上恢复副本。旧版完全回退使用旧 Compose、旧配置与旧卷。不要把两个运行中的 PostgreSQL 实例挂载到同一目录。

公网 DNS、ACME 自动签发、AWS 防火墙与费用、生产备份计划和客户端正式签名均需部署时核验。
