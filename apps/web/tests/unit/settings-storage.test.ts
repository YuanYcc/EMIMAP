import { describe, expect, it } from "vitest";
import { ClientAISettingsSchema } from "@omnikit/shared";
import { readSettings, persistSettings } from "@/lib/client/settings";

function store(initial: unknown = null) {
  let value =
    initial == null
      ? null
      : typeof initial === "string"
        ? initial
        : JSON.stringify(initial);
  return {
    getItem: () => value,
    removeItem: () => {
      value = null;
    },
    setItem: (_key: string, raw: string) => {
      value = raw;
    },
  };
}
const deny = () => {
  throw new Error("disabled");
};
function pair(saved?: unknown, session?: unknown) {
  return { localStorage: store(saved), sessionStorage: store(session) };
}

describe("偏好与会话凭据隔离", () => {
  it("只把明确列出的偏好写入本机，拒绝额外字段或搜索密钥", () => {
    const stores = pair();
    const settings = {
      ...ClientAISettingsSchema.parse({
        activeProvider: "gemini",
        openaiBaseUrl: "https://a.example/v1",
        compatibleBaseUrl: "https://b.example/v1",
        geminiApiKey: "test-g",
        openaiApiKey: "test-o",
        compatibleApiKey: "test-c",
        braveKey: "test-b",
        tavilyKey: "test-t",
        useLocalModel: true,
        glass: false,
      }),
      futureSecret: "test-future",
    };
    expect(persistSettings(settings, stores)).toBe("");
    expect(stores.localStorage.getItem()).not.toMatch(
      /test-|ApiKey|BaseUrl|example|Key":"/,
    );
    expect(stores.sessionStorage.getItem()).not.toContain("test-future");
    expect(readSettings("web", stores)).toMatchObject({
      activeProvider: "gemini",
      glass: false,
      geminiApiKey: "test-g",
      useLocalModel: false,
    });
    expect(readSettings("desktop", stores)).toMatchObject({
      useLocalModel: true,
      compatibleBaseUrl: "https://b.example/v1",
    });
  });
  it("一次性迁移旧兼容服务，不会把新版本的 OpenAI 模型或凭据转给其他提供方", () => {
    const stores = pair({
      activeProvider: "openai_compatible",
      openaiModel: "legacy",
      openaiApiKey: "fixture",
      openaiBaseUrl: "https://test.example/v1",
    });
    const migrated = readSettings("web", stores);
    expect(migrated).toMatchObject({
      compatibleModel: "legacy",
      compatibleBaseUrl: "https://test.example/v1",
      compatibleApiKey: "fixture",
      openaiApiKey: "",
      openaiBaseUrl: "",
    });
    expect(stores.localStorage.getItem()).toBeNull();
    persistSettings(migrated, stores);
    expect(readSettings("web", stores)).toEqual(migrated);
    stores.sessionStorage.removeItem();
    expect(readSettings("web", stores)).toMatchObject({
      compatibleModel: "legacy",
      compatibleBaseUrl: "",
      compatibleApiKey: "",
    });
    const current = pair(
      {
        activeProvider: "openai_compatible",
        openaiModel: "primary",
        compatibleModel: "compat",
      },
      { openaiApiKey: "primary-key" },
    );
    expect(readSettings("web", current)).toMatchObject({
      openaiModel: "primary",
      compatibleModel: "compat",
      compatibleApiKey: "",
      openaiApiKey: "primary-key",
    });
  });
  it("会话中只读取明确的字段，不用旧数据拼接新的密钥与端点", () => {
    const stores = pair(
      {
        activeProvider: "openai",
        openaiBaseUrl: "https://old.example/v1",
        openaiApiKey: "old",
        glass: false,
      },
      { openaiApiKey: "new", glass: true, activeProvider: "gemini" },
    );
    expect(readSettings("web", stores)).toMatchObject({
      openaiApiKey: "new",
      openaiBaseUrl: "",
      glass: false,
      activeProvider: "openai",
    });
    const other = pair(
      {},
      {
        openaiApiKey: "user",
        openaiBaseUrl: "a".repeat(300),
        braveKey: "hello",
      },
    );
    expect(readSettings("web", other)).toMatchObject({
      openaiApiKey: "",
      openaiBaseUrl: "",
      braveKey: "hello",
    });
  });
  it("设备偏好、会话记录任一损坏不会清空另一侧的有效配置", () => {
    const a = pair("{broken", { geminiApiKey: "test-g" });
    expect(readSettings("web", a).geminiApiKey).toBe("test-g");
    const b = pair({ glass: false }, "null");
    expect(readSettings("web", b).glass).toBe(false);
    const c = pair(
      { glass: false, localBridgePort: "bad" },
      { tavilyKey: "test-t" },
    );
    expect(readSettings("web", c)).toMatchObject({
      tavilyKey: "test-t",
      glass: false,
      localBridgePort: 47920,
    });
  });
  it("配额不足时删除陈旧记录。清理也被浏览器禁止时使用明确的提示", () => {
    const stores = pair({ glass: false }, { braveKey: "old" });
    stores.sessionStorage.setItem = deny;
    const config = ClientAISettingsSchema.parse({ braveKey: "new" });
    expect(persistSettings(config, stores)).toMatch(/刷新/);
    expect(stores.sessionStorage.getItem()).toBeNull();
    stores.sessionStorage.removeItem = deny;
    expect(persistSettings(config, stores)).toMatch(/无法确认/);
    const full = pair({ glass: false }, { braveKey: "old" });
    full.localStorage.setItem = deny;
    expect(persistSettings(config, full)).toMatch(/设备偏好/);
    expect(full.sessionStorage.getItem()).toContain("new");
    expect(full.localStorage.getItem()).toContain("false");
    expect(persistSettings(ClientAISettingsSchema.parse({}), full)).not.toMatch(
      /无法确认/,
    );
    expect(full.sessionStorage.getItem()).toBeNull();
  });
});
