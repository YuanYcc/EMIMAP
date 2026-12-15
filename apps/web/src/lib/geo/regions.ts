import data from "../../../public/atlas/regions.json";

const names = new Intl.DisplayNames("zh-Hans", { type: "region" });
const englishNames = new Intl.DisplayNames("en", { type: "region" });
const aliases: Record<string, string[]> = {
  CN: ["中国", "China", "PRC"],
  US: ["美国", "美利坚合众国", "United States", "U.S.", "U.S.A."],
  KR: ["韩国"],
  GB: ["英国", "UK", "Britain", "Great Britain"],
  RU: ["俄国", "Russia"],
  AE: ["阿联酋"],
  SA: ["沙特"],
  NZ: ["纽西兰"],
  AU: ["澳洲"],
  DE: ["Deutschland"],
};
export function foldName(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[\s'’‘.\-]/g, "");
}
// 展示名固定在随包索引上。浏览器和 Node 的 ICU 版本不同，动态译名仅参与检索。
const labels: Record<string, string> = {
  AX: "奥兰群岛",
  CD: "刚果（金）",
  CG: "刚果（布）",
  CN: "中国",
  DO: "多米尼加共和国",
  FM: "密克罗尼西亚",
  GG: "根西岛",
  HK: "中国香港特别行政区",
  JE: "泽西岛",
  KP: "朝鲜",
  KR: "韩国",
  MN: "蒙古",
  MO: "中国澳门特别行政区",
  PM: "圣皮埃尔和密克隆群岛",
  TF: "法属南部领地",
  TW: "台湾",
};
export const REGIONS = data.map((row) => {
  const name = labels[row.code] || row.label;
  const english = row.english;
  const variants = Array.from(
    new Set(
      [
        name,
        english,
        row.label,
        names.of(row.code) || "",
        englishNames.of(row.code) || "",
        ...(aliases[row.code] ?? []),
      ].filter(Boolean),
    ),
  );
  return {
    ...row,
    name,
    english,
    variants,
    keywords: [...variants, row.code, row.iso3].map(foldName),
  };
});
export type Region = (typeof REGIONS)[number];
export const regionByCode = new Map(REGIONS.map((r) => [r.code, r]));

export function findRegions(query: string): Region[] {
  const key = foldName(query);
  if (!key) return [];
  const score = (r: Region) =>
    r.keywords.includes(key)
      ? 3
      : r.keywords.some((s) => s.startsWith(key))
        ? 2
        : r.keywords.some((s) => s.includes(key))
          ? 1
          : 0;
  return REGIONS.filter((r) => score(r))
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, "zh"))
    .slice(0, 10);
}
export function matchRegion(query: string) {
  const key = foldName(query);
  return key ? REGIONS.find((r) => r.keywords.includes(key)) : undefined;
}
