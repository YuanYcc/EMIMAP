"use client";

import { useEffect, useState } from "react";
import { Calculator, ChevronDown, Layers3 } from "lucide-react";
import { dateUTC } from "@/lib/client/api";
import {
  agentStates,
  orbitNotes,
  orbitWindows,
  type Integration,
  type OrbitWindow,
  type OrbitReading,
} from "@/lib/console/model";
import {
  balanceAfter,
  currentSample,
  isCurrent,
} from "@/lib/console/orbit-metrics";

type Agent = Integration["agents"][number];
const periods = ["five_hour", "seven_day"] as const;

export function useOrbitClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => {
      if (!document.hidden) setNow(Date.now());
    };
    const timer = window.setInterval(update, 15_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return now;
}

function resetLabel(value: string, now: number) {
  const minutes = Math.ceil((Date.parse(value) - now) / 60_000);
  if (minutes <= 0) return "已过重置时间";
  if (minutes < 60) return minutes + " 分钟后重置";
  if (minutes < 24 * 60)
    return Math.floor(minutes / 60) + " 小时 " + (minutes % 60) + " 分后重置";
  return (
    Math.floor(minutes / 1440) +
    " 天 " +
    Math.floor((minutes % 1440) / 60) +
    " 小时后重置"
  );
}

function percentage(value: number) {
  if (value > 0 && value < 0.01) return "<0.01%";
  return Number(value.toFixed(2)) + "%";
}

function WindowReading({
  label,
  reading,
  now,
}: {
  label: string;
  reading?: OrbitReading;
  now: number;
}) {
  const current = isCurrent(reading, now);
  const available = reading?.state === "known" && reading.remaining != null;
  return (
    <section className="orbit-period" data-current={current} aria-label={label}>
      <div>
        <span>{label}</span>
        {available ? (
          <b>{percentage(reading.remaining!)} 剩余</b>
        ) : (
          <small>
            {reading?.state === "not_applicable" ? "不适用" : "未取得"}
          </small>
        )}
      </div>
      {available && (
        <>
          <progress
            aria-label={label + "剩余额度"}
            max={100}
            value={reading.remaining}
          />
          <small>
            {current ? "采样" : "历史"}{" "}
            <time dateTime={reading.updated}>
              {dateUTC(reading.updated, true)}
            </time>
          </small>
          {reading.reset ? (
            <small>
              <time dateTime={reading.reset}>
                {dateUTC(reading.reset, true)}
              </time>{" "}
              重置
            </small>
          ) : (
            <small>未报告重置时间</small>
          )}
          {reading.reset && current && (
            <span className="orbit-countdown">
              {resetLabel(reading.reset, now)}
            </span>
          )}
        </>
      )}
    </section>
  );
}

const trialLabels = {
  fits: "按手填消耗，各适用周期的余额均足够。",
  exceeds: "至少一个周期的预计消耗超过余额。",
  exhausted: "至少一个周期的余额已用尽。",
  unknown: "缺少近期读数或有效消耗值，暂时无法判断。",
};

function Trial({
  windows,
  now,
}: {
  windows: NonNullable<Agent["windows"]>;
  now: number;
}) {
  const [costs, setCosts] = useState<Record<OrbitWindow, string>>({
    five_hour: "",
    seven_day: "",
  });
  const trial = balanceAfter(windows, costs, now);
  return (
    <details className="orbit-trial">
      <summary>
        <Calculator size={15} />
        额度试算
        <ChevronDown size={15} />
      </summary>
      <p className="em-note">
        按各周期总额度的百分比填写预计消耗。仅在此页面计算，不计入其他预约或后续用量。
      </p>
      <div className="orbit-periods">
        {periods.map((period) => {
          if (windows[period]?.state === "not_applicable") return null;
          const value = trial.remaining[period];
          return (
            <label key={period} className="em-label">
              {orbitWindows[period]}消耗（%）
              <input
                className="em-control"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="any"
                placeholder="0–100"
                value={costs[period]}
                disabled={!isCurrent(windows[period], now)}
                onChange={(e) =>
                  setCosts({ ...costs, [period]: e.target.value })
                }
              />
              <small>
                {!isCurrent(windows[period], now)
                  ? "缺少近期读数"
                  : value == null
                    ? "待填写有效消耗"
                    : value < -1e-9
                      ? "不足 " + percentage(-value)
                      : "预计剩余 " + percentage(Math.max(0, value))}
              </small>
            </label>
          );
        })}
      </div>
      <p
        role="status"
        className={
          trial.result === "exceeds" || trial.result === "exhausted"
            ? "em-alert"
            : "em-info"
        }
      >
        {trialLabels[trial.result]}
      </p>
    </details>
  );
}

