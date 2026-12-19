import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Globe2,
  Search,
  MapPinned,
  AppWindow,
} from "lucide-react";
import { visibleModules } from "@omnikit/shared";
import { BUILTIN_SITE_SEEDS } from "@/lib/db/seed-sites";
import { clientPlatform } from "@/lib/session/platform";
import { ModuleIcon } from "@/components/ui/module-icon";
import {
  resolveSiteBrandAppearance,
  DirectoryBrandArt,
} from "@/components/ui/site-brand-mark";
import "./home.css";

export const dynamic = "force-dynamic";
const featured = [
  "steam",
  "github",
  "openai",
  "google-gemini",
  "google-developers",
];
const compact: Record<string, string> = {
  "google-gemini": "Gemini",
  "google-developers": "谷歌开发",
  "android-developers": "Android",
  "epic-games": "Epic",
  playstation: "PS",
  microsoft: "微软",
};
const emphasis: Record<string, string> = {
  library: "收集资料、比较简报和创建任务",
  console: "OrbitRun、项目任务与服务状态",
  hub: "分类、收藏和管理网址",
  map: "国家简报、工程节点与测距",
  "windows-bench": "查看本机配置与性能表现",
  andmore: "查看设备参数、性能及历史记录",
  "jimi-master": "Windows 原生检测与诊断",
  wanjiqi: "设备连接与 USB 排障",
  discover: "查找软件、开源项目与文档",
};

export default async function HomePage() {
  const platform = await clientPlatform();
  const tools = visibleModules(platform).filter(
    (m) => !["overview", "hub"].includes(m.id),
  );
  const sites = BUILTIN_SITE_SEEDS.slice(0, 10).sort(
    (a, b) =>
      Number(featured.includes(b.slug)) - Number(featured.includes(a.slug)),
  );
  return (
    <div className="workspace-frame em-home">
      <section className="home-atlas">
        <div className="home-globe" aria-label="地图快捷地点">
          <Link className="globe-label globe-lon" href="/map?q=伦敦">
            伦敦
          </Link>
          <Link className="globe-label globe-tyo" href="/map?q=东京">
            东京
          </Link>
          <Link className="globe-label globe-sha" href="/map?q=上海">
            上海
          </Link>
        </div>
        <div className="home-copy">
          <div className="home-kicker">
            <Globe2 size={15} /> EMIMAP <b /> WORKSPACE
          </div>
          <h1>
            AI 驱动的跨平台
            <br />
            工程与硬件工具中枢
          </h1>
          <form action="/map" role="search" className="home-search">
            <Search size={18} />
            <input
              name="q"
              aria-label="输入国家、城市或经纬度"
              placeholder="输入国家、城市或经纬度"
              maxLength={120}
            />
            <button>
              打开地图 <ArrowRight size={16} />
            </button>
          </form>
          <div className="home-regions">
            <span>国家简报</span>
            {(
              [
                ["CN", "中国"],
                ["US", "美国"],
                ["JP", "日本"],
                ["DE", "德国"],
              ] as const
            ).map(([code, name]) => (
              <Link href={"/map?countries=" + code} prefetch={false} key={code}>
                {name}
              </Link>
            ))}
            <Link href="/map?panel=news" prefetch={false}>
              多选 <ChevronRight size={13} />
            </Link>
          </div>
        </div>
        <Link className="atlas-corner" href="/map">
          <MapPinned size={15} />
          全球地图 <ArrowUpRight size={14} />
        </Link>
      </section>
      <section aria-labelledby="home-common-sites">
        <div className="em-section-title">
          <h2 id="home-common-sites">常用网站</h2>
          <Link className="em-link" id="hero-open-hub" href="/hub">
            全部 {BUILTIN_SITE_SEEDS.length} 个站点 <ArrowRight size={15} />
          </Link>
        </div>
        <ul className="home-links">
          {sites.map((site) => {
            const brand = resolveSiteBrandAppearance({
              slug: site.slug,
              domain: site.url,
              name: site.name,
            });
            return (
              <li key={site.slug}>
                <a
                  data-home-site={site.slug}
                  title={site.name}
                  aria-label={site.name}
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="directory-card"
                  style={
                    {
                      "--directory-accent": brand.accentHex,
                    } as React.CSSProperties
                  }
                >
                  <DirectoryBrandArt brand={brand} />
                  <div>
                    <strong>
                      <b>{site.name}</b>
                      <small>{compact[site.slug] || site.name}</small>
                    </strong>
                    <span>
                      {new URL(site.url).hostname.replace(/^www\./, "")}
                    </span>
                  </div>
                  <ArrowUpRight className="home-link-out" />
                </a>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="home-tools">
        <div className="em-section-title">
          <h2 id="home-tools">常用工具</h2>
          <Link href="/downloads" className="em-link">
            <AppWindow size={15} />
            获取客户端
          </Link>
        </div>
        <div className="home-tools">
          {tools.map((m) => (
            <Link
              key={m.id}
              href={m.href}
              className="em-panel"
              prefetch={false}
            >
              <div className="tool-glyph">
                <ModuleIcon name={m.iconName} />
              </div>
              <div>
                <h3>{m.name}</h3>
                <p>{emphasis[m.id]}</p>
              </div>
              <ChevronRight size={16} />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
