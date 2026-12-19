"use client";
import { suggestedSite } from "@/lib/client/site-address";
import { useEffect, useState } from "react";
import { Server } from "lucide-react";

export function DesktopConnection({ changed }: { changed: () => void }) {
  const [origin, setOrigin] = useState("");
  const [current, setCurrent] = useState("");
  const [news, allow] = useState(false);
  const [busy, wait] = useState(false);
  const [message, report] = useState("");
  useEffect(() => {
    let active = true;
    window.emimapDesktop
      ?.connection()
      .then((site) => {
        if (active) {
          setOrigin(suggestedSite(site.url));
          setCurrent(site.url);
          allow(site.news);
        }
      })
      .catch(() => report("无法读取本机连接设置。"));
    return () => {
      active = false;
    };
  }, []);
  async function save(address: string) {
    if (!window.emimapDesktop || busy) return;
    wait(true);
    try {
      const result = await window.emimapDesktop.setConnection(
        address,
        !!address && news,
      );
      report(result.message);
      if (!result.ok) return;
      const saved = await window.emimapDesktop.connection();
      setOrigin(suggestedSite(saved.url));
      setCurrent(saved.url);
      allow(saved.news);
      window.dispatchEvent(new Event("emimapsitechange"));
      changed();
    } catch {
      report("未能保存当前连接，请检查客户端版本。");
    } finally {
      wait(false);
    }
  }
  return (
    <section>
      <h3>
        <Server />
        服务器连接
      </h3>
      <p className="em-note">
        {current ? "当前站点 · " + current : "当前仅使用本机数据。"}
        地址可修改，验证后才连接。手动发布前不会发送测试成绩。
      </p>
      <label className="em-label">
        站点根地址
        <input
          className="em-control"
          type="url"
          maxLength={300}
          value={origin}
          disabled={busy}
          onChange={(e) => setOrigin(e.target.value)}
          placeholder="https://你的站点"
        />
      </label>
      <label className="setting-switch">
        <input
          type="checkbox"
          disabled={busy}
          checked={news}
          onChange={(e) => allow(e.target.checked)}
        />
        同时使用该站点的新闻索引与授权
      </label>
      <p className="em-note">
        启用个人模型或搜索时，只向该站点发送所选国家和日期范围，取回最多 96
        条公开候选，在本机筛选。其他情况会附上新闻 AI
        开关。个人密钥不会转给该站点。
      </p>
      <div className="em-actions">
        <button
          className="em-btn em-primary"
          id="save-server"
          disabled={busy || !origin.trim()}
          onClick={() => void save(origin.trim())}
        >
          {busy ? "正在连接…" : "验证并保存"}
        </button>
        {current && (
          <button
            className="em-btn"
            disabled={busy}
            onClick={() => void save("")}
          >
            断开连接
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="em-note">
          {message}
        </p>
      )}
    </section>
  );
}
