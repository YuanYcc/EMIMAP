# EMIMAP 0.5 开发版 · 许可与来源

本仓库的原创程序采用 [MIT](./LICENSE)。开源代码、数据、商标及联网服务各有适用条件。分发时请保留本页和相应许可文件。开发包没有捆绑任何个人密钥、新闻库或模型权重。

## 项目参考

- 设备直传在浏览器本地使用 [qrcode.react](https://github.com/zpao/qrcode.react) 4.2.0（ISC 许可）绘制一次性邀请二维码，许可文本包含在运行依赖告知文件中。
- [Local Ops](https://github.com/laogou717/local-ops/tree/3eb85f9eb519284c6eb56799ae63e6d1f86cb08c) 由 laogou717 提供。参考其服务健康状态、诊断建议、任务分区与操作确认方式，在现有 Next.js 项目中实现。保留[原 MIT 许可及版权声明](./licenses/local-ops.MIT.txt)，下载中心也可获取原文。
- [OrbitRun](https://github.com/YuanYcc/OrbitRun) 以独立进程运行，由管理员另行安装。EMIMAP 仅调用其 HTTP API。分发包没有合入 OrbitRun 或 onWatch 的源代码、二进制或网页资产。上游继续适用各自许可证。自行部署或修改该服务前请核对上游 AGPL-3.0 等义务，包括适用时向远程用户提供对应源码。
- 网页运行依赖、Next.js 内附的许可文件和 [PostgreSQL 许可](./licenses/postgresql.txt) 在安装固定依赖后，由 `apps/web/scripts/prepare-notices.mjs` 汇总至 `public/third-party-licenses.txt`。站点可从下载中心获取。MapLibre GL JS 的主要线程与 Worker 来自相同的锁定版本。
- Windows 完整包另附 Electron、Chromium、.NET 与 Windows Desktop 的授权或告知文件。独立基米大师小包使用外部安装的运行时。Android 版使用系统 SDK 和系统 WebView。各操作系统及运行环境按其提供者条款使用。
- 原网址导引中部分品牌轮廓来自 [Simple Icons 11.15](https://github.com/simple-icons/simple-icons/tree/11.15.0)。商标、品牌名称及图形仍属各权利人，收录或引用不表示合作或认可。

## 地理数据

- 制图基础数据 Made with [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)（公有领域）。国家与地区、湖泊和地名经裁剪、投影和简化。版本及上游文件 SHA-256 见 `apps/web/public/atlas/manifest.json`。仅供参考，边界显示不代表法律意见。
- 离线时区推断使用 [PhotoStructure/tz-lookup](https://github.com/photostructure/tz-lookup) 11.8.0（[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)）。时区边界来自 [timezone-boundary-builder](https://github.com/evansiroky/timezone-boundary-builder)，含 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 的数据（[ODbL](https://opendatacommons.org/licenses/odbl/)）。压缩边界只用于推断时区名，实际换算依赖用户设备的时区规则。
- 街道底图与在线地名查询 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，数据按 [ODbL](https://opendatacommons.org/licenses/odbl/) 开放。运营者需遵守 [瓦片](https://operations.osmfoundation.org/policies/tiles/)及 [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) 使用政策，保留界面署名，避免批量抓取，流量较大时请更换服务或自托管。

## 联网内容

- 地点摘要、[英文时事](https://en.wikipedia.org/wiki/Portal:Current_events)和[中文时事](https://zh.wikipedia.org/wiki/Portal:新闻动态)来自 Wikipedia 贡献者。节选、简化、分类、翻译或其他改编部分在适用时按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 共享。原页及参与者历史见对应来源链接。事件日期与报道发布日期可能不同。
- [Global Voices](https://globalvoices.org/) 与[联合国新闻](https://news.un.org/zh/)的公开订阅源用于新闻索引。保留来源、作者（存在时）与原文链接，内容权利以各条原始发布页和转载政策为准。第三方文章及图片未划入本项目 MIT 许可。转发或商用前请另行核对。
- GitHub、npm、Steam、Brave Search、Tavily、OpenAI、Gemini 和其他用户配置的提供者适用各自服务条款。涉及个人凭据的检索和 AI 结果不会进入共享新闻库。将本程序部署为服务时应明确数据处理范围、费用、留存和上游许可。
