import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { GeoSearchCandidate, ReverseGeocodeResult } from "@omnikit/shared";
import { atlasPlace, pointKey } from "./atlas";
import { foldName, regionByCode } from "./regions";

type Position = [number, number];
type Shape = Position[][];
type Area = { properties: { code: string; label: string }; geometry:
  { type: "Polygon"; coordinates: Shape } | { type: "MultiPolygon"; coordinates: Shape[] } };
interface City {
  id: string; name: string; en: string; aka: string; region: string; code: string; area: string;
  lat: number; lon: number; rank: number;
}
function loadAtlas<T>(filename: string): T {
  const path = join(/*turbopackIgnore: true*/ process.cwd(), "public", "atlas", filename);
  const file = existsSync(/*turbopackIgnore: true*/ path) ? path :
    join(/*turbopackIgnore: true*/ process.cwd(), "apps/web/public/atlas", filename);
  return JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
}

function buildPolygons() {
  return loadAtlas<{ features: Area[] }>("countries.geojson").features.flatMap(({ properties, geometry }) => {
    const list = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    return list.map(rings => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [x,y] of rings[0] ?? []) {
        minX = Math.min(x, minX); minY = Math.min(y, minY);
        maxX = Math.max(x, maxX); maxY = Math.max(y, maxY);
      }
      return { ...properties, rings, minX, minY, maxX, maxY };
    });
  });
}
let polygons: ReturnType<typeof buildPolygons> | undefined;

function inside(ring: Position[], x: number, y: number) {
  let contained = false;
  for (let i=0, j=ring.length-1; i<ring.length; j=i++) {
    const [xi,yi] = ring[i]!;
    const [xj,yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < (xj-xi)*(y-yi)/(yj-yi)+xi) contained = !contained;
  }
  return contained;
}

/** 使用原有底图的多边形与孔洞。海岸和边界是小比例尺近似值，不推测城市和海拔。 */
export function regionAt(lat: number, lon: number) {
  polygons ??= buildPolygons();
  const found = polygons.find(p => p.minX <= lon && p.maxX >= lon && p.minY <= lat && p.maxY >= lat
    && p.rings[0] && inside(p.rings[0], lon, lat) && !p.rings.slice(1).some(r => inside(r, lon, lat)));
  return found ? { code: found.code, name: regionByCode.get(found.code)?.name ?? found.label } : undefined;
}

function buildCityIndex() {
  const coords = new Map<string, City>();
  const rows = loadAtlas<City[]>("cities.json").map(city => {
    coords.set(pointKey(city.lat, city.lon), city);
    const variants = [city.name, city.en, city.aka].filter(Boolean).map(foldName);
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
    const score = variants.includes(keyword) ? 3 : variants.some(v => v.startsWith(keyword)) ? 2 :
      variants.some(v => v.includes(keyword)) ? 1 : 0;
    if (score) matches.push({city, score});
  }
  return matches.sort((a,b) => b.score - a.score || a.city.rank - b.city.rank).slice(0,8).map(({city}) => ({
    id: city.id, name: city.name,
    displayName: [...new Set([city.name, city.en, city.area, city.region].filter(Boolean))].join(" · "),
    countryCode: city.code, country: regionByCode.get(city.code)?.name ?? city.region, adminArea: city.area,
    latitude: city.lat, longitude: city.lon, city: city.name,
    category: "Natural Earth 地名", source: "natural_earth",
  }));
}

export function localGeocode(lat: number, lon: number): ReverseGeocodeResult {
  const basic = atlasPlace(lat, lon);
  if (basic.dataMode === "local_gazetteer") return basic;
  cities ??= buildCityIndex();
  const city = cities.coords.get(pointKey(lat, lon));
  const region = city ? { name: regionByCode.get(city.code)?.name ?? city.region, code: city.code } : regionAt(lat, lon);
  if (!region) return basic;
  return {
    ...basic, country: region.name, countryCode: region.code,
    name: city?.name ?? basic.name, city: city?.name ?? basic.city, adminArea: city?.area || basic.adminArea,
    displayName: (city?.name ?? basic.name) + " · " + region.name, dataMode: "natural_earth",
    receipt: { source: "Natural Earth 5.1.2", state: "local" },
  };
}
