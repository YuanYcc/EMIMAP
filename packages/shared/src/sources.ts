/** 下载时间与上游的观测/发布时间分开。local、reference、unavailable 不生成下载时间。 */
export type SourceState = "live" | "cache" | "stale" | "local" | "reference" | "unavailable";
export type SourceIssue = "denied" | "limited" | "timeout" | "offline" | "invalid" | "disabled" | "empty" | "unavailable";
export interface SourceReceipt {
  source: string;
  state: SourceState;
  fetchedAt?: string;
  expiresAt?: string;
  issue?: SourceIssue;
}

export const SOURCE_LABELS: Record<SourceState, string> = {
  live: "在线获取", cache: "缓存", stale: "过期缓存", local: "本地资料", reference: "参考链接", unavailable: "未取得",
};

export const SOURCE_ISSUES: Record<SourceIssue, string> = {
  denied:"密钥无效或未获授权", limited: "请求受限，请稍后重试", timeout: "连接超时", offline: "网络不可用",
  invalid: "响应格式异常", disabled: "未启用联网数据", empty: "未找到匹配项", unavailable: "服务暂不可用",
};
