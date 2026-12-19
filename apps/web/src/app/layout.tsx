import type { Metadata } from "next";
import "./globals.css";
import "./interface.css";
import { clientPlatform } from "@/lib/session/platform";
import { AppProviders } from "@/components/providers/app-providers";
import { AppShell } from "@/components/shell/app-shell";
import { CaptureProvider } from "@/components/library/capture";

export const metadata: Metadata = {
  title: {
    default: "EMIMAP · 跨平台工程与硬件工具",
    template: "%s · EMIMAP",
  },
  description:
    "集成全球交互地图与 AI 地理分析、AI 自主资源检索、Windows 硬件测试、基米大师客户端、Andmore 移动检测、常用网址导引与玩机器跨设备连接管理的工程级平台。",
};

// Some browsers report :hover at the top-left of a new document before
// receiving input. Remember only whether a mouse moved before hydration.
const SHELL_INIT_SCRIPT = `
(function() {
  function markMovement(event) {
    if (!event.clientX && !event.clientY) return;
    document.documentElement.dataset.mouseMoved = 'true';
    window.removeEventListener('mousemove', markMovement, true);
  }
  window.addEventListener('mousemove', markMovement, { passive: true, capture: true });
  try {
    var saved = localStorage.getItem('omnikit.theme');
    var mode = (saved === 'light' || saved === 'dark') ? saved : 'light';
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(mode);
  } catch (e) {
    document.documentElement.classList.add('light');
  }
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const platform = await clientPlatform();
  return (
    <html lang="zh-CN" className="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SHELL_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <AppProviders platform={platform}>
          <CaptureProvider>
            <AppShell>{children}</AppShell>
          </CaptureProvider>
        </AppProviders>
      </body>
    </html>
  );
}
