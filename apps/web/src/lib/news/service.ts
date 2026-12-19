import type {
  CountryBrief,
  CountryBriefInput,
  CountryIndex,
} from "@omnikit/shared";
import { regionByCode } from "@/lib/geo/regions";
import {
  generateUnifiedAIText,
  defaultModelForProvider,
} from "@/lib/ai/unified-client";
import { desktopInference } from "@/lib/ai/desktop";
import { personalSearch } from "@/lib/sources/personal-search";
import { hostedModel, takeNewsBudget } from "./access";
import { makeItem } from "./articles";
import { readArticles } from "./snapshots";
import { publicRanking } from "./public-cache";
import { rankCandidates, selectArticles, type TextModel } from "./rank";

interface Plan {
  run?: TextModel;
  info: CountryBrief["ai"];
}

async function modelPlan(
  input: CountryBriefInput,
  principal: string | null,
  haveItems: boolean,
  signal?: AbortSignal,
): Promise<Plan> {
  const without = (note: string): Plan => ({ info: { used: false, note } });
  if (!haveItems) return without("没有足够的候选报道，未调用模型。");
  if (!input.useAI) return without("本次按来源和影响范围排序，未调用 AI。");
  if (input.localModel) {
    if (process.env.EMIMAP_DESKTOP !== "1")
      return without("本机推理仅在桌面客户端中可用。");
    return {
      info: {
        used: false,
        via: "desktop",
        model: input.localModel,
        note: "使用本机模型",
      },
      run: desktopInference(input.localModel, signal),
    };
  }
  const user = !!input.apiKey;
  // 服务器授权只用于固定新闻任务，忽略客户端指定的模型、地址和自由输入。
  if (!user && (input.baseUrl || input.provider === "openai_compatible"))
    return without("自定义端点需要个人密钥，未调用共享模型。");
  const provider = user
    ? (input.provider ?? "openai")
    : principal
      ? hostedModel()
      : null;
  if (!provider)
    return without(
      "可在设置中连接自己的 AI 或启用新闻授权。本次使用规则排序。",
    );
  if (!user && (!principal || !(await takeNewsBudget(principal))))
    return without("共享新闻额度已用完，本次使用规则排序。");
  const model =
    user && input.model ? input.model : defaultModelForProvider(provider);
  return {
    info: {
      used: false,
      via: user ? "user" : "server",
      model,
      note: user ? "使用个人模型" : "使用授权的新闻模型",
    },
    run: async (instruction, prompt, maxTokens) => {
      signal?.throwIfAborted();
      const result = await generateUnifiedAIText(
        {
          provider,
          model,
          apiKey: user ? input.apiKey : undefined,
          baseUrl: user ? input.baseUrl : undefined,
          temperature: 0.1,
          maxTokens,
          messages: [
            { role: "system", content: instruction },
            { role: "user", content: prompt },
          ],
        },
        { env: user ? {} : undefined, timeoutMs: 42000, signal },
      );
      return result.content;
    },
  };
}

export async function countryBrief(
  input: CountryBriefInput,
  principal: string | null,
  signal?: AbortSignal,
  index?: CountryIndex & { host: string },
): Promise<CountryBrief> {
  const codes = input.regions;
  const batch = index ?? (await readArticles(input.range));
  // 只有公开快照可以跨请求共用。扩展搜索会追加个人材料，始终在独立数组上处理。
  const items = input.search ? [...batch.items] : batch.items;
  const receipts = [...batch.receipts];
  signal?.throwIfAborted();
  if (input.search) {
    // 每个国家独立检索，避免只召回同一条国际事件。私有搜索仅参与本次排序。
    const extra = await Promise.all(
      codes.map(async (code) => {
        const region = regionByCode.get(code)!;
        const res = await personalSearch(
          input.search!,
          region.name + " " + region.english + " 国际 经济 政策",
          input.range,
        );
        const entries = res.items.flatMap((hit) => {
          if (!hit.date) return [];
          const item = makeItem({
            title: hit.title,
            url: hit.url,
            date: hit.date,
            publisher: new URL(hit.url).hostname,
            source: res.receipt.source,
            context: hit.snippet,
          });
          return item && item.regions.includes(code) ? [item] : [];
        });
        return {
          entries,
          receipt: {
            ...res.receipt,
            source: res.receipt.source + " · " + region.name,
            issue:
              res.receipt.issue ??
              (entries.length ? undefined : ("empty" as const)),
          },
        };
      }),
    );
    extra.forEach((row) => {
      items.push(...row.entries);
      receipts.push(row.receipt);
    });
  }
  const candidates =
    input.search || index
      ? rankCandidates(items, codes, input.range)
      : publicRanking(items, codes, input.range);
  signal?.throwIfAborted();
  const plan = await modelPlan(input, principal, candidates.length > 0, signal);
  const result = await selectArticles(candidates, codes, plan.run);
  const ai = {
    ...plan.info,
    used: result.used,
    assessed: result.assessed,
    note: result.issue || plan.info.note,
  };
  if (
    ai.used &&
    !result.issue &&
    result.articles.some((x) => x.pickedBy === "rules")
  )
    ai.note += "，部分条目由规则补充";
  if (index)
    ai.note =
      "从 " +
      index.host +
      " 读取" +
      (index.truncated ? "前 " : " ") +
      index.items.length +
      " 条公开候选，本机筛选。" +
      ai.note;
  return {
    regions: codes,
    range: input.range,
    generatedAt: new Date().toISOString(),
    receipts,
    articles: result.articles,
    candidates: candidates.length,
    ai,
    situation: result.situation,
  };
}