function AgentRow({ agent, now }: { agent: Agent; now: number }) {
  const fallback: OrbitReading | undefined =
    agent.remaining != null
      ? {
          state: "known",
          fresh: agent.status === "live" && !!agent.reset,
          remaining: agent.remaining,
          updated: agent.updated,
          reset: agent.reset,
        }
      : undefined;
  const hasNamed =
    !!agent.windows &&
    periods.some((name) => agent.windows?.[name]?.state === "known");
  const current = hasNamed
    ? periods.some((name) => isCurrent(agent.windows?.[name], now))
    : isCurrent(fallback, now);
  const status = agent.status === "live" && !current ? "history" : agent.status;
  const noSubscription = periods.every(
    (name) => agent.windows?.[name]?.state === "not_applicable",
  );
  return (
    <li>
      <div className="orbit-agent-head">
        <strong>{agent.name}</strong>
        {agent.samples > 0 && <small>主窗口 {agent.samples} 个样本</small>}
        <span
          className={
            "em-tag " +
            (status === "live"
              ? "good"
              : status === "history" || status === "unavailable"
                ? "warn"
                : "")
          }
        >
          {noSubscription ? "无订阅周期" : agentStates[status]}
        </span>
      </div>
      {agent.windows && hasNamed ? (
        <>
          <div className="orbit-periods">
            {periods.map((name) => (
              <WindowReading
                key={name}
                label={orbitWindows[name]}
                reading={agent.windows?.[name]}
                now={now}
              />
            ))}
          </div>
          <Trial windows={agent.windows} now={now} />
        </>
      ) : (
        fallback && (
          <WindowReading
            label={agent.primary ? orbitWindows[agent.primary] : "未注明周期"}
            reading={fallback}
            now={now}
          />
        )
      )}
      {!fallback &&
        !hasNamed &&
        agent.updated &&
        currentSample(agent.updated, now) && (
          <small>采样 {dateUTC(agent.updated, true)} · 余额未知</small>
        )}
    </li>
  );
}

export function OrbitReadings({
  data,
  now,
}: {
  data: Integration;
  now: number;
}) {
  const [detected, toggle] = useState(false);
  const agents = data.agents
    .map((agent, index) => ({ agent, index }))
    .filter(({ agent }) => !detected || agent.status !== "not_detected");
  const hasReadings = agents.some(
    ({ agent: a }) =>
      a.remaining != null ||
      periods.some((name) => a.windows?.[name]?.remaining != null),
  );
  const state = data.agentState;
  return (
    <section className="em-panel ops-panel">
      <div className="em-section-title">
        <h2>
          <Layers3 />
          工具与额度 <small>{agents.length} 项</small>
        </h2>
        {!!data.agents.length && (
          <button
            className="em-btn em-small"
            aria-pressed={detected}
            onClick={() => toggle(!detected)}
          >
            仅已检测
          </button>
        )}
      </div>
      {state !== "ready" && (
        <p className="em-alert" role="status">
          {state === "partial"
            ? "部分读数格式异常，已略过异常字段或条目。"
            : "工具接口 · " + orbitNotes[state]}
        </p>
      )}
      {state === "ready" && !hasReadings && (
        <p className="em-info">
          暂无用量样本。OrbitRun 取得提供方读数后，才会显示余额及相应周期。
        </p>
      )}
      {hasReadings && (
        <p className="em-note">
          各周期单独计算。超过 15
          分钟、已经重置或来源标为历史的读数均不参与试算。
        </p>
      )}
      <ul className="orbit-agents">
        {agents.map(({ agent, index }) => (
          <AgentRow key={agent.name + ":" + index} agent={agent} now={now} />
        ))}
      </ul>
      {state === "ready" && !agents.length && (
        <p className="ops-empty">当前没有符合条件的工具。</p>
      )}
    </section>
  );
}
