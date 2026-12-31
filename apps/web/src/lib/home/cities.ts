import { estimateSolarUtcOffset } from "../geo/atlas";
import { guessZone } from "../geo/meeting";
import { WORLD_ATLAS_GAZETTEER } from "../geo/world-atlas-data";
import type { RoutePlan } from "../geo/route-io";
import { routeStops } from "./atlas-search";

// Compute IANA zones with the same resolver as the planner on the server.
// Send only the fields the clock and planner need to the home page.
export const cities = WORLD_ATLAS_GAZETTEER.filter(
  (entry) => !["gz-everest", "gz-panama"].includes(entry.id),
).map(({ id, name, englishName, country, latitude, longitude }) => ({
  id: id.slice(3),
  englishName,
  // The gazetteer also lists adjacent metro areas after a slash. The pin
  // and its time zone belong to the first city (e.g. Seattle).
  name: name.split(" / ")[0]!,
  country,
  latitude,
  longitude,
  timezoneEstimate: estimateSolarUtcOffset(longitude),
  zone: guessZone({ latitude, longitude }).zone,
}));

export function cityItinerary(raw: unknown): RoutePlan | undefined {
  if (typeof raw !== "string" || raw.length > 200) return;
  const chosen = routeStops(cities, raw);
  if (!chosen) return;
  return {
    mode: chosen.loop ? "loop" : "route",
    unit: "km",
    points: chosen.points.map(
      ({ name, country, latitude, longitude, timezoneEstimate }) => ({
        name,
        country,
        latitude,
        longitude,
        timezoneEstimate,
      }),
    ),
  };
}
