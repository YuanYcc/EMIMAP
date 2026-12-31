# OrbitRun 配额与手动预约

EMIMAP 把本地任务看板与独立的 [OrbitRun](https://github.com/YuanYcc/OrbitRun) 对接。管理员在 `/admin` 中打开「OrbitRun」，也可直达 `/console?tab=orbit`，按剩余额度筛选工具、查看即将重置的周期、试算一次工作的消耗，并决定是否登记手动预约。任务标题、备注、关联资料、截止日期留在本机浏览器。预约不会执行命令、启动模型或自动派发任务。

两者独立部署，EMIMAP 仅由服务端访问固定的 v1 HTTP 接口。EMIMAP 的 MIT 分发包不包含 OrbitRun 的源码、前端或可执行文件。部署与修改 OrbitRun 时请单独遵循其 AGPL-3.0 及上游许可，见[第三方声明](../THIRD_PARTY_NOTICES.md)。

## 同一台电脑，免注册配对

1. 使用支持本机授权的 OrbitRun 桌面版和 EMIMAP 0.5.1 或更新的桌面版。用同一系统用户至少启动一次 OrbitRun。网页、Android 及早期预览包无法使用本机授权。
2. 在 OrbitRun 的 Agent 列表上方打开「EMIMAP 本机授权」。在 EMIMAP 点一次性提示中的「查看配对选项」，也可随时进入「控制台 → OrbitRun」，点「重新检查」和「配对并只读连接」。提示能关闭，会自行消失。
3. 核对工具名称、读数时间与额度窗口。未采集到的数据保留为未知。只读模式不会写入队列。
4. 确需手动预约时，在 OrbitRun 桌面配置目录的 `.env` 中启用 `ONWATCH_EXPERIMENTAL=1`，重启 OrbitRun。该开关也会开启其他实验功能。回到 EMIMAP 点击「允许手动预约」，逐次核对项目与预留比例。要结束写入，点「切回只读」。
5. 在 EMIMAP 点「断开配对」，或关闭 OrbitRun 的授权开关。关闭授权会让当前密钥失效。若要彻底清除自动重连意愿，请同时在 EMIMAP 断开。已有预约、工具凭据和历史不会删除。

连接只经过 127.0.0.1。OrbitRun 在当前用户的资料目录写入临时连接信息，Windows 使用 `%LOCALAPPDATA%\OrbitRun\DesktopPreview`，Linux 使用 `${XDG_DATA_HOME:-$HOME/.local/share}/OrbitRun/DesktopPreview`。密钥仅供本机进程验证请求与响应，前端不接收密钥。请保护系统账号，避免把运行中的资料目录同步给其他人。不要把连接文件或桌面端口对外公开。两个程序均需运行。已有 `ORBITRUN_BASE_URL` 的环境优先使用下面的独立服务配置。

手机与电脑之间的[设备直传](transfer.md)另行配对，设备不能通过文件传输权限读取 OrbitRun。

## 管理员配置独立服务

1. 按 [OrbitRun 的部署说明](https://github.com/YuanYcc/OrbitRun) 启动独立服务。使用专门的管理账号和强密码。两端在同一台机器时，可设 `ONWATCH_HOST=127.0.0.1`、`ONWATCH_PORT=9211`。用 `ONWATCH_ADMIN_USER` 和 `ONWATCH_ADMIN_PASS` 提供服务凭据。检查 `GET /api/v1/health` 是否可用。该探针公开可读，仍需验证其他接口的权限。
2. 在 **EMIMAP 服务端** 设置以下变量，重启后以管理员身份打开「OrbitRun」。不要使用 `NEXT_PUBLIC_` 前缀，也不要把密码写入 URL、仓库或任务卡。

| 变量 | 含义 |
| --- | --- |
| `ORBITRUN_BASE_URL` | 例如 `http://127.0.0.1:9211`。可带反向代理路径前缀，省略 `/api/v1`。留空即停用。 |
| `ORBITRUN_USER`、`ORBITRUN_PASSWORD` | 与 OrbitRun 一致的服务凭据，使用 HTTP Basic。成对设置。仅回环地址允许无凭据尝试只读访问。 |
| `ORBITRUN_QUEUE_WRITE` | 默认关闭。只在允许管理员提交手动预约时设为 `1`，还需要有效的服务凭据。 |
| `ORBITRUN_ALLOW_INTERNAL_HTTP` | 默认关闭。仅限隔离容器网络，设为 `1` 才允许 `http://orbitrun:9211` 这样的固定服务名。 |

3. 远程连接使用可信 HTTPS 服务。回环 HTTP 仅允许 `127.0.0.1`、`localhost` 或 `[::1]`。服务地址不接受用户名、密码、查询串、片段或编码路径。请求不跟随跳转。容器内的回环地址指向该容器自身。
4. 队列是 OrbitRun 的实验功能。确实需要时，在隔离、受控的服务上设置 `ONWATCH_EXPERIMENTAL=1` 并重启。该开关还会启用其他上游实验功能。OrbitRun 需要可写的文件数据库目录，使用同目录下的 `queue.json`。没启用队列仍可查看工具。

EMIMAP 只读取 OrbitRun 已存储的数据，不会主动要求提供方刷新。每次检查并行请求 `health`、`agents?view=summary`、`quota?provider=codex&quota=five_hour` 与 `queue?view=summary`，每个请求超时约 3.8 秒，单个响应上限 512 KiB。相同配置的并发读取共用正在进行的请求。管理接口禁止缓存。开启「30 秒自动刷新」时，只在页面可见时轮询。

## 筛选工具和核对重置时间

![OrbitRun 只读连接下的额度筛选和重置时间清单（演示数据）](images/orbit-planning.png)

图中使用演示数据。点选「额度达标」后，五个工具中有两个符合 20% 的门槛。未来 24 小时内的两次重置都来自 Codex CLI，分别对应 5 小时和 7 天周期。

1. 在「按额度筛选」中输入工具名称，或开启「仅已检测」隐藏未检测到的工具。四个按钮显示当前搜索范围内的工具数。点选一种状态会同时筛选工具明细和「即将重置」，再次点击即可取消。
2. 拖动「最低剩余额度」调整门槛，默认值为 20%。例如，短周期剩余 64%、长周期剩余 10.5% 的工具归在「不足或用尽」。把门槛降至 10%，如果两个读数都有效，这个工具就会出现在「额度达标」中。
3. 在「即将重置」中查看未来 6 小时、24 小时或 7 天的重置时间。清单按设备本地时间排序，优先展示最近三项。点击「展开全部」查看其余项目，点击其中一项可定位到工具对应的周期。只有近期读数中明确给出的未来重置点才会列入。同一工具可能有两项，只知道一个周期时也会单独列出该周期。

| 状态 | 判定方式 |
| --- | --- |
| 额度达标 | 每个适用周期都有近期读数，余额达到门槛且大于 1%。 |
| 不足或用尽 | 任一有效读数低于门槛或不超过 1%，即使另一周期未知也会提示。 |
| 数据不足 | 没有已知的不足，但有适用周期缺少近期读数，或旧接口仅给出单窗口摘要。 |
| 不适用 | 两个周期均明确标为不适用。 |

这些操作只使用本页已获取的摘要。筛选门槛不会修改手动预约的启动条件，达标也不能保证模型请求成功。点击「重置筛选」可恢复默认门槛和 24 小时范围。

## 如何读数和试算

- 未采集、读数过期、提供方不可用、接口拒绝访问分别显示。无样本时不会假定还剩 100%。
- 数字是**剩余额度**。5 小时与 7 天的采样时间、余额、重置时间独立显示，明细和队列中的时间均为 UTC。超过 15 分钟、来自未来、已重置或被上游标为历史的读数不参与额度判定、重置清单或试算。暂停轮询或刷新失败后，页面仍会检查已有读数是否过期。
- 展开「额度试算」，按各自周期总额度的百分比填写预计消耗。若短周期剩 64%、长周期剩 10.5%，分别填写 10 和 4，预计剩 54% 和 6.5%。长周期改成 11 时，该周期就会超额。不同周期的百分比不能相加。缺失或未填写的适用周期保持未知，明确不适用的周期可跳过。
- 试算仅做当前余额减法，不计其他预约及后续用量，输入不会提交到服务。OrbitRun 的队列还要检查自己的样本、预估用量、优先级及项目预算。
- 兼容上游旧接口时，未注明周期的单窗口按原样显示。上游只给出采样时间和新鲜标记时，页面显示「未报告重置时间」，不会借用另一周期的日期。

## 手动预约和排错

从「项目任务」卡片或队列的「手动预约」进入，填写项目简称、类型、优先级 1 至 5、预留比例 0 至 100% 和最低剩余 1 至 100%。数字越大优先级越高。请避免把文件路径、网址或密钥写入项目名。

当前 Codex 5 小时窗口存在可核对的近期重置时间时，表单默认勾选它。同次采样的 5 小时余额低于启动门槛或预留量时，核对页会提示这次预约可能受限。提交时会再次核对重置点。没有重置点或取消勾选时仍可登记，但 OrbitRun 会把这条记录标为「受限」。点击「核对预约」后仍可返回修改。只有点击「确认发送预约」才写入，上游的比例字段用 0 至 1 的小数表示。

| 现象 | 如何处理 |
| --- | --- |
| 已登记但受限 | 查看回执或队列中的原因。检查是否缺少重置点、同一周期样本不足、低于最低剩余或被更高优先级预约占用。配套分支的趋势估计至少需要同一账号、同一重置周期内 4 个有效样本。就绪仅表示可供人工处理。重置点不会自动删除手动预约，保留的待处理记录仍可能影响后续可用额度。 |
| 无法访问或格式异常 | 核对服务地址、凭据、反向代理的认证和 JSON 响应。旧服务若返回完整命令、输出或大量历史，超过体积上限时建议改用支持摘要的版本。 |
| 窗口变化，HTTP 409 | 退出核对并刷新，按最新窗口重新确认。冲突的请求标识也会得到 409。 |
| HTTP 429 | 每分钟最多 10 次提交尝试，同一请求标识或相同内容 90 秒内限一次。先查看队列。多实例部署请使用共享缓存，单机内存缓存不能跨重启防重。 |
| 结果未确认、网络中断 | 先检查队列，不要连续重试。页面展示、搜索和筛选最近 40 项，更早的记录请在 OrbitRun 核实。后台刷新失败会暂时锁定提交并保留当前核对内容或回执。管理会话过期则清空受保护的内容。 |

EMIMAP 只在核对回执后对 `POST /api/admin/console` 返回 HTTP 201。实测两个上游版本使用 HTTP 200，兼容的 201 响应也要通过同一校验。旧服务须出现新的匹配记录，仅凭成功状态码无法确认写入。支持请求标识的配套分支还会校验 UUID v4、项目及预约参数。同一标识的重复写入在记录仍存在时只产生一条记录。跨进程写入保护要求所有写入方使用配套版本的队列锁，手改文件和旧进程不受保护。

## 已验证的接口版本

| OrbitRun 代码 | 隔离实例的行为 |
| --- | --- |
| [主线 44c09bd](https://github.com/YuanYcc/OrbitRun/commit/44c09bd) · `VERSION` 为 2.15.0 | 9 个工具。单窗口读数，使用独立的 Codex 配额接口核对重置时间。 |
| [Preview 2 ae5b73c](https://github.com/YuanYcc/OrbitRun/commit/ae5b73c) · `preview/orbitrun-v1.4.2-preview.2` | 10 个工具。命名双窗口有独立采样时间和新鲜标记，主窗口重置点只匹配同名、同次采样。此提交的 `VERSION` 文件仍写 1.4.0，建议按提交核对。 |
| [配套开发分支](https://github.com/YuanYcc/OrbitRun/tree/dev/emimap-workspace-upgrade) 的提交 [40548ce](https://github.com/YuanYcc/OrbitRun/commit/40548cea85ed521e202822954071bca876e035c2)，基于 44c09bd | 9 个工具。增加同账号的命名窗口、独立重置时间、摘要响应、请求标识回执和跨进程队列锁。 |

旧接口保留上游实际给出的百分比与决策，无法从摘要反推出原始样本或识别混合账号。尤其主线旧版对接近 1% 的低用量有量纲误判风险。配套分支按百分数读取样本，预估时排除其他账号、其他重置周期和无效样本。

## 本机复验

使用 Node.js 24、仓库指定的 pnpm 及 Playwright Chromium。OrbitRun 使用对应提交的 Go 工具链，本次主线构建使用 Go 1.26.11。以下命令假设两个独立仓库并列放置，在 EMIMAP 根目录运行。运行目录 `out/orbit-runtime` 必须尚不存在，重复构建可更换名称。默认用 Chromium。可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定系统 Chromium 的路径。设置 `ORBIT_TEST_BROWSER=firefox` 或 `ORBIT_TEST_BROWSER=webkit` 可用 Playwright 配套浏览器复验同一流程。生产环境的管理会话使用 Secure Cookie，部署时请确保浏览器通过 HTTPS 访问。WebKit 测试依赖 OpenSSL 1.1.1 或更新版本的命令行工具，仅在回环地址临时生成自签名证书，浏览器上下文限制在本次测试源。

```sh
(cd ../OrbitRun && ./app.sh --build)
pnpm install --frozen-lockfile
node --test apps/web/tests/loopback-https.test.mjs
pnpm --filter @omnikit/web exec vitest run tests/unit/orbit-integration.test.ts tests/unit/console.test.ts tests/unit/orbit-planning.test.ts
EMIMAP_STANDALONE=1 pnpm build
node scripts/assemble-runtime.mjs out/orbit-runtime
node apps/web/tests/orbit-live.mjs ../OrbitRun/onwatch out/orbit-runtime
```

单独验证筛选、定位、只读权限、试算草稿、断线后读数过期和管理会话失效后的数据清除时，可以使用模拟的 OrbitRun 摘要。启动隔离的 EMIMAP 测试服务，在测试进程中设置相同的临时 `ADMIN_PASSWORD` 和对应的 `PLAYWRIGHT_BASE_URL`，再运行以下命令。未设置测试密码时该用例会跳过。

```sh
pnpm --filter @omnikit/web exec playwright test tests/e2e/orbit-planning.spec.ts
```

在 Linux x86-64 上需要独立静态程序时，可将上方的 OrbitRun 构建命令换成以下命令。此构建保留 OrbitRun 原版号，核对 `git rev-parse HEAD` 可以区分不同开发提交。

```sh
(cd ../OrbitRun && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOFLAGS=-trimpath ./app.sh --build)
```

可单独复验只读、停用、未开启实验队列、未设置服务凭据和配置错误。每种情况都会检查页面上没有提交入口，直接向管理接口写入也无法生成记录。

```sh
for mode in --read-only --disabled --no-queue --no-credentials --invalid-config; do
  node apps/web/tests/orbit-live.mjs ../OrbitRun/onwatch out/orbit-runtime "$mode" || exit 1
done
```

仅对支持队列请求标识的配套分支追加压力测试。

```sh
node apps/web/tests/orbit-live.mjs ../OrbitRun/onwatch out/orbit-runtime --stress
```

脚本只接受显式传入的本地可执行文件与构建目录。它在 `out/` 下创建临时主目录，在回环随机端口运行两个服务，使用随机测试凭据、离线数据和临时 SQLite 配额样本，结束时关闭服务并清理样本。需要截图时可设置 `ORBIT_TEST_CAPTURES` 为输出目录。测试不使用真实账号、外部模型或命令派发。压力测试先追加 26.4 万条乱序历史快照（52.8 万个配额值），核对当前的双窗口余额和队列状态，再以 8 路并发提交 24 次 CLI 写入和 24 对重复 HTTP 预约，核对 48 个独立项目，且每项均为未授权、无命令的手动记录。最后重启 OrbitRun，使用浏览器最初的请求标识重试一条已不在最近 40 项内的预约，并核对相同标识配合不同参数时的冲突响应。

## 本次联调结果

Linux x86-64 上，Chromium 分别连接上表三个 OrbitRun 实例，Firefox 与 WebKit 连接配套分支。三款浏览器均通过登录、余额核对、确认与取消、重复提交、任务隐私、掉线保留回执、读数过期和会话失效检查。检查了浅色和深色主题，以及 320、375、768、1024 和 1366 像素宽的页面布局。五种受限配置均未写入队列。

配套分支的 Linux x86-64 静态构建在三款浏览器上分别通过了 `--stress`。追加 26.4 万条历史快照后仍返回 64% 和 10.5% 两个最新余额。8 路混合写入获得 48 条不同预约，未发现覆盖或重复。重启后原请求返回同一回执，修改后返回 HTTP 409，两次均未新增记录。

作为查询性能对照，在配套分支优化历史查询前后分别生成同规模的连续两分钟采样，同时读取工具摘要、Codex 短周期和队列摘要。取每轮最慢接口的响应时间，三轮中位数从 3.89 秒降至 0.54 秒。该结果仅反映本机合成数据的表现，会随硬件、并发负载和历史分布变化。

在配套 OrbitRun 仓库执行 `./app.sh --smoke` 和 `./app.sh --test-frontend`，构建检查、Go 静态检查、全部短测试及 89 项仪表盘前端测试通过。全量 `./app.sh --test` 的 29 个包通过竞态检测，`internal/web` 在共享四核环境触发单包 20 分钟上限。保留竞态检测和覆盖率，按测试名分三组复验，逐一核对 1427 个常规测试。另在仅有回环网络的环境启用仪表盘、Mistral 和 ZenMux 三个合成夹具，1430 个顶层测试均已通过。仪表盘在 Chrome 下生成 42 张截图，未报告页面错误。ZenMux 的虚拟时间测试使用 Playwright 配套的 Chrome Headless Shell。
