"use client";
import { useRef, useState, type ChangeEvent } from "react";
import { ArrowDownToLine, History, Trash2, FileUp, X } from "lucide-react";
import { dateUTC, downloadText } from "@/lib/client/api";
import { CaptureButton } from "@/components/library/capture";
import { number } from "@/lib/bench/measure";
import type { BenchmarkResult } from "@/lib/bench/protocol";
import {
  historyJson,
  parseReference,
  REFERENCE_BYTES,
  HistoryError,
} from "@/lib/bench/history";
import { SeriesReport, compareNote, offsetLabel } from "./series";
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
  const [includeDevice, exportDevice] = useState(false);
  const [reference, view] = useState<BenchmarkResult[]>([]);
  const [problem, warn] = useState("");
  const [loading, read] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const shown = metric ? history.filter((i) => i.metric === metric) : history;
  const [first, second] = compare.map((id) =>
    history.find((row) => row.id === id),
  );
  async function loadReference(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    read(true);
    warn("");
    try {
      if (file.size > REFERENCE_BYTES)
        throw new HistoryError("对照文件不能超过 256 KiB。");
      const rows = parseReference(await file.text());
      const overlap = rows.find((r) =>
        history.some((h) => h.metric === r.metric),
      );
      if (!overlap)
        throw new HistoryError("对照文件与本机历史没有相同的测试项目。");
      view(rows);
      if (!metric || !rows.some((r) => r.metric === metric))
        filter(overlap.metric);
      choose([]);
    } catch (error) {
      warn(
        error instanceof HistoryError
          ? error.message
          : "无法读取对照文件，请检查文件后重试。",
      );
    } finally {
      read(false);
    }
  }
  return (
    <section
      aria-labelledby="history-title"
      className="em-panel bench-section bench-history-panel"
    >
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
                historyJson(history, includeDevice),
                "application/json",
              )
            }
          >
            <ArrowDownToLine />
          </button>
          <button
            className="em-icon-btn"
            disabled={(!history.length && !notice) || busy || loading}
            title="清空测试记录"
            aria-label="清空测试记录"
            onClick={() => confirm(true)}
          >
            <Trash2 />
          </button>
        </div>
      </div>
      <p className="em-note">
        最近 40
        条保存在本机。勾选同一项目的两次结果进行比较，选择项目可查看趋势。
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
              view([]);
              exportDevice(false);
              warn("");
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
          <div className="bench-transfer">
            <label>
              <input
                type="checkbox"
                checked={includeDevice}
                onChange={(e) => exportDevice(e.target.checked)}
              />
              导出时包含设备与浏览器信息
            </label>
            <input
              hidden
              type="file"
              id="bench-reference"
              ref={input}
              accept=".json,application/json"
              onChange={loadReference}
            />
            <button
              type="button"
              className="em-btn em-small"
              disabled={busy || loading}
              onClick={() => input.current?.click()}
            >
              <FileUp />
              {reference.length ? "更换对照文件" : "载入对照文件"}
            </button>
          </div>
          {includeDevice && (
            <p className="em-note">
              导出的全部本机记录会附带系统、浏览器、线程数、内存和可用的图形渲染器信息。分享前请核对。
            </p>
          )}
          {problem && (
            <p className="em-alert" role="alert">
              {problem}
              {!!reference.length && "仍显示上一份对照。"}
            </p>
          )}
          {!!reference.length && (
            <div className="bench-transfer-note em-info">
              已载入 {reference.length} 条外部记录，仅在本页对照，不写入成绩。
              <button
                aria-label="移除对照文件"
                className="em-icon-btn"
                onClick={() => {
                  view([]);
                  warn("");
                }}
              >
                <X />
              </button>
            </div>
          )}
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
          {metric && shown.length > 0 && (
            <SeriesReport rows={shown} reference={reference} />
          )}
          {metric && shown.length === 0 && (
            <p className="bench-blank">本机暂无该项目的记录。</p>
          )}
          {first && second && (
            <p className="em-info" role="status">
              {first.metric !== second.metric
                ? "请选择同一测试项目。"
                : "第二次选择比第一次" +
                  offsetLabel(second.value, first.value) +
                  "。" +
                  compareNote([first, second])}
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
                    {compare.includes(row.id) && (
                      <b className="em-tag blue">
                        {compare.indexOf(row.id) === 0 ? "基准" : "对比"}
                      </b>
                    )}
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
