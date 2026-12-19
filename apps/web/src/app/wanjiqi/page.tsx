import type { Metadata } from "next";
import { ConnectionWorkspace } from "@/components/bench/connection-workspace";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "玩机器",
  description: "在可信网络内配对直传文件，排查 USB 连接和投屏问题。",
};
export default function DeviceLink() {
  return <ConnectionWorkspace pairing={process.env.DEVICE_PAIRING !== "0"} />;
}
