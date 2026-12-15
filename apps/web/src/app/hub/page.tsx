import type { Metadata } from "next";
import { HubWorkspace } from "@/components/hub/hub-workspace";
import { BUILTIN_SITE_SEEDS } from "@/lib/db/seed-sites";
import { listHubSites } from "@/lib/hub/service";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";

export const metadata: Metadata = {
  title: "常用网址导引",
  description:
    "可搜索、分类、收藏与自定义扩展的正版游戏、开源工程、大模型与权威开发者网站导航中心。",
};

export const dynamic = "force-dynamic";

export default async function HubPage() {
  const { clientId } = await resolveClientWorkspaceId();
  try {
    const initialData = await listHubSites({ clientId });
    return <HubWorkspace initialData={initialData} />;
  } catch {
    const items = BUILTIN_SITE_SEEDS.map((s) => ({
      ...s,
      id: s.slug,
      domain: new URL(s.url).hostname,
      isBuiltin: true,
      isFavorite: false,
      createdAt: "",
    }));
    return (
      <HubWorkspace
        offline
        initialData={{
          items,
          stats: {
            totalCount: items.length,
            builtinCount: items.length,
            customCount: 0,
            favoriteCount: 0,
          },
        }}
      />
    );
  }
}
