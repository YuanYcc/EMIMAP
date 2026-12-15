import manifest from "../../../public/atlas/manifest.json";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { GeoSearchCandidate, ReverseGeocodeResult } from "@omnikit/shared";
import { atlasPlace, pointKey } from "./atlas";
import { foldName, regionByCode } from "./regions";

import { indexAreas, atPoint, type Area } from "./polygons";
interface City {
  id: string;
  name: string;
  en: string;
  aka: string;
  region: string;
  code: string;
  area: string;
  lat: number;
  lon: number;
  rank: number;
}
function loadAtlas<T>(filename: string): T {
  const path = join(
    /*turbopackIgnore: true*/ process.cwd(),
    "public",
    "atlas",
    filename,
  );
  const file = existsSync(/*turbopackIgnore: true*/ path)
    ? path
    : join(
        /*turbopackIgnore: true*/ process.cwd(),
        "apps/web/public/atlas",
        filename,
      );
  return JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
}

let polygons: ReturnType<typeof indexAreas> | undefined;
export function regionAt(lat: number, lon: number) {
  polygons ??= indexAreas(
    loadAtlas<{ features: Area[] }>("countries.geojson").features,
  );
  return atPoint(polygons, lat, lon);
}

function buildCityIndex() {
  const coords = new Map<string, City>();
  const rows = loadAtlas<City[]>("cities.json").map((city) => {
    coords.set(pointKey(city.lat, city.lon), city);
    const variants = [city.name, city.en, city.aka]
      .filter(Boolean)
      .map(foldName);
    return { city, variants };
  });
  return { coords, rows };
}
let cities: ReturnType<typeof buildCityIndex> | undefined;

export function searchNaturalEarth(text: string): GeoSearchCandidate[] {
  const keyword = foldName(text);
  if (!keyword) return [];
  cities ??= buildCityIndex();
  const matches: { city: City; score: number }[] = [];
  for (const { city, variants } of cities.rows) {
    const score = variants.includes(keyword)
      ? 3
      : variants.some((v) => v.startsWith(keyword))
        ? 2
        : variants.some((v) => v.includes(keyword))
          ? 1
          : 0;
    if (score) matches.push({ city, score });
  }
  return matches
    .sort((a, b) => b.score - a.score || a.city.rank - b.city.rank)
    .slice(0, 8)
    .map(({ city }) => ({
      id: city.id,
      name: city.name,
      displayName: [
        ...new Set(
          [city.name, city.en, city.area, city.region].filter(Boolean),
        ),
      ].join(" · "),
      countryCode: city.code,
      country: regionByCode.get(city.code)?.name ?? city.region,
      adminArea: city.area,
      latitude: city.lat,
      longitude: city.lon,
      city: city.name,
      category: "Natural Earth 地名",
      source: "natural_earth",
    }));
}

export function localGeocode(lat: number, lon: number): ReverseGeocodeResult {
  const basic = atlasPlace(lat, lon);
  if (basic.dataMode === "local_gazetteer") return basic;
  cities ??= buildCityIndex();
  const city = cities.coords.get(pointKey(lat, lon));
  const region = city
    ? {
        name: regionByCode.get(city.code)?.name ?? city.region,
        code: city.code,
      }
    : regionAt(lat, lon);
  if (!region) return basic;
  return {
    ...basic,
    country: region.name,
    countryCode: region.code,
    name: city?.name ?? basic.name,
    city: city?.name ?? basic.city,
    adminArea: city?.area || basic.adminArea,
    displayName: (city?.name ?? basic.name) + " · " + region.name,
    dataMode: "natural_earth",
    receipt: { source: "Natural Earth " + manifest.version, state: "local" },
  };
}
