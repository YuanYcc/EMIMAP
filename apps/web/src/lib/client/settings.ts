import {
  ClientAISettingsSchema,
  type ClientAISettings,
  type ClientPlatform,
} from "@omnikit/shared";

const storageKey = "omnikit.ai.settings";
type Bucket = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Stores = { localStorage: Bucket; sessionStorage: Bucket };
type Values = Record<string, unknown>;

// Both allowlists are deliberate. A new key must be classified before it
// can be stored, including new fields added to the shared schema later on.
const preferences = [
  "activeProvider",
  "glass",
  "openaiModel",
  "geminiModel",
  "compatibleModel",
  "searchProvider",
  "localBridgePort",
  "localModel",
  "useLocalModel",
  "useNewsAI",
] as const satisfies (keyof ClientAISettings)[];
const privateFields = [
  "openaiApiKey",
  "openaiBaseUrl",
  "compatibleApiKey",
  "compatibleBaseUrl",
  "geminiApiKey",
  "braveKey",
  "tavilyKey",
] as const satisfies (keyof ClientAISettings)[];

function read(stores: Stores, area: keyof Stores): Values {
  try {
    const value = JSON.parse(stores[area].getItem(storageKey) ?? "{}");
    if (value && typeof value === "object" && !Array.isArray(value))
      return value;
  } catch {
    /* A blocked storage getter or damaged JSON affects just one bucket. */
  }
  return {};
}

function remove(stores: Stores, area: keyof Stores) {
  try {
    stores[area].removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

function readValidValues(
  source: Values,
  fields: readonly (keyof ClientAISettings)[],
) {
  const result: Values = {};
  for (const key of fields) {
    if (!Object.hasOwn(source, key)) continue;
    const parsed = ClientAISettingsSchema.shape[key].safeParse(source[key]);
    if (parsed.success) result[key] = parsed.data;
  }
  return result;
}

export function readSettings(
  platform: ClientPlatform,
  stores: Stores = window,
): ClientAISettings {
  const local = read(stores, "localStorage");
  const session = read(stores, "sessionStorage");
  const options = readValidValues(local, preferences);
  const legacy = privateFields.some((key) => Object.hasOwn(local, key));
  if (legacy) remove(stores, "localStorage");
  // Never pair an old endpoint with a different session's key. Ignore all
  // legacy secrets if there is already a tab-scoped profile.
  const source = legacy && !Object.keys(session).length ? local : session;
  const secrets = readValidValues(source, privateFields);
  for (const link of ["openai", "compatible"] as const) {
    const key = link + "ApiKey",
      base = link + "BaseUrl";
    if (
      (Object.hasOwn(source, base) && !(base in secrets)) ||
      (Object.hasOwn(source, key) && !(key in secrets))
    ) {
      delete secrets[key];
      delete secrets[base];
    }
  }
  const settings = ClientAISettingsSchema.parse({
    ...options,
    ...secrets,
    preferUserKey: true,
    useLocalModel: platform === "desktop" && options.useLocalModel === true,
  });
  // Before the split, compatible providers shared the OpenAI fields. Only
  // migrate records that predate the independent compatible profile.
  if (
    options.activeProvider === "openai_compatible" &&
    !Object.hasOwn(local, "compatibleModel") &&
    !Object.hasOwn(local, "compatibleBaseUrl") &&
    !Object.hasOwn(session, "compatibleApiKey") &&
    !Object.hasOwn(session, "compatibleBaseUrl")
  ) {
    settings.compatibleApiKey = settings.openaiApiKey;
    settings.compatibleBaseUrl = settings.openaiBaseUrl;
    settings.compatibleModel = settings.openaiModel;
    settings.openaiApiKey = "";
    settings.openaiBaseUrl = "";
    settings.openaiModel =
      ClientAISettingsSchema.shape.openaiModel.parse(undefined);
  }
  return settings;
}

function serialize(
  settings: ClientAISettings,
  keys: readonly (keyof ClientAISettings)[],
) {
  return JSON.stringify(
    Object.fromEntries(keys.map((key) => [key, settings[key]])),
  );
}

export function persistSettings(
  settings: ClientAISettings,
  stores: Stores = window,
) {
  const messages: string[] = [];
  let uncertain = false;
  // Keep writes independent: a full device quota must never block a key
  // change or deletion. Never leave a superseded session key after a write error.
  try {
    if (privateFields.some((key) => settings[key]))
      stores.sessionStorage.setItem(
        storageKey,
        serialize(settings, privateFields),
      );
    else stores.sessionStorage.removeItem(storageKey);
  } catch {
    uncertain = !remove(stores, "sessionStorage");
    messages.push(
      "标签页存储不可用。新密钥和自定义端点仅在当前页面有效，刷新后需重新填写。",
    );
  }
  try {
    stores.localStorage.setItem(storageKey, serialize(settings, preferences));
  } catch {
    messages.push("设备偏好暂时无法保存。");
    // Preserve ordinary preferences on quota errors, but retry scrubbing
    // credentials from older releases if an in-place overwrite was blocked.
    try {
      const raw = stores.localStorage.getItem(storageKey);
      if (raw !== null) {
        const old = JSON.parse(raw);
        if (
          !old ||
          typeof old !== "object" ||
          Array.isArray(old) ||
          privateFields.some((key) => Object.hasOwn(old, key))
        )
          stores.localStorage.removeItem(storageKey);
      }
    } catch {
      uncertain = !remove(stores, "localStorage") || uncertain;
    }
  }
  if (uncertain)
    messages.push(
      "无法确认浏览器中是否残留旧凭据，请检查站点存储权限并在使用前核对。",
    );
  return messages.join("");
}
