import Link from "next/link";
import { Checksum } from "@/components/ui/checksum";
import {
  ArrowUpRight,
  ArrowDownToLine,
  Check,
  FileCheck2,
  Monitor,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { isHandheld } from "@omnikit/shared";
import { clientPlatform } from "@/lib/session/platform";
import {
  getReleases,
  version,
  type Release,
  type Target,
} from "@/lib/releases";
import "./downloads.css";

export const metadata = {
  title: "下载中心",
  description:
    "获取 EMIMAP Windows 桌面版和 Android 安装包，查看校验信息与开源许可。",
};
export const dynamic = "force-dynamic";

function Package({
  type,
  release,
  installed,
  mobile,
}: {
  type: Target;
  release?: Release;
  installed: boolean;
  mobile: boolean;
}) {
  const desktop = type === "windows";
  const Icon = desktop ? Monitor : Smartphone;
  const name = desktop ? "Windows 桌面版" : "Android 客户端";
  const items = desktop
    ? [
        "内置地图、网址导引、项目看板与浏览器跑分",
        mobile
          ? "含 Windows 原生硬件与网络管理工具"
          : "内置基米大师与 .NET 运行时，无需另装",
        "可选本机模型或个人 AI，可连接服务器参与榜单",
      ]
    : [
        "离线查看设备型号、处理器、内存与屏幕信息",
        "手机实测和历史对比，支持导出本机报告",
        "按需连接自有站点，使用地图、简报和联网榜单",
      ];
  const size = release
    ? release.size < 1048576
      ? Math.ceil(release.size / 1024) + " KiB"
      : (release.size / 1048576).toFixed(1) + " MiB"
    : "";
  return (
    <article className="em-panel client-card" data-target={type}>
      <div className="client-title">
        <span>
          <Icon />
        </span>
        <div>
          <h2>{name}</h2>
          <p>
            {desktop ? "Windows 10 / 11 · x64" : "Android 8.0 及以上"} ·{" "}
            {desktop ? "ZIP" : "APK"}
          </p>
        </div>
        {installed && <span className="em-tag good">当前客户端</span>}
      </div>
      <ul>
        {items.map((item) => (
          <li key={item}>
            <Check />
            {item}
          </li>
        ))}
      </ul>
      {release ? (
        <div className="client-file">
          <div className="em-actions">
            <a
              id={"download-" + type}
              className="em-btn em-primary"
              download={release.file}
              href={"/downloads/" + release.file}
            >
              <ArrowDownToLine />
              下载{desktop ? "桌面版" : " Android 版"}
            </a>
            <span>
              {size} · {desktop ? "未签名" : "APK 已签名"}
            </span>
          </div>
          <p>
            {desktop
              ? "完整解压到短路径，运行 EMIMAP.exe。启动前请核对下载摘要。"
              : "核对来源和签名后安装。正式版与预览版数据独立，切换前请导出本地记录。"}
          </p>
          <Checksum name={name} value={release.sha256} />
          {release.certificate && (
            <details className="client-cert">
              <summary>查看 APK 证书 SHA-256</summary>
              <code>{release.certificate}</code>
            </details>
          )}
        </div>
      ) : installed ? (
        <p className="em-info">你正在运行这个客户端，无需再次下载。</p>
      ) : (
        <p className="em-info">
          当前站点尚未提供可校验的{desktop ? "桌面包" : "安装包"}
          。可继续使用网页版。
        </p>
      )}
    </article>
  );
}
export default async function DownloadsPage() {
  const [platform, releases] = await Promise.all([
    clientPlatform(),
    getReleases(),
  ]);
  const mobile = isHandheld(platform);
  const order: Target[] = mobile
    ? ["android", "windows"]
    : ["windows", "android"];
  return (
    <div className="workspace-frame downloads">
      <header className="em-page-title">
        <div>
          <h1>下载中心</h1>
          <p>在本机使用 EMIMAP，需要同步榜单或简报时再连接服务器。</p>
        </div>
        <span className="em-tag blue">{version.includes("-") ? "预览版" : "正式版"} · {version}</span>
      </header>
      <div className="client-pair">
        {order.map((type) => (
          <Package
            key={type}
            type={type}
            release={releases[type]}
            installed={
              type === "windows"
                ? platform === "desktop"
                : platform === "android"
            }
            mobile={mobile}
          />
        ))}
      </div>
      <section className="em-panel client-info">
        <div>
          <h2>
            <FileCheck2 />
            校验与安装
          </h2>
          <p>
            只从可信站点下载。用系统工具计算文件的
            SHA-256，逐位对照页面摘要。有差异时请停止安装。
          </p>
          <details>
            <summary>查看校验命令</summary>
            <code>Get-FileHash -Algorithm SHA256 .\文件名</code>
            <code>sha256sum 文件名</code>
          </details>
          {!mobile && (
            <Link className="em-link" href="/jimi-master">
              只需要基米大师
              <ArrowUpRight size={14} />
            </Link>
          )}
        </div>
        <div>
          <h2>
            <ShieldCheck />
            开源许可
          </h2>
          <p>
            EMIMAP 原创代码采用 MIT 许可。Local Ops 的许可与署名已保留。OrbitRun
            以独立服务接入，遵循其 AGPL-3.0 许可。
          </p>
          <div className="em-actions">
            <a className="em-link" href="/EMIMAP-LICENSE.txt" download>
              MIT 许可
            </a>
            <a className="em-link" href="/local-ops-LICENSE.txt" download>
              Local Ops 许可
            </a>
            <a className="em-link" href="/third-party-licenses.txt" download>
              第三方许可
            </a>
            <a
              className="em-link"
              href="https://github.com/YuanYcc/OrbitRun"
              target="_blank"
              rel="noopener noreferrer"
            >
              OrbitRun
              <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
