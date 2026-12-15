import { redirect } from "next/navigation";
import { ShieldCheck, ArrowRight } from "lucide-react";
import { isAdmin } from "@/lib/admin/session";
import { login } from "./actions";
import Link from "next/link";
export const metadata = {
  title: "管理登录",
  robots: { index: false, follow: false },
};
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if(process.env.EMIMAP_DESKTOP==="1")redirect("/console?tab=service");
  if (await isAdmin()) redirect("/admin");
  const { error } = await searchParams;
  const configured = (process.env.ADMIN_PASSWORD?.length ?? 0) >= 16;
  return (
    <div className="workspace-frame">
      <section className="admin-login em-panel">
        <ShieldCheck size={32} />
        <h1>管理登录</h1>
        <p className="em-note">
          登录后可管理新闻索引并查看 OrbitRun 与服务监控。
        </p>
        {!configured && (
          <p className="em-info">
            管理员登录尚未启用。可由部署者在运行环境设置管理员密码。
          </p>
        )}
        <form action={login}>
          <label className="em-label">
            账号
            <input
              name="username"
              className="em-control"
              autoComplete="username"
              maxLength={64}
              required
            />
          </label>
          <label className="em-label">
            密码
            <input
              name="password"
              className="em-control"
              type="password"
              autoComplete="current-password"
              required
              maxLength={1024}
            />
          </label>
          {error && (
            <p className="em-alert" role="alert">
              登录未成功，请检查凭据或稍后重试。
            </p>
          )}
          <button
            className="em-btn em-primary"
            disabled={!configured}
            type="submit"
          >
            登录
            <ArrowRight />
          </button>
        </form>
        <Link href="/console" className="em-link">
          返回项目任务
        </Link>
      </section>
    </div>
  );
}
