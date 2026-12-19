# EMIMAP · OmniKit AI

**0.5.0-dev.2 开发预览版**　[使用手册](docs/user-guide.md) · [部署与回退](deploy/README.md) · [工程与验证报告](docs/engineering-0.5.md) · [MIT 许可](LICENSE)

EMIMAP 是一个跨平台工作台。用全球地图和公开材料研究一个问题，把地点、路线、报道和资源收进同一项目，在设备间交接文件或对比本机测试。常用功能直接在浏览器里运行，Windows 和 Android 原生工具补充系统读数。

![EMIMAP 工作台在桌面浏览器中的实际运行画面](docs/images/workspace.png)

Windows 与 Android 新安装时会预填 https://agentmapqa.xyz 。可修改，验证前不连接该站点。自托管请参阅[站点升级指南](deploy/agentmapqa.md)。

## 先试三条工作流程

- 在首页输入“中国，美国，日本”，或打开 `/map?countries=CN,US,JP`。可选 1 至 5 个国家或地区。系统合并、去重并按影响范围筛选，最多显示 10 条有出处的报道。启用模型后先核对跨国关联。无模型时标明规则排序，候选不足时按实际数量显示。
- 在「地点分析」中用[连点测距](docs/routes.md)标出东京、伦敦和纽约，试试顺序或闭合行程。最多 12 点。找一个各地都方便的开会时间，核对夏令时后导出 ICS。把路线、当期简报和报道存到[项目资料库](docs/user-guide.md)，下次按项目找回或对照两期变化。
- 在 Android 或 Windows 工具里导出一条原生读数 JSON。两台设备打开同一个受信任的 HTTPS 站点，在「玩机器」里[配对并直传](docs/transfer.md)，接收、校验并保存后再导入资料库。也可以用系统自带的文件传输方式。

## 运行方式

### 已有服务器压缩包

完整解压 **EMIMAP-0.5.0-dev.2-server.tar.gz**，使用 Node.js 24，在带有 `runtime` 和 `deploy` 的目录运行。

```sh
node runtime/start.cjs
```

打开 <http://127.0.0.1:3000>。这个包包含三个可校验的客户端文件。初次使用需要建立本地数据库，公开新闻按需获取。单机试用无需 Docker、管理员账号或 AI 密钥。对外提供服务请先读[部署手册](deploy/README.md)，其中包括 HTTPS、数据库隔离、定时更新、备份和回退。

### 从源码开发

本轮使用 Node.js 24 与 pnpm 12.21.0。以下示例在仓库根目录执行。

```sh
npm install -g pnpm@12.21.0
pnpm install --frozen-lockfile
pnpm dev
```

- 打开 <http://localhost:3000>。无数据库配置时自动在用户目录 `~/.cache/omnikit-ai/pgdata` 建立 PGlite 库，初始化 24 个站点。不同实例请使用不同的数据目录。
- Web 开发配置见 [.env.example](.env.example)，可按需复制到 `apps/web/.env.local`。CLI 工具 `pnpm db:init` 使用进程环境里的 `DATABASE_URL`，需要时先显式设置。现有服务使用该 PGlite 目录时请先停服。
- 独立构建网页时可运行 `pnpm build` 后接 `pnpm start`。希望把构建结果迁至另一台机器时使用下方的 standalone 模式。预编译目录包含依赖和地图，无需在目标机运行 pnpm。

```sh
# POSIX 终端。out/runtime 必须是新目录。
EMIMAP_STANDALONE=1 pnpm build
pnpm build:runtime
# 可选。在独立临时目录演练从 0.3 连续升级两次，不读取现有数据库。
node apps/web/tests/upgrade.mjs out/runtime
node out/runtime/start.cjs
```

### 客户端与下载中心

| 客户端 | 如何运行 | 源码与构建说明 |
| --- | --- | --- |
| Windows x64 完整包 | 将整个 ZIP 解压到较短路径，运行 `EMIMAP.exe`。已含 Electron、本机服务、基米大师和 .NET 10 桌面运行时 | [apps/desktop](apps/desktop/README.md) |
| 基米大师独立包 | 安装 .NET 10 Desktop Runtime x64，解压后运行 `JimiMaster.exe` | [apps/jimi-desktop](apps/jimi-desktop/README.md) |
| Android 预览包 | Android 8.0 及以上，应用 ID 为 `org.emimap.android.preview` | [apps/android](apps/android/README.md) |

Windows 包尚未签名。Android 使用开发签名。安装前请从可信地址核对 SHA-256 与证书摘要。请勿把预览签名用作长期发行身份。若已安装签名不同的预览包，请先从原应用导出需要保留的历史。卸载会清除应用私有数据。

