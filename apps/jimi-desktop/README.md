# 基米大师 0.5 开发预览版

EMIMAP 的 Windows x64 本机工具，沿用原生 WinForms 架构。先核对下载页的 SHA-256，再完整解压到本机目录。这批预览包没有 Authenticode 签名。

- 下载完整 Windows 工作台可直接运行 EMIMAP.exe，进入「基米大师」或「电脑检测与跑分」。工作台已包含 .NET 10 桌面运行时。
- 独立小包需安装 [微软 .NET 10 Desktop Runtime x64](https://dotnet.microsoft.com/zh-cn/download/dotnet/10.0)，解压后运行 JimiMaster.exe。只装 8.0 运行时无法打开新版。
- 官方支持范围以 [Windows 与 .NET 支持列表](https://learn.microsoft.com/zh-cn/dotnet/core/install/windows) 为准。请使用仍在安全维护期内的系统。

## 五个工作区

用 Ctrl + 1 到 Ctrl + 5 跳到对应工作区，Ctrl + Tab 和 Ctrl + Shift + Tab 前后切换。右上角可切换深浅外观、导出报告。窗口较窄时导航保留文字，导出显示为图标。

1. **设备概览** 在启动时通过 Windows 本机接口读取基础配置。点「详细检测」后才调用内置 PowerShell 和 CIM，补充整机型号、显卡、驱动、内存条和磁盘。部分接口被策略拦截时，会注明字段来源或缺项。「更新余量」只刷新右侧内存和系统卷仪表，不会替换配置快照。容量单位为 GiB。系统卷按当前用户可用空间计算。
2. **性能测试** 预热后对 CPU、内存各测三轮，展示中位数。并行最多八个任务。可关闭 32 MiB 临时文件测试。开启时写入并刷新，读取校验后自动清理，读取结果受系统缓存影响。两次完成后可查看本次、上次和变化，并发数不同或未测的项目不比较。接通电源、关闭后台高负载后再测。WinSAT 图形测试取决于系统与驱动。停止操作保留上次成功结果。
3. **网络与 DNS** 在本机核对网卡后再选具体设备。无法核验时只显示可读信息。应用或恢复 IPv4 DNS 前会把原配置保存在 %LOCALAPPDATA%\JimiMaster 下。要回滚，在同一网卡选择原快照并确认。系统操作按需申请 Windows 管理员权限。禁用网卡可能中断远程连接。
4. **开发助手** 在本机 PATH 查找工具文件。发现文件不能证明工具可以运行。输入网络、DNS、开发环境或硬件问题可查看规则建议。核对 ID 后可使用 winget 安装清单内的 Git、Node.js LTS 或 Python。安装需要联网，可能另行请求权限。
5. **操作历史** 只显示本机最近 150 条记录的时间、操作名和状态。可筛选完成、失败与取消。日志超过 2 MiB 后轮换一次，损坏行会跳过。该功能不会收集网络输出、密钥和模型输入。

## 报告、AI 与可选联网

完成「性能测试」后，点「导出读数」可单独保存这一轮的 JSON。文件只包含测试时间、Jimi-1 套件、并行任务数、兼容环境标记和各项读数。它不含硬件型号、设备名、网络设置、操作记录或 AI 文本。关闭临时文件测试后，对应值为空。

在 EMIMAP 0.5 的「项目资料库」导入这个文件，核对预览，给记录命名并选项目。导入第二份同项目、同套件和同类运行环境的记录后，可在详情选择参照。参照不会自动匹配设备，请核对电源、温度和后台负载。并发数不同的并行读数不计算涨跌。整个过程不创建排名成绩。

「查看报告」可切换各项目最近一次完成的结果。右上角导出 UTF-8 文本，包含本次会话的配置、实测及个人模型输出，不附加网络或开发助手的操作输出。按需保存，分享前请检查内容。重新读取配置会清除旧的 AI 解读。

「个人 AI 解读」只发送用户勾选的配置字段和必要的分析提示，确认后直连用户自己的接口。可使用本机 Ollama 或兼容服务的 http://127.0.0.1:11434/v1 地址，无需密钥。输入已安装的模型名。远程模型须使用本人信任的 OpenAI 兼容 HTTPS 根地址和本人密钥。远程调用按服务商条款计费，不会使用 EMIMAP 新闻白名单。密钥不写入文件、日志和报告。报告附有原始读数，请核对模型输出中的单位和结论。模型只返回文本。

原生性能测试使用本机会话对比。要查看或参加在线排名，请在完整工作台的「电脑检测与跑分」运行同一套浏览器榜单测试。可选连接到自己的 EMIMAP 服务器，单次确认后才发布成绩。原生和浏览器负载不可混排。

## 从源码构建与验证

需要 .NET 10 SDK、Python 3 及用于样本测试的 PowerShell 7。仓库根目录下执行以下命令。

```sh
dotnet run --project apps/jimi-desktop/tests -c Release
pwsh -NoProfile -File apps/jimi-desktop/tests/CimFixtures.ps1
dotnet publish apps/jimi-desktop/src/JimiMaster.csproj -c Release -r win-x64 --self-contained false -o out/jimi
python3 apps/jimi-desktop/package.py out/jimi
dotnet publish apps/jimi-desktop/src/JimiMaster.csproj -c Release -r win-x64 --self-contained true -o out/jimi-full
```

独立包及摘要位于 apps/web/public/downloads。完整桌面包按 apps/desktop/README.md 组装。工作台可用 --snapshot 接收限定字段的 JSON 和来源标记，读取失败返回非零状态，入口不接受命令或输出路径。

开发验收覆盖跨平台内核、局部 CIM 失败样本和 Wine 下的 Windows 可执行文件。兼容环境实测不能代表 Windows 真机。正式分发前仍需验证 Windows 10/11 x64 上的驱动、不同 DPI 显示器、WinSAT、UAC 取消、DNS 回滚、网卡开关、winget 和签名。
