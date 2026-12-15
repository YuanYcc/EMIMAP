import { REGIONS } from "@/lib/geo/regions";

const names: Record<string, string[]> = {
  US: [
    "American",
    "New Jersey",
    "New Mexico",
    "New England",
    "Americans",
    "U.S. state of Georgia",
    "Atlanta, Georgia",
    "Washington, D.C.",
    "White House",
    "白宫",
    "华盛顿",
    "美国政府",
    "美方",
    "中美",
    "美中",
    "美日",
    "美欧",
  ],
  JP: ["Japanese", "Tokyo", "东京", "中日", "日中", "美日", "日韩", "日方"],
  CN: [
    "Chinese",
    "Beijing",
    "中华人民共和国",
    "北京",
    "中方",
    "中美",
    "美中",
    "中日",
    "日中",
    "中俄",
    "中欧",
    "中印",
    "两岸",
  ],
  KR: ["South Korean", "South Koreans", "Seoul", "首尔", "韩方", "日韩"],
  KP: ["North Korean", "North Koreans", "Pyongyang", "平壤"],
  GB: [
    "British",
    "Britain",
    "London",
    "伦敦",
    "England",
    "Scotland",
    "Northern Ireland",
    "Wales",
    "U.K.",
  ],
  TW: ["Taiwanese", "Taipei", "台北", "台湾", "中国国民党"],
  HK: ["香港", "Hong Kong"],
  RU: [
    "Russian",
    "Russians",
    "Moscow",
    "Kremlin",
    "莫斯科",
    "俄方",
    "俄乌",
    "乌俄",
    "中俄",
    "俄罗斯",
  ],
  UA: ["Ukrainian", "Ukrainians", "Kyiv", "基辅", "俄乌", "乌俄"],
  DE: ["German", "Germans", "Berlin", "柏林"],
  FR: ["French", "Paris", "巴黎"],
  IT: ["Italian", "Italians"],
  ES: ["Spanish"],
  SE: ["Swedish"],
  IN: ["Indian", "Indians", "New Delhi", "新德里", "中印"],
  CA: [
    "Canadian",
    "Canadians",
    "Ottawa",
    "British Columbia",
    "British Columbian",
    "不列颠哥伦比亚省",
  ],
  AU: ["Australian", "Australians", "Canberra", "New South Wales"],
  BR: ["Brazilian", "Brazilians"],
  MX: ["Mexican", "Mexicans"],
  ID: ["Indonesian", "Indonesians"],
  PH: ["Philippine", "Filipino", "Filipinos"],
  TR: ["Turkey", "Turkish", "Ankara"],
  IL: ["Israeli", "Israelis", "Tel Aviv", "以色列", "巴以"],
  IR: ["Iranian", "Iranians", "Tehran", "德黑兰"],
  PS: [
    "Palestine",
    "Palestinian",
    "Palestinians",
    "Gaza",
    "West Bank",
    "巴勒斯坦",
    "加沙",
    "巴以",
  ],
  PK: ["Pakistani"],
  BD: ["Bangladeshi"],
  LB: ["Lebanese"],
  SY: ["Syrian"],
  VE: ["Venezuelan"],
  AR: ["Argentine", "Argentinian"],
  CO: ["Colombian"],
  ZA: ["South African", "Pretoria"],
  NG: ["Nigerian"],
  VN: ["Vietnamese"],
  TH: ["Thai"],
  SD: ["Sudanese"],
  EG: ["Egyptian"],
  SA: [
    "Saudi",
    "Riyadh",
    "利雅得",
    "沙地阿拉伯",
    "哈立德国王国际机场",
    "哈立德国王",
  ],
  AE: ["Emirati", "Abu Dhabi", "阿布扎比"],
  IE: ["Irish"],
  DK: ["Danish", "Copenhagen"],
  NO: ["Norwegian", "Oslo"],
  FI: ["Finnish", "Helsinki"],
  BE: ["Belgian"],
  NL: ["Dutch", "The Netherlands"],
  CH: ["Swiss"],
  AT: ["Austrian"],
  PT: ["Portuguese"],
  CZ: ["Czech"],
  PL: ["Polish", "Warsaw", "华沙"],
  GR: ["Greek"],
  HU: ["Hungarian"],
  RO: ["Romanian"],
  BG: ["Bulgarian"],
  HR: ["Croatian"],
  ME: ["Montenegrin"],
  RS: ["Serbian"],
  BA: ["Bosnian"],
  SI: ["Slovenian"],
  SK: ["Slovak"],
  LT: ["Lithuanian"],
  LV: ["Latvian"],
  EE: ["Estonian"],
  BY: ["Belarusian"],
  MD: ["Moldovan"],
  IS: ["Icelandic"],
  AL: ["Albanian"],
  MK: ["North Macedonian"],
  GE: ["Georgian", "Tbilisi"],
  AM: ["Armenian"],
  AZ: ["Azerbaijani"],
  KZ: ["Kazakh", "Kazakhstani"],
  UZ: ["Uzbek"],
  KG: ["Kyrgyz"],
  TJ: ["Tajik"],
  TM: ["Turkmen"],
  MN: ["Mongolian"],
  IQ: ["Iraqi", "Baghdad", "巴格达"],
  JO: ["Jordanian"],
  KW: ["Kuwaiti"],
  BH: ["Bahraini"],
  QA: ["Qatari", "Doha"],
  OM: ["Omani"],
  YE: ["Yemeni"],
  AF: ["Afghan", "Kabul", "喀布尔"],
  NP: ["Nepali", "Nepalese"],
  LK: ["Sri Lankan"],
  MM: ["Burmese"],
  KH: ["Cambodian"],
  MY: ["Malaysian"],
  SG: ["Singaporean"],
  LA: ["Laotian"],
  NZ: ["New Zealander"],
  PG: ["Papua New Guinean"],
  FJ: ["Fijian"],
  SS: ["South Sudanese"],
  CD: [
    "Democratic Republic of the Congo",
    "Democratic Republic of Congo",
    "DR Congo",
    "DRC",
    "刚果(金)",
    "刚果民主共和国",
  ],
  CG: ["Republic of the Congo", "Republic of Congo", "刚果(布)", "刚果共和国"],
  ET: ["Ethiopian"],
  KE: ["Kenyan"],
  SO: ["Somali"],
  UG: ["Ugandan"],
  TZ: ["Tanzanian"],
  RW: ["Rwandan"],
  GH: ["Ghanaian"],
  MA: ["Moroccan"],
  DZ: ["Algerian"],
  TN: ["Tunisian"],
  LY: ["Libyan"],
  NE: ["Nigerien"],
  SN: ["Senegalese"],
  ML: ["Malian"],
  CM: ["Cameroonian"],
  AO: ["Angolan"],
  ER: ["Eritrean"],
  ZW: ["Zimbabwean"],
  ZM: ["Zambian"],
  MZ: ["Mozambican"],
  MG: ["Malagasy"],
  CL: ["Chilean"],
  PE: ["Peruvian"],
  EC: ["Ecuadorian"],
  BO: ["Bolivian"],
  UY: ["Uruguayan"],
  PY: ["Paraguayan"],
  CU: ["Cuban"],
  HT: ["Haitian"],
  DO: ["Dominican Republic"],
  GT: ["Guatemalan"],
  HN: ["Honduran"],
  CR: ["Costa Rican"],
  PA: ["Panamanian"],
  SV: ["Salvadoran"],
  JM: ["Jamaican"],
};
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordMap = new Map<string, Set<string>>();
for (const r of REGIONS) {
  for (const name of [...r.variants, ...(names[r.code] ?? [])]) {
    if (name.length < 2 || name === "U.S." || name === "U.S.A.") continue;
    const key = name.toLocaleLowerCase("en");
    if (!wordMap.has(key)) wordMap.set(key, new Set());
    wordMap.get(key)!.add(r.code);
  }
}
const terms = [...wordMap.keys()].sort((a, b) => b.length - a.length);
const actorPattern = new RegExp(
  terms
    .map((term) =>
      /[\u3400-\u9fff]/.test(term)
        ? escaped(term)
        : "(?<![\\p{Script=Latin}\\p{M}])" +
          escaped(term) +
          "(?![\\p{Script=Latin}\\p{M}])",
    )
    .join("|"),
  "giu",
);

