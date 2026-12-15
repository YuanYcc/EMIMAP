import type { TextModel } from "../news/rank";
import { readLimitedText } from "@/lib/sources/public-json";

// 仅桌面宿主启用。请求不能指定主机或端口，服务器部署永远不允许用此选项转发到内部网络。
export function desktopInference(
  model: string,
  signal?: AbortSignal,
): TextModel {
  if (process.env.EMIMAP_DESKTOP !== "1") throw new Error("未启用本机模型");
  if (!/^[\w.:/-]{1,90}$/.test(model)) throw new Error("本机模型名无效");
  return async (instruction, prompt, maxTokens) => {
    const response = await fetch("http://127.0.0.1:11434/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: instruction },
          { role: "user", content: prompt },
        ],
        temperature: 0.1,
        max_tokens: maxTokens,
        stream: false,
        ...(/JSON/i.test(instruction)
          ? { response_format: { type: "json_object" } }
          : {}),
      }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(240000)])
        : AbortSignal.timeout(240000),
    });
    if (!response.ok) throw new Error("本机模型未响应");
    const content = JSON.parse(await readLimitedText(response, 1024 * 1024))
      ?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim())
      throw new Error("本机模型返回格式异常");
    return content.slice(0, 20000);
  };
}
