# EMIMAP 桌面工作台

## Windows 用户

适用于 Windows 10/11 x64。下载后核对 SHA-256，完整解压目录再启动 EMIMAP.exe，例如解压到 D 盘的 EMIMAP 文件夹。不要在压缩包里单独运行 EXE。此版本没有 Authenticode 签名。完整包内置运行时，启动时只监听本机地址。

### 0.5.1 本机连接

打开新版 OrbitRun 桌面版，在 Agent 列表上方启用「EMIMAP 本机授权」。回到 EMIMAP 的「控制台 → OrbitRun」点「重新检查」，确认只读配对。无需注册。可随时在任一端断开。手动预约还需 OrbitRun 开启实验队列并在这里额外授权，每次由你确认。设备间传文件请在「玩机器」中单独配对，双方先核对提示再确认。

### 0.5 版新增

* 「项目资料库」把途经点、简报、资源、读数和笔记放在同一项目。资料保存在桌面端的当前用户目录，任务、资料和网址请分别备份。基米大师「导出读数」的 JSON 可以导入资料库比对。
* 地点分析可按顺序规划 12 个点的路线并比较各地时间。当地名或联网服务不可用时，仍可手动输入坐标、导入 GeoJSON、校正时区和导出日历。
* 在「资源检索」选择「仅查本机目录」即可离线检索。「玩机器 → 设备直传」可在桌面版用「手动交换」直接配对。也可以在两台设备的系统浏览器中打开同一个可信的 EMIMAP HTTPS 站点，用配对码连接。不要将桌面服务改为监听局域网地址。

### 使用与升级

* 「电脑检测与跑分」可以读取系统配置、运行浏览器负载或打开内置「基米大师」。原生和浏览器是两种负载，分开比较。基米大师的网络操作请阅读 README-Jimi.md。
* 无需部署 EMIMAP 服务器即可使用本机工作区。离线时可以用内置地图、地名、网址、控制台和跑分。更新新闻、街道瓦片及在线检索需要联网，新闻会使用已有索引并提示时效。
* 设置和榜单预填 https://agentmapqa.xyz，可改为其他可信 EMIMAP 服务器的 HTTPS 根地址，验证后启用远端榜单。本机成绩不会自动上传。勾选新闻连接后可使用同一站点的索引和新闻授权码。启用个人模型或搜索密钥时，新闻由本机服务处理。断开后恢复本机榜单。关闭客户端会清除本次新闻授权。
* 「个人 AI 解读」要求自己提供模型。使用 Ollama 时先下载可用的模型，启动默认的本机服务并在设置里填写名称，例如 qwen3:4b。EMIMAP 不随包分发模型权重。也可连接自己的云模型，服务商会按其条款收费。账号的新闻授权不会为硬件解读付费。
* 工作区保存在 Windows 用户资料的 %APPDATA%\EMIMAP 目录内。升级前退出程序并备份完整目录。便携版无需管理员安装，删除解压目录可以移除程序，保留资料后可以换版本继续使用。退出主程序时，请另行关闭仍在工作的基米大师。
* 使用本机 OrbitRun 时，请在启动前设置 EMIMAP_LOCAL_ORBITRUN_BASE_URL、EMIMAP_LOCAL_ORBITRUN_USER 和 EMIMAP_LOCAL_ORBITRUN_PASSWORD。默认只读。确实需要队列预约时再给本机进程设置 EMIMAP_LOCAL_ORBITRUN_QUEUE_WRITE=1。服务和许可证独立。禁止在分发包内写入密码。

## 从源码打包

使用 Node.js 24、仓库固定的 pnpm、.NET 10 SDK 和 Python 3.10 以上版本。在仓库根目录完成依赖安装后，下载 [Electron v45.7.0 Windows x64 官方包](https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-win32-x64.zip)。打包脚本会核对固定 SHA-256，并带上 Electron、Chromium、.NET 和本项目的许可文件。

```sh
EMIMAP_STANDALONE=1 pnpm build
dotnet publish apps/jimi-desktop/src/JimiMaster.csproj -c Release -r win-x64 --self-contained true -o out/jimi-full
python3 apps/desktop/package.py electron-v45.7.0-win32-x64.zip out/jimi-full out
```

打包脚本仅在本地输出文件并登记下载清单。开发时服务端可用带端口的 127.0.0.1 HTTP 回环站点。实际部署请用 HTTPS。

第三方许可文件见根目录及 resources/app/runtime/licenses。EMIMAP 原创部分为 MIT。OrbitRun 需用户自行运行，未打入本程序。
