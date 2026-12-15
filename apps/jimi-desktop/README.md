# 基米大师 0.4 开发预览版

此程序延续 EMIMAP 的原生 .NET 8 WinForms 客户端，通过 Windows 内置 PowerShell 和 CIM 采集数据。Windows 完整桌面包已包含基米大师和 .NET 运行时。单独下载的小包需要先安装 [微软 .NET 8 Desktop Runtime x64](https://dotnet.microsoft.com/download/dotnet/8.0)，解压后运行 `JimiMaster.exe`。

此开发包未经 Authenticode 签名。请从可信来源获取并用 PowerShell 的 `Get-FileHash -Algorithm SHA256 <ZIP 文件路径>` 核对下载页的摘要。主进程以当前用户运行。为便于审核，正式分发前建议使用自己的证书重新签名。

## 使用说明

1. 在「设备与性能」读取硬件，核对整机、CPU、GPU、内存、磁盘、驱动和系统卷信息。CIM 缺失字段会标明。检查建议来自本地规则。完整报告导出各项目最近一次成功结果，不含网络页和开发页的输出，分享前仍请检查内容。
2. 接通电源并关闭后台高负载。原生 CPU、内存测试预热后取三轮中位数，CPU 并行最多八个任务。可关闭临时卷测试。启用时写入并刷新 32 MiB，然后读取并校验，关闭文件后自动清理。读取含文件缓存。WinSAT 取决于 Windows 版本和驱动。使用停止按钮可取消读取、测试和模型请求。原生与浏览器跑分负载不同。
3. 「个人 AI 解读」展示将要发送的配置，只在确认后直连本人提供的 OpenAI 兼容 HTTPS 根地址（通常以 /v1 结尾），或本机 `http://127.0.0.1:11434/v1`，例如 Ollama。填写已下载的模型名。远程接口必须使用自己的密钥，费用由提供商收取。不会将密钥保存到配置文件、报告或操作记录。AI 只能返回文本。
4. 「网络与 DNS」只在本机显示网卡与 IP。修改前请仔细核对目标网卡及影响。IPv4 DNS 修改和恢复前都会保存当前快照到 `%LOCALAPPDATA%\JimiMaster`。选择相同网卡和原快照即可恢复，涉及系统修改时按需请求管理员授权。禁用网卡可能中断远程连接。
5. 「开发与助手」提供本地规则和环境诊断。在确认后可调用 winget 安装清单内的 Git、Node.js LTS 或 Python。操作历史仅记录时间、操作名和状态，超过 2 MiB 后轮换一次。

## 源码构建与验证

在仓库根目录运行以下命令。需要 .NET 8 SDK 与 Python 3。PowerShell 样本测试需使用 pwsh。

```sh
dotnet run --project apps/jimi-desktop/tests -c Release
pwsh -NoProfile -File apps/jimi-desktop/tests/CimFixtures.ps1
dotnet publish apps/jimi-desktop/src/JimiMaster.csproj -c Release -r win-x64 --self-contained false -o out/jimi
python3 apps/jimi-desktop/package.py out/jimi
dotnet publish apps/jimi-desktop/src/JimiMaster.csproj -c Release -r win-x64 --self-contained true -o out/jimi-full
```

独立小包和校验清单位于 `apps/web/public/downloads`。桌面端用 `--snapshot` 接收限定字段的 JSON，读取失败时返回非零状态。此入口不接受命令或输出路径。跨平台测试覆盖本地规则、隐私字段、模型响应、原生基准、取消和文件清理。Windows 实机仍需验收界面、各型号驱动的 CIM、WinSAT、UAC 取消、DNS 回滚、网卡启用禁用和 winget。