// 共现只是待核实的检索线索。先排除货币、同名行政区、非国家的地理名词，
// 再按最长名称匹配，避免把 South Sudanese 也归给 Sudan。
export function mentionedRegions(input: string) {
  const found = new Set<string>();
  const text = input
    .replace(/\bU\.?S\.?\s*(?:\$|D\b|dollars?\b)/g, " ")
    .replace(
      /\b(?:(?:South|Central|Latin|North|Pan)[- ]Americans?|Indian Ocean Territory|Indian Ocean|South China Sea|East China Sea|French fries|French toast|English Channel)\b|中美洲|南中国海|东中国海|印度洋|中欧地区|美中不足/gi,
      " ",
    );
  if (/\bU\.?S\.?A?\b/.test(text)) found.add("US");
  for (const m of text.matchAll(actorPattern)) {
    const word = m[0].toLowerCase();
    const left = text.slice(Math.max(0, m.index - 55), m.index);
    const right = text.slice(m.index + word.length, m.index + word.length + 60);
    if (
      (word === "日中" && /[0-9一二三四五六七八九十]$/.test(left)) ||
      (word === "中日" && /^期/.test(right)) ||
      (word === "中方" && /^案/.test(right)) ||
      (word === "中印" && /^度/.test(right))
    )
      continue;
    if (
      word === "georgia" &&
      (/(?:gubernatorial (?:race|election) in |United States, |Six Flags Over |Atlanta(?:,| in) |state of )$/i.test(
        left,
      ) ||
        /^\s*(?:governor\b|state senate|,\s*(?:U\.?S\.?|United States)\b)/i.test(
          right,
        ))
    ) {
      found.add("US");
      continue;
    }
    if (
      (word === "turkey" || word === "polish" || word === "chad") &&
      m[0] === word
    )
      continue;
    if (word === "american" && /^ (?:samoa|virgin islands)\b/i.test(right))
      continue;
    const codes = wordMap.get(word);
    if (codes) for (const code of codes) found.add(code);
  }
  return Array.from(found);
}

