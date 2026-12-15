import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { isAdmin } from "@/lib/admin/session";
import { ConsoleWorkspace } from "@/components/console/console-workspace";
import { logout } from "../login/actions";

export const metadata: Metadata = {
  title: "管理员面板",
  robots: { index: false, follow: false },
};
export default async function AdminPage() {
  if(process.env.EMIMAP_DESKTOP==="1")redirect("/console?tab=service");
  if (!(await isAdmin())) redirect("/login");
  return (
    <ConsoleWorkspace
      authorized
      initial="service"
      adminActions={
        <form action={logout}>
          <button className="em-btn" type="submit">
            <LogOut />
            退出登录
          </button>
        </form>
      }
    />
  );
}