源码保留三个应用的全部实现和独立基米大师小包。Windows 完整包、APK 及其 `clients.json` 是构建产物。按客户端说明先构建、登记 Android，再构建 Windows，最后在已完成 standalone 构建的根目录运行 `pnpm package:server`。脚本逐一验证版本、大小和摘要，在 `out/EMIMAP-0.5.0-dev.2-server` 生成服务器目录。不会覆盖已有输出。缺失或无法验证的客户端在下载中心没有可用下载按钮。

## 功能与边界

| 入口 | 本版支持 |
| --- | --- |
| `/`、`/hub` | 快捷站点、收藏与搜索、书签 HTML 选导和备份预览。Ctrl / ⌘ + K 可查找常用网址和本机资料 |
| `/library` | 按项目整理地点、路线、简报、报道、资源、读数和笔记。支持关联任务、比较、导出和恢复。数据留在当前浏览器 |
| `/map` | MapLibre 与 SVG、地名和坐标搜索、地点收藏、问答历史、多点测距、国家简报 |
| `/discover` | 内置目录加载后可断网检索。GitHub、npm、Steam 和可选扩展搜索，支持跨轮比较、保存来源 |
| `/console`、`/admin` | 本地看板、交接、受限服务监控、新闻更新、[独立 OrbitRun](docs/orbitrun.md) 额度、排队与手动预约 |
| `/windows-bench`、`/andmore` | 浏览器配置、五项性能测试、重复测量与波动、延迟、历史和可选榜单。硬件识别范围受运行环境限制 |
| `/jimi-master`、`/wanjiqi` | Windows 原生检测与工具、连接排查清单和按需 WebUSB 预检。支持同站配对直传一份不超过 16 MiB 的文件，不含投屏或远程控制 |
| `/downloads` | 根据平台排序、显示包的版本与校验信息，提供第三方许可 |

**模型和费用**　站点的新闻 AI 默认关闭，运营者可单独为管理员和受邀用户开启并限制每日额度。桌面可接本机模型。硬件解读只能使用本机模型或用户自己的接口。网页上的个人密钥限当前标签页会话，调用经所信任的站点后端转发。原生应用和桌面本机服务的路径见[使用手册](docs/user-guide.md)。

**数据与更新**　Compose 默认每 3 天刷新成功的新闻来源，可设 1 至 14 天。首次按需读取、后台刷新、手动刷新共用一套快照。公开来源有语言与覆盖差异，来源故障时保留上次有效数据并显示状态。底图、地点、模型判断和用户设备读数均标明用途或来源。测试样本不会预装到服务器数据库。

## 验证

```sh
pnpm typecheck
pnpm test
pnpm test:desktop
pnpm audit
python3 apps/android/build.py --test-only
dotnet run --project apps/jimi-desktop/tests -c Release
pwsh -NoProfile -File apps/jimi-desktop/tests/CimFixtures.ps1
```

浏览器测试会创建收藏、任务和跑分记录，请使用隔离的测试服务。先停止已占用 3000 端口的本地实例。下例在已生成 `out/runtime` 的仓库根目录执行，需要 Chromium 及其系统依赖。

```sh
pnpm --filter @omnikit/web exec playwright install chromium
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=$(cd apps/web && node -p "require('@playwright/test').chromium.executablePath()")
export PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000
export ADMIN_PASSWORD=$(openssl rand -hex 32)
DATABASE_URL=memory:// PUBLIC_DATA_OFFLINE=1 node out/runtime/start.cjs &
server=$!
trap 'kill "$server"' EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$PLAYWRIGHT_BASE_URL/api/health"
node deploy/verify.mjs "$PLAYWRIGHT_BASE_URL"
pnpm test:e2e
# 可选。Firefox、WebKit 及其系统依赖需另行安装
pnpm --filter @omnikit/web exec playwright install firefox webkit
pnpm test:compat
pnpm test:accessibility
```

验证三个客户端的实际下载时，在带有全套文件的服务上使用 `node deploy/verify.mjs https://你的域名 --downloads`。自动检查见 [.github/workflows](.github/workflows)，只做验证。

## 继续开发

项目沿用原仓库的 Next.js、React、TypeScript、Tailwind、Drizzle 与 WinForms。共享契约和模块注册在 `packages/shared`，网页与 API 在 `apps/web`，跨平台打包在 `scripts`。

- [架构、接口与数据流](docs/architecture.md) · [0.5 工程与验证报告](docs/engineering-0.5.md) · [0.4 开发记录](docs/开发报告.md)
- [初始调研与设计决策](docs/research-and-design-decisions.md)保留最初的产品方向。现行行为以使用手册和代码为准。
- [第三方来源与许可](THIRD_PARTY_NOTICES.md)包含 Local Ops 的 MIT 声明、OrbitRun 独立部署边界、地图与新闻来源的使用条件。原创程序按 MIT 开源。
