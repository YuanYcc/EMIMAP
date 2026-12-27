import { afterEach, describe, expect, it, vi } from "vitest";
import { GeoCoordinateSchema } from "@omnikit/shared";
import { MemoryLruCacheAdapter } from "@/lib/cache/store";
import { formatHemisphere, atlasPlace, computeHaversineKm } from "@/lib/geo/atlas";
import { localGeocode, regionAt, searchNaturalEarth } from "@/lib/geo/local-index";
import { findRegions, matchRegion, REGIONS } from "@/lib/geo/regions";
import { reverseGeocodeCoordinate } from "@/lib/geo/service";
import { publicData } from "@/lib/sources/public-json";
import { handleUnexpectedApiError, readJsonBody } from "@/lib/http/api-response";
import { generateUnifiedAIText } from "@/lib/ai/unified-client";

afterEach(() => vi.useRealTimers());
describe("经纬度和离线参考", () => {
  it.each([null, undefined, false, "", " ", "1e1", "0x1", "91", Infinity, []])("拒绝无效纬度 %j", (lat) => {
    expect(GeoCoordinateSchema.safeParse({lat, lon: "0"}).success).toBe(false);
  });
  it("赤道、0 和 180 度经线没有武断的方位", () => {
    expect(formatHemisphere(0,0)).toBe("赤道 · 本初子午线");
    expect(formatHemisphere(30,-180)).toContain("180° 经线");
    expect(computeHaversineKm(0,179.9,0,-179.9)).toBeCloseTo(22.24,1);
    expect(atlasPlace(31.2304,121.4737).nearbyPois).toHaveLength(4);
  });
  it("从底图判定区域，不冒充逆编码地址或高程", () => {
    expect(localGeocode(-24, 135)).toMatchObject({countryCode:"AU",city:"未识别",dataMode:"natural_earth"});
    expect(regionAt(-13, -47)?.code).toBe("BR");
    expect(regionAt(-29.6, 28.3)?.code).toBe("LS"); // 南非多边形孔洞
    expect(localGeocode(0,0)).toMatchObject({country:"未识别",countryCode:"",dataMode:"coordinate"});
    expect(localGeocode(35.676281,139.650397).elevationOrTerrain).toBeUndefined();
  });
  it("国家别名和离线地名均可检索", () => {
    expect(REGIONS).toHaveLength(new Set(REGIONS.map(x=>x.code)).size);
    expect(matchRegion("中国")?.code).toBe("CN");
    expect(findRegions("Japan")[0]?.code).toBe("JP");
    expect(matchRegion("us")?.code).toBe("US");
    expect(searchNaturalEarth("Sao Paulo")[0]?.countryCode).toBe("BR");
    expect(searchNaturalEarth("墨尔本")[0]?.countryCode).toBe("AU");
  });
  it("拒绝结构无效或相距过远的地图要素", async () => {
    for (const lat of [null, "1", "110"]) {
      const result = await reverseGeocodeCoordinate(0,0,{httpsGet:async()=>({
        status:200, contentType:"application/json", body:JSON.stringify({lat,lon:"0",display_name:"远方",address:{country:"岛国"}}),
      })});
      expect(result.countryCode).toBe("");
      expect(result.receipt?.state).toBe("local");
    }
  });
});

describe("缓存与来源时效", () => {
  it("更新已有值不驱逐其他项，TTL 边界和计数器受限", async () => {
    vi.useFakeTimers();
    const store = new MemoryLruCacheAdapter(2);
    await store.set("a", 1, 1);
    await store.set("b", 1, 2);
    await store.set("b", 2, 2);
    expect(await store.get("a")).toBe(1);
    await store.checkRateLimit("a",1,1);
    await store.checkRateLimit("b",1,1);
    expect((await store.checkRateLimit("c",1,1)).allowed).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(await store.get("a")).toBeNull();
    expect(await store.get("b")).toBe(2);
    expect((await store.checkRateLimit("c",1,1)).allowed).toBe(true);
  });
  it("普通缓存淘汰不会驱逐会话、配对房间和榜单挑战", async () => {
    const store = new MemoryLruCacheAdapter(2);
    await store.set("admin:session:abc", "Admin", 60);
    await store.set("pair:v1:room1", { owner: "a" }, 60);
    await store.set("bench:challenge:id1", { seed: 1 }, 60);
    for (let i = 0; i < 10; i++) {
      await store.set(`public:v2:${i}`, { i }, 60);
    }
    expect(await store.get("admin:session:abc")).toBe("Admin");
    expect(await store.get("pair:v1:room1")).toEqual({ owner: "a" });
    expect(await store.get("bench:challenge:id1")).toEqual({ seed: 1 });
    expect(await store.get("public:v2:0")).toBeNull();
  });
  it("相同在途请求合并，命中、过期和最终失效有独立标志", async () => {
    vi.useFakeTimers();
    const get = vi.fn(async()=>({status:200,body:'{"ok":true}',contentType:"application/json"}));
    const options = { source:"Wikipedia" as const, url:"https://example.org/unit", parse:(a:unknown)=>a,
      ttl: 10, staleTtl:30, cache:new MemoryLruCacheAdapter(), budget:[10,1] as [number,number], httpsGet:get };
    const [live, also] = await Promise.all([publicData(options),publicData(options)]);
    expect(live.receipt.state).toBe("live");
    expect(also).toEqual(live);
    expect((await publicData(options)).receipt.state).toBe("cache");
    expect(get).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(11000);
    get.mockResolvedValue({status:200,body:"<html>",contentType:"text/html"});
    expect((await publicData(options)).receipt).toMatchObject({state:"stale",issue:"invalid",fetchedAt:live.receipt.fetchedAt});
    vi.advanceTimersByTime(30000);
    expect((await publicData(options)).value).toBeNull();
  });
});

describe("私有数据边界", () => {
  it("限制请求大小，拒绝格式错误且响应禁止缓存", async () => {
    const request = (body: string) => new Request("http://localhost/",{method:"POST",headers:{"content-type":"application/json"},body});
    await expect(readJsonBody(request("[]"), 1)).rejects.toMatchObject({status:413});
    await expect(readJsonBody(request("no"))).rejects.toMatchObject({status:400});
    const log = vi.spyOn(console, "error").mockImplementation(()=>{});
    try {
      const response = handleUnexpectedApiError(new Error("secret sql"),Date.now());
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(await response.text()).not.toContain("secret");
      expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
    } finally {log.mockRestore()}
  });
  it("个人 OpenAI 密钥不继承服务端中转地址，错误不回显上游凭据", async () => {
    const post = vi.fn(async()=>({status:401,body:'{"error":{"message":"sensitive-value"}}',contentType:"application/json"}));
    await expect(generateUnifiedAIText({provider:"openai",apiKey:"user-value",model:"gpt-4o-mini",messages:[{role:"user",content:"hi"}],temperature:0,maxTokens:200},{
      env:{OPENAI_BASE_URL:"https://admin.example.com/v1"}, dnsLookup:async()=>[{address:"1.1.1.1",family:4}],httpsPost:post,
    })).rejects.toMatchObject({status:401,message:expect.not.stringContaining("sensitive-value")});
    expect(post).toHaveBeenCalledWith("https://api.openai.com/v1/chat/completions",expect.anything(),expect.anything());
  });
});
