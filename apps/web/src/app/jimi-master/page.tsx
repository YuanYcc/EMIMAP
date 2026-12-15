import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isHandheld } from "@omnikit/shared";
import {
  ArrowUpRight,
  Cpu,
  Download,
  FileCheck2,
  Network,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
} from "lucide-react";
import { clientPlatform } from "@/lib/session/platform";
import { LaunchJimi } from "@/components/bench/launch-jimi";
import { ChipArt } from "@/components/bench/chip-art";
import release from "../../../public/downloads/jimi-release.json";
import "./jimi.css";
export const metadata: Metadata = {
  title: "基米大师",
  description: "Windows 硬件检测、本地基准测试与系统管理工具。",
};
const features = [
  [
    Cpu,
    "硬件与性能",
    "读取 CPU、GPU、内存、系统和磁盘。测量原生负载，支持在有对应驱动的设备上调用 WinSAT。",
  ],
  [
    Sparkles,
    "个人 AI 解读",
    "先核对配置，再连接本机 Ollama 或自己的兼容接口。可离线使用本地检查，模型建议仅作参考。",
  ],
  [
    Network,
    "网卡与 DNS",
    "核对网关和地址。修改或恢复 IPv4 DNS 前保存快照，在同一网卡上可回滚。",
  ],
  [
    TerminalSquare,
    "开发环境",
    "检查本机工具路径。确认软件 ID 后可通过 winget 安装 Git、Node.js LTS 或 Python。",
  ],
  [
    FileCheck2,
    "报告与历史",
    "按需导出配置、实测和模型解读。网络信息不加入报告，分享前请核对内容。",
  ],
  [
    ShieldCheck,
    "操作与授权",
    "主进程以当前用户运行。更改网络配置时先确认影响，再按需申请系统授权。",
  ],
] as const;

export default async function JimiMasterPage() {
  const platform = await clientPlatform();
  if (isHandheld(platform)) redirect("/andmore");
  const desktop = platform === "desktop";
  return (
    <div className="workspace-frame jimi">
      <div className="jimi-head">
        <div className="jimi-hero">
          <ChipArt />
          <div>
            <span>WINDOWS &nbsp; / &nbsp; x64</span>
            <h1>基米大师</h1>
            <p>
              查看硬件，运行原生测试，
              <br />
              排查系统与网络问题。
            </p>
            <Link href="/windows-bench">
              打开{desktop ? "配置与跑分" : "浏览器测试"}
              <ArrowUpRight size={16} />
            </Link>
          </div>
        </div>
        <section
          className="em-panel jimi-release"
          aria-labelledby="jimi-download"
        >
          <div className="em-section-title">
            <h2 id="jimi-download">
              {desktop ? "内置 Windows 工具" : "独立下载"}
            </h2>
            <span className="em-tag blue">开发预览版</span>
          </div>
          <p className="em-note">
            版本 {release.version} ·{" "}
            {desktop
              ? "含 .NET 运行时"
              : Math.ceil(release.size / 1024) + " KiB"}{" "}
            · 未签名
          </p>
          {desktop ? (
            <>
              <LaunchJimi />
              <p className="em-note">
                会在独立窗口打开。读取硬件也可从「电脑检测与跑分」直接发起。
              </p>
            </>
          ) : (
            <>
              <div className="em-actions">
                <a
                  className="em-btn em-primary"
                  href={"/downloads/" + release.file}
                  download
                >
                  <Download />
                  下载 ZIP
                </a>
                <Link className="em-link" href="/downloads">
                  完整桌面版
                  <ArrowUpRight size={14} />
                </Link>
              </div>
              <p className="em-note">
                适用于 Windows 10/11 x64。安装{" "}
                <a
                  href="https://dotnet.microsoft.com/zh-cn/download/dotnet/10.0"
                  className="em-link"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  .NET 10 Desktop Runtime
                </a>{" "}
                后，解压运行 JimiMaster.exe。
              </p>
              <div className="jimi-hash">
                <strong>SHA-256</strong>
                <code>{release.sha256}</code>
              </div>
            </>
          )}
        </section>
      </div>
      <section aria-label="基米大师功能">
        <div className="em-section-title">
          <h2>本机工具</h2>
          <span className="em-note">系统修改需手动确认</span>
        </div>
        <div className="jimi-features em-panel">
          {features.map(([Icon, title, desc]) => (
            <article key={title}>
              <Icon />
              <div>
                <h3>{title}</h3>
                <p className="em-note">{desc}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
      <p className="em-note">
        当前为 Windows x64
        交叉构建。启动、驱动与授权操作仍需实机验收。远程连接时请避免禁用正在使用的网卡。
      </p>
    </div>
  );
}
