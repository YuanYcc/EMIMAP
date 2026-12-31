import { estimateSolarUtcOffset } from "./atlas";
import type { RoutePlan } from "./route-io";
import { WORLD_ATLAS_GAZETTEER } from "./world-atlas-data";

// URLs refer only to these public examples. Personal itineraries stay in the
// local library or in a GeoJSON file.
export const sampleRoutes = [
  {
    id: "asia",
    name: "东亚环线",
    mode: "loop",
    stops: ["shanghai", "tokyo", "beijing", "seoul", "taipei"],
  },
  {
    id: "europe",
    name: "欧洲五城",
    mode: "route",
    stops: ["london", "zurich", "paris", "frankfurt", "warsaw"],
  },
  {
    id: "pacific",
    name: "跨太平洋",
    mode: "route",
    stops: ["singapore", "tokyo", "seattle", "sanfrancisco", "newyork"],
  },
] as const;

export function samplePlan(id?: string): RoutePlan {
  const sample = sampleRoutes.find((option) => option.id === id);
  const points = (sample?.stops ?? []).map((stop) => {
    const { name, latitude, longitude, country } = WORLD_ATLAS_GAZETTEER.find(
      (entry) => entry.id === "gz-" + stop,
    )!;
    return {
      name,
      latitude,
      longitude,
      country,
      timezoneEstimate: estimateSolarUtcOffset(longitude),
    };
  });
  return { points, mode: sample?.mode ?? "route", unit: "km" };
}