// 如果标题已有两方参与者，单纯的会议举办地不能凭地名成为第三方。
// 保留正文中另外出现的东道国、实际发生地和上下文标签。排序时再判定，
// 已入库的快照及来自其他 EMIMAP 站点的记录同样适用。
const meetingPlace =
  /\b(?:[Mm]eeting|[Ss]ummit|[Tt]alks|[Cc]onference|[Ff]orum|[Nn]egotiations?)\s+(?:held\s+)?(?:in|at)\s+(?:the )?[\p{Lu}][\p{L}.'’-]{1,34}(?:[ ]\p{Lu}[\p{L}.'’-]{1,34}){0,3}(?:, (?:the )?\p{Lu}[\p{L}.'’-]{1,34}(?:[ ]\p{Lu}[\p{L}.'’-]{1,34}){0,3})?(?=[,.;:!?)\s]|$)|[在于][\u3400-\u9fff]{2,10}(?:举行|举办|召开)的?(?:[A-Za-z0-9]{2,8}|亚太经合组织|二十国集团)?(?:峰会|会议|论坛|会晤|谈判)/gu;
export function participantRegions(title: string, tags: string[]) {
  if (tags.length < 3) return tags;
  const venues = new Set<string>();
  const other = title.replace(meetingPlace, (clause) => {
    const codes = mentionedRegions(clause);
    if (codes.length !== 1) return clause;
    venues.add(codes[0]!);
    return " ";
  });
  if (!venues.size) return tags;
  const participants = mentionedRegions(other);
  if (participants.filter((c) => tags.includes(c)).length < 2) return tags;
  return tags.filter(
    (code) => !venues.has(code) || participants.includes(code),
  );
}
