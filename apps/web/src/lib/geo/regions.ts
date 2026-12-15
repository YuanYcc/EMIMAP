import data from "../../../public/atlas/regions.json";

const names = new Intl.DisplayNames("zh-Hans", { type: "region" });
const englishNames = new Intl.DisplayNames("en", { type: "region" });
const aliases: Record<string, string[]> = {
  CN: ["中国", "China", "PRC"], US: ["美国", "美利坚合众国", "United States", "U.S.", "U.S.A."],
  KR: ["韩国"], GB: ["英国", "UK", "Britain", "Great Britain"], RU: ["俄国", "Russia"],
  AE: ["阿联酋"], SA: ["沙特"], NZ: ["纽西兰"], AU: ["澳洲"], DE: ["Deutschland"],
};
export function foldName(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[\s'’‘.\-]/g, "");
}
export const REGIONS = data.map(row => {
  const name = names.of(row.code) || row.label;
  const english = englishNames.of(row.code) || row.english;
  const variants = Array.from(new Set([name, english, row.label, row.english, ...(aliases[row.code] ?? [])]));
  return { ...row, name, english, variants, keywords: [...variants, row.code, row.iso3].map(foldName) };
});
export type Region = (typeof REGIONS)[number];
export const regionByCode = new Map(REGIONS.map(r => [r.code, r]));

export function findRegions(query: string): Region[] {
  const key = foldName(query);
  if (!key) return [];
  const score = (r: Region) => r.keywords.includes(key) ? 3 :
    r.keywords.some(s => s.startsWith(key)) ? 2 : r.keywords.some(s => s.includes(key)) ? 1 : 0;
  return REGIONS.filter(r => score(r)).sort((a,b) => score(b) - score(a) || a.name.localeCompare(b.name, "zh")).slice(0, 10);
}
export function matchRegion(query: string) {
  const key = foldName(query);
  return key ? REGIONS.find(r => r.keywords.includes(key)) : undefined;
}
