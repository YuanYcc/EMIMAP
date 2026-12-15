import type { Metadata } from "next";
import { canInspectService } from "@/lib/admin/session";
import { ConsoleWorkspace } from "@/components/console/console-workspace";
export const metadata: Metadata = { title: "项目控制台" };
export const dynamic = "force-dynamic";
export default async function ConsolePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const initial = tab === "orbit" || tab === "service" ? tab : "tasks";
  return (
    <ConsoleWorkspace
      key={initial}
      authorized={await canInspectService()}
      initial={initial}
    />
  );
}
