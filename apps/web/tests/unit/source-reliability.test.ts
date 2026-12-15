import { beforeAll, expect, it } from "vitest";
import { SafeHttpUrlSchema } from "@omnikit/shared";
import { isVerifiedOfficialUrl,runResourceDiscoveryAgent } from "@/lib/discover/agent";
import { importCustomSites,listHubSites } from "@/lib/hub/service";

beforeAll(()=>{process.env.DATABASE_URL="memory://";process.env.REDIS_URL=""});
it("托管平台中只有目录标注的具体项目属于官方来源",()=>{
  expect(isVerifiedOfficialUrl("https://github.com/Genymobile/scrcpy/").isOfficialDomain).toBe(true);
  expect(isVerifiedOfficialUrl("https://github.com/other/scrcpy").isOfficialDomain).toBe(false);
  expect(isVerifiedOfficialUrl("https://www.npmjs.com/package/scrcpy").isOfficialDomain).toBe(false);
  expect(isVerifiedOfficialUrl("https://github.com.other.org/Genymobile/scrcpy").isOfficialDomain).toBe(false);
  expect(()=>isVerifiedOfficialUrl("http://github.com/Genymobile/scrcpy")).toThrow();
});
it("无结果时不补入不相关的目录，在线仓库不能自定跳转域名",async()=>{
  const input = {query:"nonexistentresource0009",category:"open_source" as const,officialOnly:false,conversationHistory:[]};
  const empty=await runResourceDiscoveryAgent(input,{catalogOnly:true, env:{}});
  expect(empty.items).toEqual([]);
  const response=await runResourceDiscoveryAgent(input,{env:{},httpsGet:async()=>({
    status:200,contentType:"application/json",
    body:JSON.stringify({items:[{html_url:"https://other.example.com",full_name:"community/nonexistentresource0009",license:null}]})
  })});
  expect(response.items).toHaveLength(1);
  expect(response.items[0]).toMatchObject({url:"https://github.com/community/nonexistentresource0009",isOfficial:false});
  expect(response.items[0]?.licenseOrPricing).toContain("未识别");
});
it("导入前检查凭据、编码长度和区分大小写的路径，拒绝坏记录时整批不写入",async()=>{
  expect(SafeHttpUrlSchema.safeParse("https://user:pass@example.com").success).toBe(false);
  expect(SafeHttpUrlSchema.safeParse("https://example.com/"+"书".repeat(90)).success).toBe(false);
  const entry = {name:"One",url:"https://example.org/ABC",category:"custom" as const,description:"Test only",tags:[]};
  const key="wk_atomic_import";
  await expect(importCustomSites(key,[entry,{...entry,url:"javascript:bad"}])).rejects.toThrow();
  expect((await listHubSites({clientId:key})).stats.customCount).toBe(0);
  const result=await importCustomSites(key,[entry,{...entry,url:"https://example.org/abc"}]);
  expect(result.importedCount).toBe(2);
},30000);
