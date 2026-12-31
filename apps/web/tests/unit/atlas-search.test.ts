import { describe, it, expect } from "vitest";
import { cities, cityItinerary } from "@/lib/home/cities";
import { atlasHits } from "@/lib/home/atlas-search";
import { MAX_ROUTE_POINTS } from "@/lib/geo/route";

describe("首页地图搜索", () => {
  it("中英文城市、国家和坐标保持不同的入口", () => {
    expect(atlasHits("Sao Paulo", cities)[0]).toMatchObject({
      exact: true,
      href: "/map?place=saopaulo",
    });
    expect(atlasHits("东", cities)[0]).toMatchObject({
      exact: false,
      href: "/map?place=tokyo",
    });
    expect(atlasHits("jp", cities)[0]).toMatchObject({
      exact: true,
      href: "/map?countries=JP",
    });
    expect(atlasHits("上海、旧金山、西雅图", cities)[0]).toMatchObject({
      exact: true,
      href: "/map?panel=route&cities=shanghai,sanfrancisco,seattle",
    });
    expect(atlasHits("31.2304, 121.4737", cities)).toEqual([]);
    expect(atlasHits("中国、日本", cities)).toEqual([]);
  });
  it("完整保留十二站英文路线的回程", () => {
    const query =
      "San Francisco, Hong Kong, Singapore, Frankfurt, São Paulo, Bengaluru, Reykjavik, Shanghai, Shenzhen, Tokyo, Kyoto, Seoul, San Francisco";
    const hit = atlasHits(query, cities)[0];
    expect(hit?.detail).toBe("闭合行程");
    expect(cityItinerary(hit?.href.split("cities=")[1])?.points).toHaveLength(
      12,
    );
  });
  it("允许起点回环，校验所有其他站次和长度", () => {
    const hit = atlasHits("上海 -> ToKyO、New York，上海", cities)[0];
    expect(hit).toMatchObject({
      exact: true,
      kind: "route",
      href: "/map?panel=route&cities=shanghai,tokyo,newyork,shanghai",
    });
    const trip = cityItinerary(hit?.href.split("cities=")[1]);
    expect(trip?.mode).toBe("loop");
    expect(trip?.points.map((p) => p.name)).toEqual(["上海", "东京", "纽约"]);
    const ids = cities.slice(0, MAX_ROUTE_POINTS).map((c) => c.id);
    expect(cityItinerary(ids.join(","))?.points).toHaveLength(MAX_ROUTE_POINTS);
    expect(
      cityItinerary([...ids, cities[MAX_ROUTE_POINTS]!.id].join(",")),
    ).toBeUndefined();
  });
  it("拒绝部分匹配、空站和中途重复，不向结果插入原始文本", () => {
    for (const q of [
      "北京,unknown,上海",
      "Tokyo,Tokyo",
      "东京,,上海",
      "上海→伦敦→上海→北京",
      "上海 > https://example.org/",
      "上海→东",
    ])
      expect(atlasHits(q, cities)).toEqual([]);
  });
});
