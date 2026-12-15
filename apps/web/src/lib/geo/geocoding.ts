import { z } from "zod";
import { GeoCoordinateSchema, type GeoSearchCandidate, type ReverseGeocodeResult, type SourceReceipt } from "@omnikit/shared";
import { normalizeEndpointBaseUrl } from "@/lib/http/safe-url";
import { publicData, type PublicGet } from "@/lib/sources/public-json";
import { computeHaversineKm, pointKey, searchBuiltinGazetteer } from "./atlas";
import { localGeocode, searchNaturalEarth } from "./local-index";
import { foldName } from "./regions";

const osmPlace = GeoCoordinateSchema.extend({
  place_id: z.union([z.number().int(), z.string().max(80)]).optional(),
  name: z.string().max(400).optional(),
  display_name: z.string().trim().min(1).max(2048),
  type: z.string().max(128).optional(),
  address: z.record(z.string(),z.string().max(500)).optional().default({}),
});
type OsmPlace = z.infer<typeof osmPlace>;
function toCandidate(row: OsmPlace): GeoSearchCandidate {
  const a = row.address;
  return {
    id: "osm-" + (row.place_id ?? pointKey(row.lat, row.lon)),
    name: (row.name || a.city || a.town || row.display_name.split(",")[0] || row.display_name).slice(0, 160),
    displayName: row.display_name.slice(0, 300),
    latitude: +row.lat.toFixed(6), longitude: +row.lon.toFixed(6),
    country: (a.country || "").slice(0,120),
    countryCode: /^[a-z]{2}$/i.test(a.country_code ?? "") ? a.country_code!.toUpperCase() : "",
    adminArea: (a.state || a.province || a.region || a.county || "").slice(0,160),
    city: a.city || a.town || a.village || "",
    category: row.type || "地理要素", source: "openstreetmap",
  };
}

export interface GeoOptions { httpsGet?: PublicGet; refresh?: boolean; localOnly?: boolean }
async function nominatim<T>(path: string, params: Record<string,string>, parse: (input: unknown) => T, options?: GeoOptions) {
  let base: string;
  const issue = (reason: SourceReceipt["issue"]) => ({ value: null, receipt: { source: "Nominatim", state: "unavailable" as const, issue: reason } });
  if (options?.localOnly) return issue("disabled");
  try {
    base = normalizeEndpointBaseUrl(process.env.NOMINATIM_BASE_URL?.trim() || "https://nominatim.openstreetmap.org");
  } catch { return issue("invalid"); }
  const query = new URLSearchParams({format: "jsonv2", addressdetails:"1", "accept-language":"zh-CN,en", ...params});
  return publicData({
    source: "Nominatim", url: base + "/" + path + "?" + query, parse, ttl: 24 * 3600,
    staleTtl: 6 * 86400, budget: [1,1], httpsGet: options?.httpsGet, refresh: options?.refresh,
  });
}

export async function searchGeo(rawQuery: string, options?: GeoOptions) {
  const q = rawQuery.trim();
  const local = searchBuiltinGazetteer(q);
  if (!q || local[0]?.source === "coordinate") {
    return {items: local, receipt: { source: "WGS84", state: "local" } as SourceReceipt};
  }
  const offline = [...local, ...searchNaturalEarth(q)];
  const live = await nominatim("search", {limit:"6", q}, value => z.array(osmPlace).max(12).parse(value).map(toCandidate), options);
  const exact = (i: GeoSearchCandidate) => foldName(i.name.split(" (")[0]!) === foldName(q);
  const all = [...offline.filter(exact), ...(live.value ?? []), ...offline.filter(i => !exact(i))];
  const items: GeoSearchCandidate[] = [];
  for (const item of all) {
    if (!items.some(i => i.id === item.id || (i.name.split(" (")[0] === item.name.split(" (")[0] &&
        computeHaversineKm(i.latitude,i.longitude,item.latitude,item.longitude) < 5))) {
      items.push(item);
    }
    if (items.length === 12) break;
  }
  return { items, receipt: live.receipt };
}

export async function searchGeoPlaces(rawQuery: string, options?: GeoOptions) {
  return (await searchGeo(rawQuery, options)).items;
}

export async function reverseGeocodeCoordinate(latitude: number, longitude: number, options?: GeoOptions): Promise<ReverseGeocodeResult> {
  const lat = +latitude.toFixed(6);
  const lon = +longitude.toFixed(6);
  GeoCoordinateSchema.parse({ lat: latitude, lon: longitude });
  const fallback = localGeocode(lat, lon);
  const { value, receipt } = await nominatim("reverse", { lat: String(lat), lon: String(lon), zoom: "15" }, input => {
    if (input && typeof input === "object" && "error" in input) return null;
    return toCandidate(osmPlace.parse(input));
  }, options);
  const distance = value ? computeHaversineKm(lat, lon, value.latitude, value.longitude) : Infinity;
  // 逆编码返回最近 OSM 对象。与目标相距过远时，尤其在海上，不把它的地址当作目标地址。
  if (!value || distance > 20) {
    return { ...fallback, receipt: { source: fallback.receipt!.source, state: "local", issue: receipt.issue ?? "empty" } };
  }
  return {
    ...fallback, name: fallback.dataMode === "local_gazetteer" ? fallback.name : value.name,
    displayName: value.displayName, country: value.country || "未识别", countryCode: value.countryCode,
    city: value.city || "未识别", adminArea: value.adminArea || "未识别", referenceDistanceKm: distance,
    osmAttribution: "© OpenStreetMap contributors · ODbL", dataMode: "live_osm", receipt,
  };
}
