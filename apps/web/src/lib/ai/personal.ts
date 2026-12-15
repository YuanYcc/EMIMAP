import type { PersonalModel } from "@omnikit/shared";
import { desktopInference } from "./desktop";
import { generateUnifiedAIText, UnifiedAIError } from "./unified-client";

// 硬件及译读走独立路径。即使调用者有新闻授权也不能继承网站的付费配置。
export function requirePersonalModel(config: PersonalModel) {
  if (!config.localModel && !config.apiKey)
    throw new UnifiedAIError(
      "API_KEY_REQUIRED",
      "请先配置个人密钥或桌面本机模型。",
    );
  if (
    config.localModel &&
    (process.env.EMIMAP_DESKTOP !== "1" || config.apiKey || config.baseUrl)
  )
    throw new UnifiedAIError(
      "FORBIDDEN_OPERATION",
      "本机模型只在桌面端单独使用。",
      403,
    );
}

export async function personalText(
  config: PersonalModel,
  system: string,
  prompt: string,
  maxTokens: number,
  signal?: AbortSignal,
) {
  requirePersonalModel(config);
  if (config.localModel) {
    try {
      const content = await desktopInference(config.localModel, signal)(
        system,
        prompt,
        maxTokens,
      );
      return { content, model: config.localModel, via: "local" as const };
    } catch {
      throw new UnifiedAIError(
        "UPSTREAM_ERROR",
        "本机模型无法响应，请检查本机服务、模型名称及下载状态。",
        502,
      );
    }
  }
  const answer = await generateUnifiedAIText(
    {
      provider: config.provider,
      model: config.model,
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      temperature: 0.1,
      maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    },
    { env: {}, signal, timeoutMs: 55000 },
  );
  if (answer.keySource !== "user")
    throw new UnifiedAIError("FORBIDDEN_OPERATION", "个人模型配置无效。", 403);
  return {
    content: answer.content,
    model: answer.model,
    via: "personal" as const,
  };
}
