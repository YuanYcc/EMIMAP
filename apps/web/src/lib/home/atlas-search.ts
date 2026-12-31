import { findRegions, foldName } from "../geo/regions";
import { MAX_ROUTE_POINTS } from "../geo/route-limit";

export const MAX_CITY_INPUT = 240;

export type CityName = {
  id: string;
  name: string;
  englishName: string;
  country: string;
};

export type AtlasHit = {
  title: string;
  detail: string;
  kind: "city" | "route" | "brief";
  href: string;
  exact: boolean;
};

// Only a known city ID can become a route stop. Ignore ambiguous multi-city
// text as a whole instead of silently dropping or reordering unknown stops.
export function routeStops<T extends { id: string }>(cities: T[], raw: string) {
  const ids = raw.split(",");
  const loop = ids.length > 2 && ids[0] === ids.at(-1);
  if (loop) ids.pop();
  if (
    ids.length < 2 ||
    ids.length > MAX_ROUTE_POINTS ||
    new Set(ids).size !== ids.length
  )
    return;
  const points = ids.map((id) => cities.find((c) => c.id === id));
  if (points.every((c): c is T => !!c)) return { points, loop };
}

function matches(city: CityName, key: string) {
  return [city.name, city.englishName, city.id].some(
    (s) => foldName(s) === key,
  );
}

export function atlasHits(query: string, cities: CityName[]): AtlasHit[] {
  const q = query.trim().normalize("NFKC");
  if (!q || q.length > MAX_CITY_INPUT) return [];
  const parts = q.split(/(?:->|[→>,、;])/).map(foldName);
  if (parts.length > MAX_ROUTE_POINTS + 1) return [];
  if (parts.length > 1) {
    const codes = parts
      .map((k) => cities.find((c) => matches(c, k))?.id)
      .join(",");
    const route = routeStops(cities, codes);
    if (!route) return [];
    return [
      {
        kind: "route",
        title: route.points.map((c) => c.name).join(" → "),
        detail: route.loop ? "闭合行程" : "顺序行程",
        exact: true,
        href: "/map?panel=route&cities=" + codes,
      },
    ];
  }
  const key = foldName(q);
  if (!key) return [];
  const citiesFound: AtlasHit[] = cities
    .filter((c) =>
      [c.name, c.englishName, c.id].some((s) => foldName(s).startsWith(key)),
    )
    .map((c) => ({
      kind: "city",
      title: c.name + " · " + c.country,
      detail: "本地地图",
      href: "/map?place=" + c.id,
      exact: matches(c, key),
    }));
  const countries: AtlasHit[] = findRegions(q).map((c) => ({
    kind: "brief",
    title: c.name + " · " + c.code,
    detail: "国家简报",
    href: "/map?countries=" + c.code,
    exact: c.keywords.includes(key),
  }));
  return [...citiesFound, ...countries]
    .sort((a, b) => Number(b.exact) - Number(a.exact))
    .slice(0, 3);
}
