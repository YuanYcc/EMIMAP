import { z } from "zod";
import type { GeoWebSourceItem, ReverseGeocodeResult, SourceReceipt } from "@omnikit/shared";
import { publicData, type PublicGet } from "@/lib/sources/public-json";
import { matchingHub } from "./atlas";

export async function retrievePlaceWebSources(place: ReverseGeocodeResult, httpsGet?: PublicGet) {
  const sources: GeoWebSourceItem[] = [];
  const receipts: SourceReceipt[] = [];
  const hub = matchingHub(place.latitude, place.longitude);
  if (place.receipt) receipts.push(place.receipt);
  // 未经消歧的城市名和最近枢纽不用于自动关联百科条目。
  if (hub) {
    const slug = encodeURIComponent(decodeURIComponent(hub.wikiSlugEn));
    const page = "https://en.wikipedia.org/wiki/" + slug;
    const {value, receipt} = await publicData({
      source:"Wikipedia", url: "https://en.wikipedia.org/api/rest_v1/page/summary/" + slug,
      ttl:86400, staleTtl: 6*86400, budget:[20,60], httpsGet,
      parse: raw => z.object({ title: z.string().min(1).max(240), extract: z.string().trim().min(1).max(28000) }).parse(raw),
    });
    receipts.push(receipt);
    sources.push({
      title: value ? "Wikipedia · " + value.title : "本地工程节点 · " + hub.name,
      url: page, domain: "en.wikipedia.org", snippet: value?.extract.slice(0,460) ?? hub.factualSummary,
      retrievedAt: value ? receipt.fetchedAt! : "",
      receipt: value ? receipt : { source: "工程节点资料", state: "local", issue: receipt.issue },
    });
  }
  const osm = place.dataMode === "live_osm" ? place.receipt : undefined;
  sources.push({
    title: "OpenStreetMap · " + (osm ? "最近地理要素" : "在地图上查阅"),
    url: `https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=11/${place.latitude}/${place.longitude}`,
    domain: "openstreetmap.org", snippet: osm ? place.displayName : "该链接供自行查阅，本次未取得在线地址。",
    retrievedAt: osm?.fetchedAt ?? "", receipt: osm ?? { source: "OpenStreetMap", state: "reference" },
  });
  const matched = sources.filter(s => s.receipt?.state !== "reference");
  const summary = matched.map(s => s.title + " · " + s.snippet).join("\n") || "未取得可核对的在线资料。";
  return { summary, sources, receipts };
}
