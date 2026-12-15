import { createHash } from "node:crypto";
import {
  publicDocument,
  content,
  find,
  direct,
  named,
  externalLink,
  hasClass,
  followingLists,
} from "./document";
import type { NewsItem } from "@omnikit/shared";
import { mentionedRegions } from "./mentions";
export { mentionedRegions } from "./mentions";
import { regionByCode } from "@/lib/geo/regions";
import { assertSafeOutboundUrl } from "@/lib/http/safe-url";

export function cleanText(text: string, max = 360) {
  return text
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}
export function articleUrl(raw: string) {
  try {
    const url = assertSafeOutboundUrl(raw);
    if (url.protocol !== "https:" || url.port || raw.length > 1800) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|mc_)/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    return null;
  }
}

export const topics: [string, RegExp][] = [
  [
    "外交与国际关系",
    /\b(?:treat(?:y|ies)|summits?|bilateral|diploma\w*|sanctions?|ceasefire|negotiat\w*|NATO|APEC|G20|G7|alliances?|foreign policy|peace talks?|international relations)\b|条约|峰会|外交|合作协议|谈判|停火|制裁|安理会|国际关系|国际会议|和平协议/i,
  ],
  [
    "经济与贸易",
    /\b(?:trade|exports?|imports?|tariffs?|(?<!west )banks?|inflation|unemployment|econom\w*|recession|GDP|supply chain|currency|investments?|interest rates?|stock market|fiscal|debt|monetary|financial)\b|失业|关税|经济|贸易|供应链|进口|出口|投资|货币|通胀|金融|央行|通货膨胀|银行|利率|债务|财政/i,
  ],
  [
    "气候与能源",
    /\b(?:climate|carbon|flood\w*|drought\w*|typhoons?|storms?|earthquakes?|hurricanes?|energy|oil|gas|renewable|wildfires?|tsunami|emissions?)\b|气候|排放|能源|地震|洪水|洪灾|干旱|台风|石油|天然气|气温|飓风|海啸|核电/i,
  ],
  [
    "科技与产业",
    /\b(?:semiconductors?|AI|internet|chips?|digital|artificial intelligence|satellites?|technolog\w+|industry|tech|spacecraft|space station|space agency)\b|技术|芯片|半导体|人工智能|数字|产业|卫星|航天|探测器|太空|互联网/i,
  ],
  [
    "区域安全",
    /\b(?:armed conflicts?|joint (?:military )?exercises?|militaries|counterterrorism|civil war|invasions?)\b|联合演习|军事演习|武装冲突|反恐行动/i,
  ],
  [
    "公共卫生与社会",
    /\b(?:health\w*|virus\w*|diseases?|pandemic|vaccin\w*|refugees?|famine|migration|humanitarian|human rights|children|migrants?|hunger|epidemic|food insecurity)\b|疾病|病毒|健康|疫苗|难民|饥荒|移民|人道|人权|儿童|疫情|饥饿|粮食安全/i,
  ],
  [
    "治理与法治",
    /\b(?:elections?|presiden\w*|legislat\w*|parliament\w*|cabinet|resigns?|constitution\w*|courts?|government\w*|ministers?|corruption|law|referendum|senate|governor)\b|选举|总统|立法|法院|腐败|政府|国会|议会|法案|总理|宪法|大选|内阁|公投|法律/i,
  ],
  [
    "区域安全",
    /\b(?:war|attacks?|crisis|conflict\w*|tensions?|invasion|peace|violence|border|emergency)\b|冲突|攻击|危机|和平|安全|战争|暴力|袭击|紧急状态/i,
  ],
];
export function topicFor(text: string) {
  return topics.find(([, rule]) => rule.test(text))?.[0] ?? "社会动态";
}

interface Entry {
  title: string;
  date: string;
  url: string;
  publisher: string;
  source: string;
  context?: string;
  dateType?: NewsItem["dateType"];
  creditUrl?: string;
  author?: string;
  related?: string[];
}
export function makeItem(input: Entry): NewsItem | null {
  const title = cleanText(input.title);
  const url = articleUrl(input.url);
  const time = Date.parse(input.date);
  if (
    !url ||
    title.length < 6 ||
    !Number.isFinite(time) ||
    time > Date.now() + 3600000
  )
    return null;
  const regions = mentionedRegions(title + " " + (input.context ?? ""));
  if (!regions.some((code) => regionByCode.has(code))) return null;
  return {
    id: createHash("sha256").update(url).digest("hex").slice(0, 18),
    source: input.source,
    publisher: cleanText(input.publisher, 80) || new URL(url).hostname,
    title,
    date: new Date(time).toISOString(),
    url,
    regions,
    topic: topicFor(title),
    dateType: input.dateType ?? "published",
    creditUrl: input.creditUrl,
    author: input.author ? cleanText(input.author, 80) : undefined,
    related: input.related
      ?.map(articleUrl)
      .filter((s): s is string => !!s && s !== url)
      .slice(0, 3),
  };
}

