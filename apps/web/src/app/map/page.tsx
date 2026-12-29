import { headers } from "next/headers";
import { matchRegion, regionByCode } from "@/lib/geo/regions";
import type { Metadata } from "next";
import { PLATFORM_MODULES } from "@omnikit/shared";
import { listGeoQueryHistory, listSavedPlaces } from "@/lib/geo/service";
import { resolveClientWorkspaceId } from "@/lib/session/client-id";
import { atlasPlace } from "@/lib/geo/atlas";
import { samplePlan } from "@/lib/geo/sample-routes";
import { MapWorkspace } from "@/components/map/map-workspace";

export const dynamic = "force-dynamic";

const mod = PLATFORM_MODULES.find((m) => m.id === "map")!;

export const metadata: Metadata = {
  title: mod.name,
  description: mod.summary,
};

type MapQuery = {
  q?: string;
  countries?: string;
  panel?: string;
  sample?: string;
  range?: string;
  public?: string;
};
export default async function GlobalMapPage({
  searchParams,
}: {
  searchParams: Promise<MapQuery>;
}) {
  const { clientId } = await resolveClientWorkspaceId();
  const [saved, history] = await Promise.allSettled([
    listSavedPlaces(clientId),
    listGeoQueryHistory(clientId, 25),
  ]);
  const params = await searchParams;
  const query =
    typeof params.q === "string" ? params.q.trim().slice(0, 140) : "";
  const codes =
    typeof params.countries === "string"
      ? params.countries
          .slice(0, 24)
          .toUpperCase()
          .split(",")
          .filter((c) => regionByCode.has(c))
      : [];
  const names = query.split(/[、,，;；]+/).map(matchRegion);
  const byName = !!query && names.every(Boolean);
  const regions = Array.from(
    new Set(byName ? names.map((r) => r!.code) : codes),
  ).slice(0, 5);
  const news = !!regions.length || params.panel === "news";
  const range = params.range === "7" ? 7 : params.range === "90" ? 90 : 30;
  const shared = params.public === "1";

  const planning = !news && !query && params.panel === "route";
  const sample = typeof params.sample === "string" ? params.sample : undefined;
  const itinerary = planning ? samplePlan(sample) : undefined;
  const start = itinerary?.points[0];

  return (
    <MapWorkspace
      key={JSON.stringify([
        query,
        regions,
        news,
        range,
        shared,
        planning,
        planning && sample,
      ])}
      initialRange={range}
      initialItinerary={itinerary}
      initialPlace={atlasPlace(
        start?.latitude ?? 31.2304,
        start?.longitude ?? 121.4737,
      )}
      initialSavedPlaces={saved.status === "fulfilled" ? saved.value : []}
      initialHistory={history.status === "fulfilled" ? history.value : []}
      storageError={
        saved.status === "rejected" || history.status === "rejected"
      }
      initialQuery={byName ? undefined : query}
      initialCountries={regions}
      initialNews={news}
      shared={shared}
      sameOrigin={
        !shared && (await headers()).get("sec-fetch-site") === "same-origin"
      }
    />
  );
}
