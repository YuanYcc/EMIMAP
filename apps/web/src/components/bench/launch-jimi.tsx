"use client";
import { useState } from "react";
import { AppWindow, LoaderCircle } from "lucide-react";

export function LaunchJimi() {
  const [busy, wait] = useState(false);
  const [message, report] = useState("");
  async function open() {
    wait(true);
    report("");
    try {
      const result = await window.emimapDesktop?.openJimi();
      report(
        result?.ok
          ? "已请求打开基米大师。"
          : result?.message || "当前宿主没有提供 Windows 组件。",
      );
    } catch {
      report("未能启动基米大师，请核对安装文件。");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="jimi-launch">
      <button
        className="em-btn em-primary"
        id="launch-jimi"
        disabled={busy}
        onClick={() => void open()}
      >
        {busy ? <LoaderCircle className="animate-spin" /> : <AppWindow />}
        打开基米大师
      </button>
      {message && (
        <p className="em-note" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
