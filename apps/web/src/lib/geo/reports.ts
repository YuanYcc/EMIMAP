import {
  SOURCE_LABELS,
  type GeoAnalyzeResponse,
  type GeoQueryHistoryItem,
  type ReverseGeocodeResult,
  type SavedPlaceItem,
  type SourceReceipt,
} from "@omnikit/shared";
import { atlasPlace, computeHaversineKm } from "./atlas";
import {
  degrees,
  distanceTraces,
  keyFor,
  type ComparePlace,
  type Point,
} from "./drawing";

export function replayQuestion(row: GeoQueryHistoryItem): GeoAnalyzeResponse {
  const facts = row.measuredFacts;
  // 兼容没有 place 和 receipts 的第三阶段记录，保留原提问和结论，避免将当前联网结果回填到历史。
  const candidate = facts.place as ReverseGeocodeResult | undefined;
  const place =
    candidate &&
    typeof candidate.latitude === "number" &&
    typeof candidate.longitude === "number" &&
    keyFor(candidate) === keyFor(row) &&
    Array.isArray(candidate.nearbyPois)
      ? candidate
      : {
          ...atlasPlace(row.latitude, row.longitude),
          queriedAt: row.createdAt,
          receipt: {
            source: "历史坐标 · 旧版未存地址快照",
            state: "local" as const,
          },
        };
  const sources = row.webSources.filter((s) => /^https?:\/\//i.test(s.url));
  return {
    historyId: row.id,
    createdAt: row.createdAt,
    place: { ...place, name: row.placeName },
    question: row.prompt,
    measured: {
      provenance: "measured",
      summary: typeof facts.summary === "string" ? facts.summary : degrees(row),
      metrics: Array.isArray(facts.metrics) ? facts.metrics : [],
      nearbyCount: place.nearbyPois.length,
    },
    webVerified: {
      provenance: "web_verified",
      summary:
        typeof facts.webSummary === "string"
          ? facts.webSummary
          : "旧版保存的参考链接，未重新核验。",
      sources,
      receipts: Array.isArray(facts.receipts)
        ? (facts.receipts as SourceReceipt[])
        : [],
    },
    aiInferred: {
      provenance: "ai_inferred",
      available: !!row.provider,
      analysis: row.aiAnalysis,
      model: row.model ?? undefined,
    },
  };
}
const markdown = (value: string) =>
  value.replace(/[\\`*_[\]#<>!|]/g, "\\$&").replace(/\r?\n/g, "  \n");
function feature(point: Point, properties: Record<string, unknown>) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [point.longitude, point.latitude] },
    properties,
  };
}
export function geoReport(
  place: ReverseGeocodeResult,
  saved: SavedPlaceItem[],
  compare: ComparePlace[],
  answer: GeoAnalyzeResponse | null,
) {
  const current =
    answer && keyFor(answer.place) === keyFor(place) ? answer : null;
  const features = [
    feature(place, {
      role: "selected_place",
      name: place.name,
      country: place.country,
      adminArea: place.adminArea,
      timezoneEstimate: place.timezoneEstimate,
      attribution: place.osmAttribution,
      dataMode: place.dataMode,
      receipt: place.receipt,
      question: current?.question,
      aiAnalysis: current?.aiInferred.available
        ? current.aiInferred.analysis
        : null,
      sources: current?.webVerified.sources,
    }),
    ...saved.map((p) =>
      feature(p, {
        role: "saved_place",
        name: p.name,
        country: p.country,
        adminArea: p.adminArea,
        notes: p.notes,
        createdAt: p.createdAt,
      }),
    ),
    ...compare.map((p, i) =>
      feature(p, {
        role: "comparison",
        index: i + 1,
        name: p.name,
        country: p.country,
      }),
    ),
    ...distanceTraces(compare).map((coords) => ({
      type: "Feature",
      properties: { role: "great_circle" },
      geometry: { type: "LineString", coordinates: coords },
    })),
  ];
  return JSON.stringify(
    {
      type: "FeatureCollection",
      generator: "EMIMAP",
      generatedAt: new Date().toISOString(),
      features,
    },
    null,
    2,
  );
}

export function markdownReport(
  p: ReverseGeocodeResult,
  compare: ComparePlace[],
  answer: GeoAnalyzeResponse | null,
) {
  const lines = [
    "# EMIMAP 地点报告 · " + markdown(p.name),
    "",
    "- 生成于 " + new Date().toISOString(),
    "- WGS84  " + degrees(p),
    "- " + markdown(p.country) + " · " + markdown(p.adminArea),
    "- " + p.hemisphere + " · " + p.timezoneEstimate,
    "- " + p.osmAttribution,
    p.receipt
      ? "- " +
        p.receipt.source +
        " · " +
        SOURCE_LABELS[p.receipt.state] +
        " " +
        (p.receipt.fetchedAt ?? "")
      : "",
    "",
    "## 最近工程节点",
    "",
    ...p.nearbyPois.map(
      (h) => "- " + markdown(h.name) + " · " + h.distanceKm + " km",
    ),
    "",
  ];
  if (answer && keyFor(answer.place) === keyFor(p)) {
    lines.push(
      "## 空间问答 · " + answer.createdAt,
      "",
      markdown(answer.question),
      "",
      markdown(answer.measured.summary),
      "",
      markdown(answer.webVerified.summary),
      "",
      ...answer.webVerified.sources.map(
        (item) =>
          "- " +
          markdown(item.title) +
          "  " +
          encodeURI(item.url).replace(/</g, "%3C"),
      ),
      "",
      answer.aiInferred.available
        ? "### 模型推断 · " + markdown(answer.aiInferred.model || "AI")
        : "### 未生成模型推断",
      "",
      markdown(answer.aiInferred.analysis),
      "",
    );
  }
  const base = compare[0];
  if (base && compare.length > 1)
    lines.push(
      "## 相对 " + markdown(base.name) + " 的大圆距离",
      "",
      ...compare
        .slice(1)
        .map(
          (point) =>
            "- " +
            markdown(point.name) +
            " · " +
            degrees(point) +
            " · " +
            computeHaversineKm(
              base.latitude,
              base.longitude,
              point.latitude,
              point.longitude,
            ) +
            " km",
        ),
    );
  return lines.join("\n");
}
