import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isHandheld } from "@omnikit/shared";
import {
  ArrowUpRight,
  Download,
  FileCheck2,
  Gauge,
  ShieldCheck,
} from "lucide-react";
import { clientPlatform } from "@/lib/session/platform";
import { getJimiRelease, version } from "@/lib/releases";
import { LaunchJimi } from "@/components/bench/launch-jimi";
import { ChipArt } from "@/components/bench/chip-art";
import { JimiGallery } from "@/components/bench/jimi-gallery";
import { Checksum } from "@/components/ui/checksum";
import "./jimi.css";

export const metadata: Metadata = {
  title: "基米大师",
  description: "Windows 硬件检测、本地基准测试与系统管理工具。",
};
export default async function JimiMasterPage() {
  const platform = await clientPlatform();
  if (isHandheld(platform)) redirect("/andmore");
  const desktop = platform === "desktop";
  const release = desktop ? undefined : await getJimiRelease();
  return (
    <div className="workspace-frame jimi">
      <header className="jimi-head">
        <div className="jimi-identity">
          <div className="jimi-logo">
            <ChipArt />
          </div>
          <div>
            <div className="jimi-name">
              <h1>基米大师</h1>
              <span className="em-tag blue">Windows x64</span>
              {release && (
                <span className="em-note">需 .NET 10 桌面运行时</span>
              )}
            </div>
            <p>在本机查看硬件配置、对比性能，排查网络和开发环境问题。</p>
          </div>
        </div>
        <div className="em-actions">
          <Link className="em-btn" href="/windows-bench">
            <Gauge />
            {desktop ? "配置与跑分" : "浏览器测试"}
          </Link>
          {desktop ? (
            <LaunchJimi />
          ) : release ? (
            <a
              className="em-btn em-primary"
              href={"/downloads/" + release.file}
              download
            >
              <Download />
              下载 ZIP
            </a>
          ) : (
            <Link href="/downloads" className="em-btn em-primary">
              下载中心
              <ArrowUpRight />
            </Link>
          )}
        </div>
      </header>
      <JimiGallery />
      <section className="jimi-install em-panel" aria-label="安装与核验">
        <div className="jimi-instructions">
          <h2>
            {desktop ? <ShieldCheck /> : <FileCheck2 />}
            {desktop ? "内置 Windows 工具" : "独立安装包"}
            <span>
              {version}{" "}
              {release && " · " + Math.ceil(release.size / 1024) + " KiB"} ·
              未签名
            </span>
          </h2>
          {desktop ? (
            <p>
              工作台已内置 .NET 10
              运行时。打开时会启动独立窗口。可在「配置与跑分」直接读取硬件、连接榜单。
            </p>
          ) : release ? (
            <p>
              适用于 Windows 10 / 11 x64。安装{" "}
              <a
                href="https://dotnet.microsoft.com/zh-cn/download/dotnet/10.0"
                target="_blank"
                rel="noopener noreferrer"
              >
                .NET 10 Desktop Runtime
              </a>{" "}
              后解压，运行 JimiMaster.exe。
              <Link href="/downloads">
                下载含运行时的完整桌面版
                <ArrowUpRight size={14} />
              </Link>
            </p>
          ) : (
            <p role="status">当前站点没有通过文件校验的独立包，请稍后再试。</p>
          )}
        </div>
        {release ? (
          <Checksum name="基米大师" value={release.sha256} />
        ) : (
          <div className="jimi-instructions">
            <h2>
              <ShieldCheck />
              系统权限
            </h2>
            <p>系统修改会请求确认。请勿在远程连接期间禁用当前网卡。</p>
          </div>
        )}
      </section>
      <p className="em-note jimi-foot">
        开发预览版。驱动、WinSAT、系统授权仍需在 Windows
        真机核验。修改网络配置前请检查恢复快照。
      </p>
    </div>
  );
}
