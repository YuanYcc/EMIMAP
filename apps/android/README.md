# EMIMAP Android 客户端

Android 8.0+（API 26），目标 API 36。原生部分采用 Java 和 Android 系统组件，安装包只申请联网权限。开发版包名为 `org.emimap.android.preview`，与正式版使用的 `org.emimap.android` 隔离。两者不会共享应用数据。切换签名或卸载前请导出记录。

## 本机模式

首次打开即可查看系统报告的机型、芯片、指令集、应用可见处理器数量、可用内存、数据分区、当前显示模式、部分电池指标与传感器列表。字段依赖 Android 版本和厂商开放程度。未读取 IMEI、序列号、联系人、定位或传感器原始读数。

- Android-1 测试包含单线程、最多四任务并行、内存复制、离屏图形以及可关闭的临时文件写入。计算和内存取三轮中位数，图形采用 256 × 256 GLES 2.0 离屏渲染和逐帧回读。文件写入申请 8 MiB，刷新、回读校验，最后删除。缓存目录可用空间小于 64 MiB 时跳过。
- 运行期间保持前台。可主动停止，切至后台也会中断，中断的轮次不会进入历史。部分测试失败会显示未完成。最近 12 次记录仅在应用本地保存，可通过系统文件选择器导出文本。
- 历史中的「导出读数 JSON」只保存选定一轮的时间、Android-1 套件、可用并发数和读数，不附硬件型号或账户。旧记录没有并发数时保留空值。可在 EMIMAP 0.5「项目资料库」导入比较。含设备配置的完整报告为单独选项。
- “个人 AI 解读”直连用户确认的 HTTPS OpenAI 兼容接口，填写含版本的根地址、模型和个人密钥。只发送已选字段与分析提示，不跟随跳转，不经过 EMIMAP 服务端。模型结论需自行核实。

## 在线工作台

在应用中输入自己的 EMIMAP HTTPS 根地址，验证 `/api/health` 后可进入手机网页、地图或浏览器测试。服务端开启了额外 HTTP Basic 网关时无法直接通过验证。健康检查不证明站点归属，请自行核对域名。新安装预填 https://agentmapqa.xyz，可编辑，点击验证后才连接。

点击“读取在线榜单”直接读取所选站点的 `GET /api/bench/leaderboard`，不依赖网页组件，不提交原生记录。最多显示 20 条同版本 CPU-1 成绩，可手动刷新或取消，换站点会清空应用内的榜单显示。

可从站点工具打开地图、项目资料库、项目控制台、网址、资源检索或网页跑分。内置网页使用独立的 `:online` 进程，检测到低于 111 的 WebView 会提示更新或使用系统浏览器。若网页组件意外退出，原生模式和读取在线榜单仍可用。验证后不会自动打开网页。系统浏览器、应用内网页和原生记录各自独立，清除站点数据前先备份。

网页无法直接读本机报告。导入由你在系统文件选择器中指定文档。新版网页导出时，手动选择保存，应用从当前导出对话框分段取出文本，再由你选保存位置，最多 8 MiB。旧版客户端可复制文本。无常驻 JavaScript 原生桥，不允许任意文件访问、混合内容或第三方 Cookie。「玩机器 → 设备直传」支持免注册配对。工作台限 8 MiB 以内的 UTF-8 JSON、GeoJSON、TXT、MD 和 ICS 文件，其他格式请使用系统浏览器。详见[直传说明](../../docs/transfer.md)。

榜单只接收用户主动运行并提交的浏览器 CPU-1 挑战。Java、浏览器与 Windows 原生负载都不同，原生成绩不进入浏览器排行。模拟器、虚拟机、节能、温度、前后台和图形驱动都影响测试。

## 构建与检查

从仓库根目录运行。需要 Python 3.10+、JDK 21、Android SDK Platform 36、Build Tools 36.0.0，设置 `ANDROID_HOME` 且将 JDK 的 bin 加入 PATH。使用官方 SDK 的 aapt2、D8、zipalign、apksigner 和 aapt。构建脚本无需 Gradle 或下载第三方库。

```bash
python3 apps/android/build.py --test-only

# 首次创建自己的签名密钥，在源码仓库以外妥善保管，密码由 keytool 交互读取
umask 077
keytool -genkeypair -alias emimap -keystore "$HOME/emimap-release.p12" \
  -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 3650 \
  -dname 'CN=EMIMAP Development Preview'

# --register 使用 Node.js 在本机将 APK、校验值和证书摘要加入下载页
read -rsp '签名密码 ' EMIMAP_KEY_PASS
export EMIMAP_KEY_PASS
python3 apps/android/build.py --keystore "$HOME/emimap-release.p12" --register
unset EMIMAP_KEY_PASS
```

APK 默认输出到根目录的 `out/`。该脚本会运行 JVM 测试，签名后校验签名、对齐、包名和权限。正式分发需使用项目方长期保管的签名并递增 manifest 中的 versionCode。交付只含签名证书公钥摘要，没有私钥。

```bash
adb install -r out/EMIMAP-0.5.1-android.apk
adb shell am start -W -n org.emimap.android/org.emimap.android.MainActivity
```

在自有测试设备上验证完整跑分、取消、关闭文件测试、历史对比与导出、系统深色模式、错误站点输入和前后台切换。正式部署后验证有效 HTTPS 证书下的在线榜单、地图库、外链跳转、站点清理、个人模型与真机耗电。
