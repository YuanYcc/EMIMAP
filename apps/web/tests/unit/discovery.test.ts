import { describe, it, expect } from "vitest";
import {
  runResourceDiscoveryAgent,
  verifiedCatalog,
} from "@/lib/discover/agent";
import {
  assertDiscoveryCompliance,
  DiscoverComplianceError,
  localDiscovery,
} from "@/lib/discover/planning";
import { collectResources } from "@/lib/discover/providers";
import { DiscoverSearchRequestSchema } from "@omnikit/shared";
const input = (query: string) => DiscoverSearchRequestSchema.parse({ query });

describe("资源检索范围与匹配", () => {
  it("目录按完整名称可回查，网址和 ID 唯一，不要求网络", () => {
    const entries = verifiedCatalog.map((row) => row.item);
    expect(entries.length).toBeGreaterThanOrEqual(50);
    expect(new Set(entries.map((row) => row.url)).size).toBe(entries.length);
    expect(new Set(entries.map((row) => row.id)).size).toBe(entries.length);
    for (const item of entries) {
      const result = localDiscovery(input(item.name), verifiedCatalog);
      expect(result.items[0]?.url, item.name).toBe(item.url);
      expect(new URL(item.url).protocol).toBe("https:");
    }
  });
  it("检索限制与目录对全角和半角字符的处理一致", () => {
    expect(() => assertDiscoveryCompliance("ｐｉｒａｔｅｄ download")).toThrow(
      DiscoverComplianceError,
    );
  });
  it("选择开发工具时只查询会显示的公开来源，读取 npm 许可并保留版本", async () => {
    const calls: string[] = [];
    const result = await collectResources(
      { ...input("maplibre-gl"), category: "dev_tool" },
      "maplibre-gl",
      "dev_tool",
      async (url) => {
        calls.push(new URL(url).hostname);
        return {
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            objects: [
              {
                package: {
                  name: "maplibre-gl",
                  version: "6.18.0",
                  license: "BSD-3-Clause",
                },
              },
              {
                package: {
                  name: "sample-lib",
                  version: "1.1.0",
                  license: { type: "Custom" },
                },
              },
              {
                package: {
                  name: "sample-2",
                  version: "2.0",
                  license: "NOASSERTION",
                },
              },
            ],
          }),
        };
      },
    );
    expect(calls).toEqual(["registry.npmjs.org"]);
    expect(result[0]?.items[0]).toMatchObject({
      licenseOrPricing: "BSD-3-Clause",
      versionOrUpdatedAt: "6.18.0",
    });
    expect(result[0]?.items).toHaveLength(3);
    expect(result[0]?.items[1]?.licenseOrPricing).toContain("核对");
    expect(result[0]?.items[2]?.licenseOrPricing).toContain("核对");
  });
  it("无网络时优先匹配中英文混写的技术名，通用词不能引入无关文档", async () => {
    for (const [query, host] of [
      ["Docker 官方文档", "docs.docker.com"],
      ["去哪里找Ｄｏｃｋｅｒ中文文档", "docs.docker.com"],
      ["K8s部署文档", "kubernetes.io"],
      ["ＱＧＩＳ开源桌面地图", "qgis.org"],
      ["给我TypeScript教程", "typescriptlang.org"],
      ["开源录屏OBS Studio", "obsproject.com"],
      ["手机投屏开源工具scrcpy", "github.com"],
      ["Leaflet 地图引擎", "leafletjs.com"],
      ["iCalendar 标准", "rfc-editor.org"],
      ["GeoJSON规范", "rfc-editor.org"],
    ] as const) {
      const result = await runResourceDiscoveryAgent(input(query), {
        env: {},
        catalogOnly: true,
      });
      expect(result.items[0]?.domain, query).toBe(host);
      expect(result.steps).toHaveLength(4);
      expect(
        result.items.every(
          (x) => x.receipt?.state === "local" && !x.liveVerified,
        ),
      ).toBe(true);
    }
    const unrelated = await runResourceDiscoveryAgent(
      input("UnknownProduct999 官方文档"),
      { catalogOnly: true },
    );
    expect(unrelated.items).toHaveLength(0);
  });
  it("多轮不把无关记录当作当前检索，内置模式不会使用凭据或调用接口", async () => {
    let requests = 0;
    const result = await runResourceDiscoveryAgent(
      {
        ...input("Docker 官方文档"),
        provider: "openai",
        apiKey: "fixture",
        conversationHistory: [{ role: "user", content: "TypeScript 教程" }],
      },
      {
        catalogOnly: true,
        httpsGet: async () => {
          requests++;
          throw Error();
        },
        httpsPost: async () => {
          requests++;
          throw Error();
        },
      },
    );
    expect(result.items[0]?.domain).toBe("docs.docker.com");
    expect(result.aiSynthesis.available).toBe(false);
    expect(JSON.stringify(result)).not.toContain("fixture");
    expect(requests).toBe(0);
  });
});
