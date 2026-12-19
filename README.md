# EMIMAP

**在一张世界地图上规划多站行程、找跨时区会议时间、追踪沿途国家的新闻。** 可以自己部署，地图测距和排期无需账号或 AI 密钥。

[English](README.en.md) · [下载 0.5 预览版](https://github.com/YuanYcc/EMIMAP/releases/tag/v0.5.0-dev.2) · [使用手册](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/docs/user-guide.md) · [MIT](LICENSE)

![从东京经新加坡、珀斯、悉尼、奥克兰和苏瓦回到东京。地图与右侧列表同步显示路线、顺序和每段大圆距离](https://raw.githubusercontent.com/YuanYcc/EMIMAP/v0.5.0-dev.2/docs/images/distance.png)

## 第一次打开，试试东京、伦敦和纽约

1. **算距离。** 在「地点分析」依次选中三座城市，切换顺序和闭合行程。最多支持 12 个地点，能导出 GeoJSON。测量的是大圆距离，实际交通里程会有差异。
2. **约时间。** 核对三个城市的时区，找未来七天都方便的会议时段，导出 ICS。夏令时回拨时，可以明确选择同一个钟点的第一次或第二次。
3. **跟进变化。** 切到「国家简报」，选日本、英国和美国，按日期或来源筛选报道。把简报存进项目资料库，下次比较同一时间范围里的新增和移出条目。

## 怎么开始

Windows 和 Android 预填 `https://agentmapqa.xyz`。可以换成自己的 HTTPS 地址，点击验证后才连接。Android 在线地图依赖所选站点，页内功能取决于该站点部署的版本。

| 你想做什么 | 从这里开始 |
| --- | --- |
| 在 Windows 电脑本地使用 | [Windows x64 完整包](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/EMIMAP-0.5.0-dev.2-windows-x64.zip) · 解压后运行 `EMIMAP.exe` |
| 在浏览器中使用或自托管 | [预编译服务器](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/EMIMAP-0.5.0-dev.2-server.tar.gz) · 需要 Node.js 24，启动方法见下方 |
| 在手机上测试设备 | [Android 8+ APK](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/EMIMAP-0.5.0-dev.2-android.apk) · 原生检测可独立运行，在线工作台需连接 HTTPS 站点 |
| 只用 Windows 检测工具 | [基米大师](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/JimiMaster-0.5.0-dev.2-win-x64.zip) · 需要 .NET 10 Desktop Runtime x64 |

> 0.5 是公开预览版。Windows 包未签名，Android 使用开发证书，部分模拟器的内置网页无法启动，可改用系统浏览器。升级前先备份，下载后核对 [SHA-256](https://github.com/YuanYcc/EMIMAP/releases/download/v0.5.0-dev.2/SHA256SUMS)。

### 在本机启动网页

下载上表的服务器包，在下载目录执行以下命令。

```sh
tar -xzf EMIMAP-0.5.0-dev.2-server.tar.gz
cd EMIMAP-0.5.0-dev.2-server
node runtime/start.cjs
```

打开 <http://127.0.0.1:3000>。首次启动会初始化本机数据库。要让其他设备访问，请先阅读[部署、HTTPS 与备份](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/deploy/README.md)。

### 数据放在哪里

- **浏览器**保存项目资料库和任务。换浏览器或域名前分别导出备份，服务器备份不包含这些资料。
- **服务器**保存网址和公开新闻索引。新闻更新、在线检索与街道图层需要联网。模型功能可选，个人模型请求可能经过你使用的服务器。
- **设备间传文件**用同一 HTTPS 站点配对，两端确认后通过 WebRTC 直传，单文件最多 16 MiB。[网络要求和限制](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/docs/transfer.md)

<details>
<summary>查看项目资料库实测截图</summary>

![项目资料库中的公开简报快照](https://raw.githubusercontent.com/YuanYcc/EMIMAP/v0.5.0-dev.2/docs/images/library.png)

</details>

## 开发与反馈

本页介绍的是 [0.5 预览版源码](https://github.com/YuanYcc/EMIMAP/tree/v0.5.0-dev.2)。`main` 上的应用仍为 0.4，[查看对应开发说明](https://github.com/YuanYcc/EMIMAP/blob/5f666d249380998a453a0e277b2adcef848e2716/README.md)。复现上面的功能请使用指定标签。

```sh
git clone --branch v0.5.0-dev.2 --depth 1 https://github.com/YuanYcc/EMIMAP.git
cd EMIMAP
npm install -g pnpm@12.21.0
pnpm install --frozen-lockfile
pnpm dev
```

开发服务默认位于 <http://localhost:3000>。技术栈包括 Next.js、TypeScript、MapLibre、PGlite 和 PostgreSQL。[架构](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/docs/architecture.md) · [测试与性能对照](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/docs/engineering-0.5.md) · [OrbitRun 接入](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/docs/orbitrun.md) · [第三方许可](https://github.com/YuanYcc/EMIMAP/blob/v0.5.0-dev.2/THIRD_PARTY_NOTICES.md)

如果你发现了时区、跨日期变更线或地图显示问题，欢迎[提交可复现的例子](https://github.com/YuanYcc/EMIMAP/issues/new)。请用公开地名代替私人地址，附上日期、浏览器和预期结果。项目对你有用的话，欢迎点 Star，或分享给需要一起排期的同事。