// 仅处理固定的公开订阅源。快照中不保存 XML、全文、脚本或外部媒体。
export function parseFeed(
  xml: string,
  source: string,
  host: string,
): NewsItem[] {
  const doc = publicDocument(xml, true);
  const rows: NewsItem[] = [];
  const channel = find(doc, named("channel"), 1)[0];
  if (!channel) return rows;
  for (const el of direct(channel, named("item")).slice(0, 100)) {
    const field = (tag: string) => content(direct(el, named(tag))[0]);
    const raw = (host === "news.un.org" && field("guid")) || field("link");
    const url = articleUrl(raw);
    if (!url || new URL(url).hostname !== host) continue;
    const entry = makeItem({
      title: field("title"),
      date: field("pubDate"),
      url,
      publisher: source,
      source,
      author: field("dc:creator"),
      context: direct(el, named("category"))
        .map((child) => content(child))
        .join(" "),
    });
    if (entry) rows.push(entry);
  }
  return rows;
}

/** 事件日历只作索引。把报道外链和 CC BY-SA 日历的署名链接同时保留。 */
export function parseCalendar(html: string, creditUrl: string): NewsItem[] {
  const doc = publicDocument(html);
  const rows: NewsItem[] = [];
  for (const day of find(doc, hasClass("current-events-main"), 31)) {
    const date = content(find(day, hasClass("dtstart"), 1)[0]).trim();
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      continue;
    const block = find(day, hasClass("current-events-content"), 1)[0];
    if (!block) continue;
    for (const el of find(block, named("li"), 160)) {
      const links = direct(el, externalLink)
        .map((a) => ({
          url: articleUrl(a.attribs.href ?? ""),
          label: content(a).replace(/^[([]|[)\]]$/g, ""),
        }))
        .filter(
          (x) => x.url && !new URL(x.url).hostname.endsWith("wikipedia.org"),
        );
      const lead = links[0];
      if (!lead?.url) continue;
      const title = content(
        el,
        (child, immediate) =>
          immediate &&
          (child.name === "ul" ||
            child.name === "ol" ||
            child.name === "sup" ||
            externalLink(child)),
      ).replace(/\s+\(\s*\)\s*$/, "");
      const item = makeItem({
        url: lead.url,
        title,
        date,
        dateType: "event",
        publisher: lead.label,
        source: "Wikipedia 时事索引",
        creditUrl: creditUrl + "#" + (day.attribs.id ?? ""),
        related: links.slice(1).map((x) => x.url!),
      });
      if (item) rows.push(item);
    }
  }
  return rows;
}

/** 中文时事页把外链放在脚注。只取带可核实引文的条目。 */
export function parseChineseCalendar(
  html: string,
  creditUrl: string,
  year: number,
  month: number,
) {
  const doc = publicDocument(html);
  const citations = new Map<string, string>();
  for (const node of find(
    doc,
    (el) => el.name === "li" && !!el.attribs.id?.startsWith("cite_note-"),
  )) {
    const ref = find(node, hasClass("reference-text"), 1)[0];
    if (!ref) continue;
    const url = articleUrl(find(ref, externalLink, 1)[0]?.attribs.href ?? "");
    if (url) citations.set("#" + node.attribs.id, url);
  }
  const rows: NewsItem[] = [];
  for (const section of find(doc, hasClass("mw-heading2"), 36)) {
    const heading = content(find(section, named("h2"), 1)[0]);
    const m = heading.match(/^(\d{1,2})月(\d{1,2})日$/);
    if (!m || Number(m[1]) !== month) continue;
    const date = new Date(Date.UTC(year, month - 1, Number(m[2])));
    if (date.getUTCMonth() + 1 !== month) continue;
    for (const node of followingLists(section)) {
      const links = find(
        node,
        (el) => el.name === "sup" && hasClass("reference")(el),
        20,
      )
        .flatMap((ref) => find(ref, named("a"), 4))
        .map((a) => citations.get(a.attribs.href ?? ""))
        .filter((s): s is string => !!s);
      const url = links[0];
      if (!url) continue;
      const item = makeItem({
        title: content(node, named("sup")),
        date: date.toISOString(),
        dateType: "event",
        url,
        publisher: new URL(url).hostname.replace(/^www\./, ""),
        source: "维基百科中文时事",
        creditUrl: creditUrl + "#" + encodeURIComponent(heading),
        related: links.slice(1),
      });
      if (item) rows.push(item);
    }
  }
  return rows;
}
