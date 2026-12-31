import Link from "next/link";
import { Suspense } from "react";
import { WorldClocks } from "@/components/home/world-clocks";
import { cities } from "@/lib/home/cities";
import { tripScope } from "@/lib/geo/trip-scope";
import { AtlasSearch } from "@/components/home/atlas-search";
import { LocalTrips } from "@/components/home/local-trips";
import { sampleRoutes } from "@/lib/geo/sample-routes";
import { ContinueWork } from "@/components/home/continue-work";
import { listHomeSites } from "@/lib/hub/service";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Globe2,
  MapPinned,
  Route,
  AppWindow,
  Star,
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
  console: "OrbitRun、项目任务与服务状态",
  hub: "分类、收藏和管理网址",
  map: "规划行程、跨区排期与国家简报",
  "windows-bench": "查看本机配置与性能表现",
  andmore: "查看设备参数、性能及历史记录",
  "jimi-master": "Windows 原生检测与诊断",
  wanjiqi: "文件直传、设备连接与 USB 排障",
  discover: "查找软件、开源项目与文档",
};

export default async function HomePage() {
  const [platform, { clientId }] = await Promise.all([
    clientPlatform(),
    resolveClientWorkspaceId(),
  ]);
  const scope = tripScope(clientId);
  const tools = visibleModules(platform).filter(
    (m) => !["overview", "hub", "library"].includes(m.id),
  );
  return (
    <div className="workspace-frame em-home">
      <section className="home-atlas">
        <div className="home-globe" aria-hidden />
        <div className="home-copy">
          <div className="home-kicker">
            <Globe2 size={15} /> EMIMAP <b /> WORLD ATLAS
          </div>
          <h1>全球地图与行程规划</h1>
          <AtlasSearch cities={cities} />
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
          <div className="home-itineraries">
            <Link href="/map?panel=route" prefetch={false}>
              <Route size={16} /> 新建行程
            </Link>
            <LocalTrips key={scope} scope={scope} />
            <div role="group" aria-label="示例行程">
              <span>试一试</span>
              {sampleRoutes.map((sample) => (
                <Link
                  key={sample.id}
                  href={"/map?panel=route&sample=" + sample.id}
                  prefetch={false}
                >
                  {sample.name}
                </Link>
              ))}
            </div>
          </div>
        </div>
        <WorldClocks cities={cities} key={scope} scope={scope} />
        <Link prefetch={false} className="atlas-corner" href="/map">
          <MapPinned size={15} />
          全球地图 <ArrowUpRight size={14} />
        </Link>
      </section>
      <ContinueWork />
      <Suspense fallback={<PendingDirectory />}>
        <HomeSites clientId={clientId} />
      </Suspense>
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

type Shortcut = {
  slug: string;
  name: string;
  url: string;
  isFavorite?: boolean;
};

async function HomeSites({ clientId }: { clientId: string }) {
  try {
    const { count, favorites } = await listHomeSites(clientId);
    return <Directory favorites={favorites} count={count} />;
  } catch {
    // 用户的导航暂时不可用时，仍可从初始站点进入工具。
    return <Directory />;
  }
}
// The streamed response can contain both fragments until React reveals the
// final one. Keep all bookmark targets and IDs out of the pending fragment.
// Otherwise a click on a default site can race a different favorite replacing it.
function PendingDirectory() {
  return (
    <section aria-label="正在读取常用网站" aria-busy="true">
      <div className="em-section-title">
        <h2>常用网站</h2>
        <Link className="em-link" href="/hub">
          网址导引 <ArrowRight size={15} />
        </Link>
      </div>
      <ul className="home-links-pending" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <li key={i} />
        ))}
      </ul>
    </section>
  );
}

function Directory({
  favorites = [],
  count,
}: {
  favorites?: Shortcut[];
  count?: number;
}) {
  const defaults = BUILTIN_SITE_SEEDS.slice(0, 10).sort(
    (a, b) =>
      Number(featured.includes(b.slug)) - Number(featured.includes(a.slug)),
  );
  const byURL = new Map<string, Shortcut>();
  for (const site of [...favorites, ...defaults]) {
    try {
      const url = new URL(site.url);
      if (
        !/^https?:$/.test(url.protocol) ||
        url.password ||
        url.username ||
        byURL.has(url.href)
      )
        continue;
      byURL.set(url.href, site);
    } catch {
      continue;
    }
  }
  const sites = [...byURL.values()].slice(0, 10);
  return (
    <section aria-labelledby="home-common-sites">
      <div className="em-section-title">
        <h2 id="home-common-sites">
          常用网站
          {favorites.length > 0 && (
            <span className="home-star-note">收藏优先</span>
          )}
        </h2>
        <Link className="em-link" id="hero-open-hub" href="/hub">
          {count ? "全部 " + count + " 个站点" : "网址导引"}{" "}
          <ArrowRight size={15} />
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
                data-starred={site.isFavorite || undefined}
                title={site.name + " · " + new URL(site.url).hostname}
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
                {brand.spec ? (
                  <DirectoryBrandArt brand={brand} />
                ) : (
                  <span
                    aria-hidden
                    className="directory-artwork"
                    data-directory-logo="custom"
                  >
                    <Globe2 className="directory-glyph" />
                  </span>
                )}
                <div>
                  <strong>
                    <b>{site.name}</b>
                    <small>{compact[site.slug] || site.name}</small>
                  </strong>
                  <span>
                    {new URL(site.url).hostname.replace(/^www\./, "")}
                  </span>
                </div>
                {site.isFavorite ? (
                  <Star className="home-favorite-star" aria-label="已收藏" />
                ) : (
                  <ArrowUpRight className="home-link-out" />
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
