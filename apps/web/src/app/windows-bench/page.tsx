import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isHandheld } from "@omnikit/shared";
import { clientPlatform } from "@/lib/session/platform";
import { getNodes } from "@/lib/bench/nodes";
import { BenchWorkspace } from "@/components/bench/bench-workspace";

export const metadata: Metadata = {
  title: "电脑检测与跑分",
  description: "设备配置、实际性能、历史对比和节点延迟。",
};
export const dynamic = "force-dynamic";

export default async function WindowsBenchPage() {
  if (isHandheld(await clientPlatform())) redirect("/andmore");
  return <BenchWorkspace nodes={getNodes()} />;
}
