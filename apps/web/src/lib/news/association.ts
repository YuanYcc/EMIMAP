import type { CountryBrief, NewsItem } from "@omnikit/shared";
import { regionByCode } from "@/lib/geo/regions";

// 同一组织或同一国家名称本身不能证明共同议题。按索引原文中的具体会议名称和日期交叉核对。
const meetings: [RegExp, string][] = [
  [/\bG[- ]?20\b|二十国集团/i, "G20"],
  [/\bG[- ]?7\b|七国集团/i, "G7"],
  [/\bAPEC\b|亚太经合组织|Asia-Pacific Economic Cooperation/i, "APEC"],
  [/\bBRICS\b|金砖国家/i, "金砖国家"],
  [/\bASEAN\b|东盟|东南亚国家联盟/i, "东盟"],
  [/\bNATO\b|北约|北大西洋公约组织/i, "北约"],
  [/\bWTO\b|世贸组织|世界贸易组织/i, "世界贸易组织"],
];
export function eventName(title: string) {
  const cop = title.match(/\bCOP[- ]?(\d{1,2})\b/i);
  if (cop) return "COP" + cop[1];
  if (
    !/\b(?:summit|conference|meeting|ministerial)\b|峰会|会议|首脑会晤|领导人会晤/i.test(
      title,
    )
  )
    return;
  const group = meetings.find(([pattern]) => pattern.test(title));
  if (group) return group[1] + "会议";
}

export function assessmentPool<T extends NewsItem>(
  candidates: T[],
  codes: string[],
) {
  // 只向模型发送有直接跨国引文，或不同国家在相近日期参与同一具名事件的证据。
  const links = new Set<T>();
  const events = new Map<string, T[]>();
  for (const item of candidates) {
    if (item.regions.filter((r) => codes.includes(r)).length >= 2)
      links.add(item);
    const key = eventName(item.title);
    if (!key) continue;
    const previous = events.get(key) ?? [];
    for (const other of previous) {
      if (
        Math.abs(Date.parse(other.date) - Date.parse(item.date)) >
        7 * 86400000
      )
        continue;
      const participants = codes.filter(
        (c) => item.regions.includes(c) || other.regions.includes(c),
      );
      if (participants.length > 1) {
        links.add(item);
        links.add(other);
      }
    }
    previous.push(item);
    events.set(key, previous);
  }
  return candidates.filter((c) => links.has(c));
}

// 保障小国重要事件有机会进入模型上下文，不在最终十条中按国家分配名额。
export function candidatePool<T extends NewsItem>(
  items: T[],
  codes: string[],
  limit: number,
) {
  if (items.length <= limit) return items;
  const links = assessmentPool(items, codes);
  const cap = Math.min(24, Math.floor(limit / 4));
  const byRegion = codes.flatMap((code) =>
    items.filter((c) => c.regions.includes(code)).slice(0, 2),
  );
  const selected = new Set<T>([...links.slice(0, cap), ...byRegion]);
  for (const row of items) {
    if (selected.size >= limit) break;
    selected.add(row);
  }
  return items.filter((c) => selected.has(c)).slice(0, limit);
}

export function relatedSituation(
  evidence: NewsItem[],
  codes: string[],
): CountryBrief["situation"] {
  const verified = assessmentPool(evidence, codes);
  if (!verified.length || verified.length !== evidence.length)
    throw new Error("unsupported association");
  // 最重要的一组有据可查的关联置顶。其余可能不相干的跨国线索仍参加正常排序。
  const lead = verified[0]!;
  const name = eventName(lead.title);
  const cluster = name
    ? verified.filter(
        (c) =>
          eventName(c.title) === name &&
          Math.abs(Date.parse(c.date) - Date.parse(lead.date)) <= 7 * 86400000,
      )
    : [lead];
  const participants = codes.filter((code) =>
    cluster.some((c) => c.regions.includes(code)),
  );
  if (participants.length < 2) throw new Error("insufficient coverage");
  const actors = participants.map((c) => regionByCode.get(c)?.name).join("、");
  return {
    kind: "related",
    summary:
      actors + "的报道存在共同议题，重点关注" + (name ?? lead.topic) + "。",
    evidenceIds: cluster.map((c) => c.id),
  };
}
