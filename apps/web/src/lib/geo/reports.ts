import {
  SOURCE_LABELS,
  type GeoAnalyzeResponse,
  type GeoQueryHistoryItem,
  type ReverseGeocodeResult,
  type SavedPlaceItem,
  type SourceReceipt,
} from "@omnikit/shared";
import { atlasPlace } from "./atlas";
import { routePointsSchema, routeModeLabels, type RouteMode } from "./route";
import {
  distanceText,
  bearingText,
  routeLegs,
  type DistanceUnit,
} from "./route-metrics";
import {
  degrees,
  greatCircle,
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
function geoCollection(
  points: ComparePlace[],
  mode: RouteMode,
  unit: DistanceUnit,
  extra: ReturnType<typeof feature>[] = [],
) {
  const edges = routeLegs(points, mode);
  const features = [
    ...extra,
    ...points.map((p, i) =>
      feature(p, {
        role: "comparison",
        index: i + 1,
        name: p.name,
        country: p.country,
      }),
    ),
    ...edges.flatMap(({ from, to }, i) => {
      const parts = greatCircle(points[from]!, points[to]!);
      return parts.map((coordinates, j) => ({
        type: "Feature",
        properties: {
          role: "great_circle",
          leg: i + 1,
          from: from + 1,
          to: to + 1,
          part: j + 1,
          parts: parts.length,
        },
        geometry: { type: "LineString", coordinates },
      }));
    }),
  ];
  // 一段大圆可能拆成多个要素。距离和方位只记录一次，以免按要素重复计数。
  return JSON.stringify(
    {
      type: "FeatureCollection",
      generator: "EMIMAP",
      generatedAt: new Date().toISOString(),
      route: {
        version: 1,
        mode,
        unit,
        attribution:
          "用户选点或导入。内置地名来源含 Natural Earth 及适用时 © OpenStreetMap contributors (ODbL)",
        legs: edges.map(({ from, to, km, bearing, antipodal }) => ({
          from: from + 1,
          to: to + 1,
          distanceKm: km,
          initialBearingDeg: bearing,
          antipodal,
        })),
      },
      features,
    },
    null,
    2,
  );
}

/** 分享测距数据时不带当前选点、问答、未选收藏或备注。 */
export function routeGeoReport(
  points: ComparePlace[],
  mode: RouteMode,
  unit: DistanceUnit,
) {
  return geoCollection(routePointsSchema.parse(points), mode, unit);
}

export function geoReport(
  place: ReverseGeocodeResult,
  saved: SavedPlaceItem[],
  compare: ComparePlace[],
  answer: GeoAnalyzeResponse | null,
  mode: RouteMode = "base",
  unit: DistanceUnit = "km",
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
  ];
  return geoCollection(compare, mode, unit, features);
}

export function markdownReport(
  p: ReverseGeocodeResult,
  compare: ComparePlace[],
  answer: GeoAnalyzeResponse | null,
  mode: RouteMode = "base",
  unit: DistanceUnit = "km",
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
  if (compare.length > 0) {
    const legs = routeLegs(compare, mode);
    lines.push(
      "## 测距 · " + routeModeLabels[mode],
      "",
      ...compare.map(
        (point, i) =>
          i + 1 + ". " + markdown(point.name) + " · " + degrees(point),
      ),
      "",
    );
    if (legs.length) {
      lines.push(
        "| 起止编号 | 大圆距离（" + unit + "） | 初始方位 |",
        "| --- | ---: | --- |",
        ...legs.map(
          ({ from, to, km, bearing, antipodal }) =>
            "| " +
            (from + 1) +
            " → " +
            (to + 1) +
            " | " +
            distanceText(km, unit) +
            " | " +
            bearingText(bearing) +
            (antipodal ? "（对跖点）" : "") +
            " |",
        ),
        "",
      );
      if (mode !== "base")
        lines.push(
          "全程 " +
            distanceText(
              legs.reduce((sum, l) => sum + l.km, 0),
              unit,
            ) +
            " " +
            unit,
          "",
        );
      lines.push(
        "依据平均地球半径 6371.0088 km 计算。方位从真北顺时针起算。大圆距离不代表交通里程。",
      );
    }
  }
  return lines.join("\n");
}
