"use client";
import { useState } from "react";
import { ArrowDownToLine, History, Trash2 } from "lucide-react";
import { dateUTC, downloadText } from "@/lib/client/api";
import { CaptureButton } from "@/components/library/capture";
import { number } from "@/lib/bench/measure";
import type { BenchmarkResult } from "@/lib/bench/protocol";
import { suites } from "./suites";

export function HistoryPanel({
  history,
  clear,
  notice,
  busy,
}: {
  history: BenchmarkResult[];
  clear: () => void;
  notice: string;
  busy: boolean;
}) {
  const [compare, choose] = useState<string[]>([]);
  const [metric, filter] = useState("");
  const [remove, confirm] = useState(false);
  const shown = metric ? history.filter((i) => i.metric === metric) : history;
  const [first, second] = compare.map((id) =>
    history.find((row) => row.id === id),
  );
  const diff = first && second ? (second.value / first.value - 1) * 100 : 0;
  return (
    <section aria-labelledby="history-title" className="em-panel bench-section">
      <div className="em-section-title">
        <h2 id="history-title">
          <History />
          测试历史与对比
        </h2>
        <div className="em-actions">
          {!!shown.length && (
            <CaptureButton
              icon
              label="将筛选的跑分存入资料库"
              draft={{
                title:
                  (suites.find((s) => s.id === metric)?.label ?? "浏览器跑分") +
                  " · " +
                  shown.length +
                  " 条记录",
                source: {
                  kind: "benchmark",
                  results: shown.map(({ metric, value, durationMs, at }) => ({
                    metric,
                    value,
                    durationMs,
                    at,
                  })),
                },
              }}
            />
          )}
          <button
            className="em-icon-btn"
            disabled={!history.length || busy}
            title="导出测试记录"
            aria-label="导出测试记录"
            onClick={() =>
              downloadText(
                "EMIMAP-results.json",
                JSON.stringify(history, null, 2),
                "application/json",
              )
            }
          >
            <ArrowDownToLine />
          </button>
          <button
            className="em-icon-btn"
            disabled={!history.length || busy}
            title="清空测试记录"
            aria-label="清空测试记录"
            onClick={() => confirm(true)}
          >
            <Trash2 />
          </button>
        </div>
      </div>
      <p className="em-note">
        最近 40 条仅存本机。勾选同一项目的两次结果进行比较。
      </p>
      {notice && (
        <p role="status" className="em-alert">
          {notice}
        </p>
      )}
      {remove && (
        <div className="em-actions">
          <span className="em-note">
            清空本机历史？已发布的榜单成绩会保留。
          </span>
          <button className="em-btn" onClick={() => confirm(false)}>
            取消
          </button>
          <button
            className="em-btn em-danger"
            disabled={busy}
            onClick={() => {
              choose([]);
              filter("");
              clear();
              confirm(false);
            }}
          >
            确认清空
          </button>
        </div>
      )}
      {!history.length ? (
        <p className="bench-blank">完成一项测试后，实测数据会出现在这里。</p>
      ) : (
        <>
          <div className="bench-history-filter">
            <select
              aria-label="筛选测试项目"
              className="em-control"
              value={metric}
              onChange={(e) => {
                filter(e.target.value);
                choose([]);
              }}
            >
              <option value="">全部项目</option>
              {suites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <span>{shown.length} 条结果</span>
          </div>
          {first && second && (
            <p className="em-info" role="status">
              {first.metric !== second.metric
                ? "请选择同一测试项目。"
                : "第二次选择比第一次" +
                  (diff >= 0 ? "高 " : "低 ") +
                  number.format(Math.abs(diff)) +
                  "%"}
            </p>
          )}
          <div className="bench-list bench-history">
            {shown.map((row) => {
              const suite = suites.find((s) => s.id === row.metric)!;
              return (
                <label key={row.id} data-own={compare.includes(row.id)}>
                  <input
                    type="checkbox"
                    checked={compare.includes(row.id)}
                    onChange={() =>
                      choose((ids) =>
                        ids.includes(row.id)
                          ? ids.filter((id) => row.id !== id)
                          : [...ids.slice(-1), row.id],
                      )
                    }
                  />
                  <span>
                    {suite.label}
                    <small>
                      {dateUTC(row.at, true)}{" "}
                      {row.environment &&
                        "· " +
                          row.environment.os +
                          " · " +
                          row.environment.browser +
                          " · " +
                          (row.environment.cores || "未知") +
                          " 线程"}
                    </small>
                  </span>
                  <strong>
                    {number.format(row.value)} {suite.unit}
                  </strong>
                </label>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
