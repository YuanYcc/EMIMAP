import { expect, it } from "vitest";
import { suggestedSite } from "@/lib/client/site-address";

it("只有未配置的客户端预填默认域名，保留自建站点与端口", () => {
  expect(suggestedSite("")).toBe("https://agentmapqa.xyz");
  const custom = "https://map.example.org:8443";
  expect(suggestedSite(custom)).toBe(custom);
});
