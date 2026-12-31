# EMIMAP

**在一张世界地图上规划多站行程、找跨时区会议时间、追踪沿途国家的新闻。** 可以自己部署，地图测距和排期无需账号或 AI 密钥。

[English](README.en.md) · **[下载 0.5.1 Preview 2](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.1-preview.2)** · [0.5.0 正式版](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.0) · [预览版源码](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.2/EMIMAP-0.5.1-preview.2-source.tar.gz) · [使用手册](docs/user-guide.md) · [MIT](LICENSE)

**Preview 2 更新服务端**，运行包不含客户端安装文件。Windows、Android 与基米大师沿用 [Preview 1 客户端及校验值](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.1-preview.1)。

**免注册传文件**　手机和电脑打开「玩机器 → [设备直传](docs/transfer.md)」，核对校验码后即可双向收发。两台设备可在本地记住彼此，也能随时撤销。桌面工作台支持手动交换连接信息。

**在电脑上看 Agent 额度**　安装 [OrbitRun 1.6.0 Preview 2](https://github.com/YuanYcc/OrbitRun/releases/tag/orbitrun-v1.6.0-preview.2)，在 OrbitRun 打开本机授权，再到 EMIMAP「项目控制台 → OrbitRun」[确认配对](docs/orbitrun.md)。默认只读，不用注册。

![从东京经新加坡、珀斯、悉尼、奥克兰和苏瓦回到东京。地图与右侧列表同步显示路线、顺序和每段大圆距离](https://raw.githubusercontent.com/YuanYcc/EMIMAP/v0.5.0/docs/images/distance.png)

## 源码版新功能 · 世界时钟和本机行程

首页输入 `上海、东京、纽约、上海`，可直接生成一条闭环。点「保存行程」，下次从「本机行程」继续编辑站点、在途时间和停留时间。每个工作区可在当前浏览器保存 30 条。清除站点数据前请备份所需信息。

「换算与排期」支持 26 座城市。用同一条时间轴核对三地的当地日期和 UTC 偏移，再把选中的时刻带入会议日历。首页也可直接进入 [OrbitRun 额度](docs/orbitrun.md) 查看重置时间。

![首页的城市搜索、行程和三地世界时钟](docs/images/atlas-home.png)

[三地时钟与城市搜索](docs/world-clocks.md) · [保存与继续行程](docs/routes.md#保存行程下次继续)

### 试一次路线优化

从首页选择「东亚环线」，在地图的「行程」页点「优化行程顺序」。五个站点保留上海作为起点和终点，大圆总距离可从 **6,969.91 km 缩短到 5,952.87 km**。有固定安排时，先锁住对应站次再比较。

[查看路线示例](docs/routes.md) · [按当地时间排好每一段，导出日历](docs/trip-timeline.md)

![东亚环线优化预览，显示原编号、建议站次和缩短的距离](docs/images/route-optimizer.png)

以上功能需要运行本分支源码或连接部署了对应版本的站点。上方的历史下载包保持原版本。

## 第一次打开，试试东京、伦敦和纽约

1. **算距离。** 在「地点分析」依次选中三座城市，切换顺序和闭合行程。最多支持 12 个地点，能导出 GeoJSON。测量的是大圆距离，实际交通里程会有差异。
2. **约时间。** 核对三个城市的时区，找未来七天都方便的会议时段，导出 ICS。夏令时回拨时，可以明确选择同一个钟点的第一次或第二次。
3. **跟进变化。** 切到「国家简报」，选日本、英国和美国，按日期或来源筛选报道。把简报存进项目资料库，下次比较同一时间范围里的新增和移出条目。

## 下载 0.5.1 预览版

Windows 和 Android 预填 `https://agentmapqa.xyz`。可以换成自己的 HTTPS 地址，点击验证后才连接。Android 在线地图依赖所选站点，页内功能取决于该站点部署的版本。

| 你想做什么 | 从这里开始 |
| --- | --- |
| 在 Windows 电脑本地使用 | [Windows x64 完整包](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.1/EMIMAP-0.5.1-windows-x64.zip) · 解压后运行 `EMIMAP.exe` |
| 在浏览器中使用或自托管 | [预编译服务器](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.2/EMIMAP-0.5.1-preview.2-server-runtime.tar.gz) · 需要 Node.js 24，启动方法见下方 |
| 在手机上测试设备 | [Android 8+ APK](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.1/EMIMAP-0.5.1-android.apk) · 原生检测可独立运行，在线工作台需连接 HTTPS 站点 |
| 只用 Windows 检测工具 | [基米大师](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.1/JimiMaster-0.5.1-win-x64.zip) · 需要 .NET 10 Desktop Runtime x64 |

> Windows 包未签名。本次 Android 包沿用正式版签名与包名，安装会升级 0.5.0。早期 dev.2 与它使用不同包名，数据不自动互通。部分模拟器的内置网页无法启动，可改用系统浏览器。升级前先备份，下载后核对 [Preview 2 服务端 SHA-256](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.1-preview.2/SHA256SUMS)。

**已有服务器**　沿用原域名、数据库和配置，按[升级与回滚说明](deploy/agentmapqa.md)替换 web 服务。手机在线工作台的新功能需要站点同步升级。

### 在本机启动网页

下载上表的服务器包，在下载目录执行以下命令。

```sh
mkdir EMIMAP-preview-2 && cd EMIMAP-preview-2
tar -xzf ../EMIMAP-0.5.1-preview.2-server-runtime.tar.gz
node runtime/start.cjs
```

打开 <http://127.0.0.1:3000>。首次启动会初始化本机数据库。要让其他设备访问，请先阅读[部署、HTTPS 与备份](https://github.com/YuanYcc/EMIMAP/blob/main/deploy/README.md)。

### 数据放在哪里

- **浏览器**保存项目资料库和任务。换浏览器或域名前分别导出备份，服务器备份不包含这些资料。
- **服务器**保存网址和公开新闻索引。新闻更新、在线检索与街道图层需要联网。模型功能可选，个人模型请求可能经过你使用的服务器。
- **设备间传文件**可用同一 HTTPS 站点配对，0.5.1 还支持手动交换连接信息。两端确认后通过 WebRTC 直传，单文件最多 16 MiB，Android 内置工作台限 8 MiB 文本。[网络要求和限制](docs/transfer.md)

<details>
<summary>查看项目资料库实测截图</summary>

![项目资料库中的公开简报快照](https://raw.githubusercontent.com/YuanYcc/EMIMAP/v0.5.0/docs/images/library.png)

</details>

## 开发与反馈

下方示例获取最新的 `main`。如需复现服务端运行包，请选择[对应的源码标签](https://github.com/YuanYcc/EMIMAP/tree/v0.5.1-preview.2)。可查看 [正式版源码](https://github.com/YuanYcc/EMIMAP/tree/v0.5.0) 和 [服务器部署指南](deploy/agentmapqa.md)。

```sh
git clone --branch main --depth 1 https://github.com/YuanYcc/EMIMAP.git
cd EMIMAP
npm install -g pnpm@12.21.0
pnpm install --frozen-lockfile
pnpm dev
```

开发服务默认位于 <http://localhost:3000>。技术栈包括 Next.js、TypeScript、MapLibre、PGlite 和 PostgreSQL。[架构](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0/docs/architecture.md) · [测试与性能对照](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0/docs/engineering-0.5.md) · [OrbitRun 接入](https://github.com/YuanYcc/EMIMAP/blob/main/docs/orbitrun.md) · [第三方许可](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0/THIRD_PARTY_NOTICES.md)

如果你发现了时区、跨日期变更线或地图显示问题，欢迎[提交可复现的例子](https://github.com/YuanYcc/EMIMAP/issues/new)。请用公开地名代替私人地址，附上日期、浏览器和预期结果。项目对你有用的话，欢迎点 Star，或分享给需要一起排期的同事。
