"use client";

import { useState } from "react";
import { Repeat2, Square } from "lucide-react";
import {
  chronological,
  delta,
  environmentMatch,
  statsFor,
} from "@/lib/bench/history";
import { number } from "@/lib/bench/measure";
import { metricLabels } from "@/lib/bench/labels";
import { dateUTC } from "@/lib/client/api";
import type { BenchmarkResult, Metric } from "@/lib/bench/protocol";
import { suites } from "./suites";
import "./series.css";

const matchNotes = {
  consistent: "已记录的环境字段一致，仍需考虑负载、温度和供电状态。",
  different: "记录的设备或浏览器环境有差异，不能据此判断单一因素的影响。",
  missing: "部分记录缺少环境信息，无法核对测试条件。",
};
export function compareNote(rows: BenchmarkResult[]) {
  return matchNotes[environmentMatch(rows)];
}
export function offsetLabel(value: number, baseline: number) {
  const change = delta(value, baseline);
  if (change === undefined) return "无法计算差异";
  if (change === 0) return "相同（0%）";
  const magnitude = Math.abs(change);
  return (
    (change > 0 ? "高 " : "低 ") +
    (magnitude < 0.05 ? "不足 0.1" : number.format(magnitude)) +
    "%"
  );
}

export function SeriesReport({
  rows,
  reference = [],
}: {
  rows: BenchmarkResult[];
  reference?: BenchmarkResult[];
}) {
  const stats = statsFor(rows);
  const first = rows[0];
  if (!stats || !first) return null;
  const suite = metricLabels[first.metric];
  const series = chronological(rows);
  const related = reference.filter((r) => r.metric === first.metric);
  const baseline = statsFor(related);
  return (
    <section className="bench-report" aria-label={suite.label + "统计"}>
      <div className="bench-stat-row">
        <h3>
          {suite.label} · {stats.count} 次
        </h3>
        <span>{suite.unit}</span>
      </div>
      {series.length >= 2 && (
        <div
          className="bench-plot"
          role="img"
          aria-label={
            "从早到晚的 " +
            stats.count +
            " 次测试，虚线为中位数。" +
            series.map((r) => number.format(r.value)).join("、")
          }
        >
          {series.map((r, i) => (
            <span
              key={r.id}
              title={
                "第 " +
                (i + 1) +
                " 次 · " +
                dateUTC(r.at) +
                " · " +
                number.format(r.value) +
                " " +
                suite.unit
              }
              style={{ height: (r.value / stats.max) * 100 + "%" }}
            />
          ))}
          <i style={{ bottom: (stats.median / stats.max) * 100 + "%" }} />
        </div>
      )}
      <dl>
        <div>
          <dt>中位数</dt>
          <dd>{number.format(stats.median)}</dd>
        </div>
        <div>
          <dt>最低</dt>
          <dd>{number.format(stats.min)}</dd>
        </div>
        <div>
          <dt>最高</dt>
          <dd>{number.format(stats.max)}</dd>
        </div>
        <div>
          <dt>变异系数</dt>
          <dd>
            {stats.cv === undefined ? "需 3 次" : number.format(stats.cv) + "%"}
          </dd>
        </div>
      </dl>
      {baseline ? (
        <div className="bench-reference">
          <span>
            对照组 · {baseline.count} 次 · 中位数{" "}
            {number.format(baseline.median)} {suite.unit}
          </span>
          <strong>
            本机中位数比对照组{offsetLabel(stats.median, baseline.median)}
          </strong>
        </div>
      ) : (
        !!reference.length && <p>对照文件中没有相同项目。</p>
      )}
      {(series.length > 1 || baseline) && (
        <p>
          {series.length > 1 && "从早到晚排列，虚线为中位数。"}
          {compareNote([...rows, ...related])}
        </p>
      )}
    </section>
  );
}
export type SeriesRun = {
  planned: number;
  rows: BenchmarkResult[];
  status: "running" | "done" | "stopped" | "failed";
};
export function RepeatPanel({
  busy,
  series,
  start,
  stop,
}: {
  busy: boolean;
  series?: SeriesRun;
  start: (metric: Metric, count: number) => void;
  stop: () => void;
}) {
  const [metric, choose] = useState<Metric>("cpu");
  const [count, repeats] = useState(3);
  const running = series?.status === "running";
  return (
    <details className="bench-repeat">
      <summary>
        <Repeat2 size={16} />
        多轮复测与稳定性
      </summary>
      <div className="bench-series-body">
        <p className="em-note">
          每次运行相同的测试项目，间隔半秒。每次有效成绩单独记入历史。切到后台会停止，设备发热时请暂停。
        </p>
        <div className="bench-repeat-form">
          <select
            aria-label="复测项目"
            className="em-control"
            disabled={busy}
            value={metric}
            onChange={(e) => choose(e.target.value as Metric)}
          >
            {suites.map((s) => (
              <option value={s.id} key={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            aria-label="复测次数"
            className="em-control"
            disabled={busy}
            value={count}
            onChange={(e) => repeats(Number(e.target.value))}
          >
            <option value="3">3 次</option>
            <option value="5">5 次</option>
          </select>
          {running ? (
            <button className="em-btn em-small em-danger" onClick={stop}>
              <Square />
              停止复测
            </button>
          ) : (
            <button
              className="em-btn em-small em-primary"
              disabled={busy}
              onClick={() => start(metric, count)}
            >
              开始复测
            </button>
          )}
        </div>
        {series && (
          <div className="bench-series-result">
            <p role="status">
              {
                {
                  running: "复测进行中",
                  stopped: "已停止复测",
                  failed: "复测中断",
                  done: "复测完成",
                }[series.status]
              }{" "}
              · {series.rows.length} / {series.planned} 次完成
            </p>
            <SeriesReport rows={series.rows} />
          </div>
        )}
        <p className="em-note">
          变异系数为样本标准差除以均值，越小表示本组成绩越集中。统计不排除偏离较大的实测值。
        </p>
      </div>
    </details>
  );
}
