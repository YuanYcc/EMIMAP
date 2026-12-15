import type { Metadata } from "next";
import { ConnectionWorkspace } from "@/components/bench/connection-workspace";
export const metadata: Metadata = {
  title: "玩机器",
  description: "排查 USB 连接、文件传输和投屏问题。",
};
export default function DeviceLink() {
  return <ConnectionWorkspace />;
}
