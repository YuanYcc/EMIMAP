"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  LockKeyhole,
  LockKeyholeOpen,
  Route,
  X,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import type { RoutePlan } from "@/lib/geo/route-io";
import { distanceText } from "@/lib/geo/route-metrics";
import { optimizeRoute } from "@/lib/geo/route-optimizer";
import { RouteSketch } from "./route-sketch";
import styles from "./route-optimizer.module.css";

export default function RouteOptimizer({
  current,
  onApply,
  onClose,
}: {
  current: RoutePlan;
  onApply: (plan: RoutePlan) => void;
  onClose: () => void;
}) {
  const { points, mode, unit } = current;
  const [loop, setLoop] = useState(mode === "loop");
  const [locked, setLocked] = useState<number[]>([]);
  const [keepEnd, setKeepEnd] = useState(mode === "route" && points.length > 3);
  const [original, setOriginal] = useState(false);
  const result = useMemo(
    () =>
      optimizeRoute(points, {
        loop,
        keepEnd,
        locked: loop ? locked : locked.filter((i) => i !== points.length - 1),
      }),
    [points, loop, keepEnd, locked],
  );
  const { order, originalKm, optimizedKm } = result;
  const saved = originalKm - optimizedKm;
  const nextMode = loop ? "loop" : "route";
  const same = saved === 0 && nextMode === mode;
  const distance = (km: number) => distanceText(km, unit) + " " + unit;
  const last = points.length - 1;
  function toggle(index: number) {
    if (index === last && !loop) {
      setKeepEnd(!keepEnd);
    } else {
      setLocked(
        locked.includes(index)
          ? locked.filter((i) => i !== index)
          : [...locked, index],
      );
    }
    setOriginal(false);
  }
  function changeMode(value: boolean) {
    // Keep independent choices for the last visit in a loop and the
    // destination in a one-way trip.
    setLoop(value);
    setOriginal(false);
  }
  return (
    <Dialog
      id="geo-optimizer"
      titleId="geo-optimizer-title"
      className={styles.dialog}
      onClose={onClose}
    >
      <header className={styles.header}>
        <h2 id="geo-optimizer-title">
          <Route size={20} /> 优化行程顺序
        </h2>
        <button
          className="em-icon-btn"
          aria-label="关闭行程优化"
          onClick={onClose}
        >
          <X />
        </button>
      </header>
      <div className={styles.body}>
        <div className={styles.preview}>
          <div className="em-segments" role="group" aria-label="选择行程类型">
            <button aria-pressed={!loop} onClick={() => changeMode(false)}>
              单程
            </button>
            <button aria-pressed={loop} onClick={() => changeMode(true)}>
              返回起点
            </button>
          </div>
          <div className={styles.chart}>
            <RouteSketch
              points={points}
              order={order}
              loop={loop}
              original={original}
            />
            <div
              role="group"
              aria-label="切换路线预览"
              className={styles.switch}
            >
              <button aria-pressed={original} onClick={() => setOriginal(true)}>
                原顺序
              </button>
              <button
                aria-pressed={!original}
                onClick={() => setOriginal(false)}
              >
                建议顺序
              </button>
            </div>
            <span>图中为原编号</span>
          </div>
          <div role="status" className={styles.stats}>
            <div>
              <span>
                原顺序<strong>{distance(originalKm)}</strong>
              </span>
              <ArrowRight size={18} />
              <span>
                最短行程<strong>{distance(optimizedKm)}</strong>
              </span>
            </div>
            <p>
              {saved > 0
                ? `缩短 ${distance(saved)} · ${((saved / originalKm) * 100).toFixed(1)}%`
                : "按当前限制，原顺序已是最短行程"}
            </p>
          </div>
          <p className={styles.note}>
            两种顺序按{loop ? "返回起点" : "单程"}
            计算大圆距离，不含交通、耗时和路况。
            {mode === "base" && "应用后将退出基准对比。"}
          </p>
        </div>
        <section className={styles.stops} aria-labelledby="geo-lock-title">
          <h3 id="geo-lock-title">固定站次</h3>
          <p className={styles.note}>
            起点不变。点击锁图标，保留该地点的原站次。
          </p>
          <div className={styles.labels}>
            <span>原编号 · 地点</span>
            <span>建议站次</span>
          </div>
          <div className={styles.rows}>
            {points.map((point, i) => {
              const fixed =
                !i || (i === last && !loop ? keepEnd : locked.includes(i));
              const to = order.indexOf(i);
              return (
                <button
                  key={i}
                  className={styles.row}
                  aria-label={`固定原站次 ${i + 1} ${point.name} → ${to + 1}`}
                  aria-pressed={fixed}
                  disabled={!i}
                  onClick={() => toggle(i)}
                  title={point.name}
                >
                  <b>{i + 1}</b>
                  <span>{point.name}</span>
                  <span data-moved={to !== i}>
                    {to !== i && <ArrowRight size={13} />}
                    {to + 1}
                  </span>
                  {fixed ? (
                    <LockKeyhole size={16} />
                  ) : (
                    <LockKeyholeOpen size={16} />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>
      <footer className={styles.footer}>
        <div role="region" tabIndex={0} aria-label="建议顺序">
          {order
            .map((i) => points[i]!.name)
            .concat(loop ? [points[0]!.name] : [])
            .join(" → ")}
        </div>
        <button
          className="em-btn em-primary"
          disabled={same}
          onClick={() =>
            onApply({
              ...current,
              points: order.map((i) => points[i]!),
              mode: nextMode,
            })
          }
        >
          <Check />
          应用行程
        </button>
      </footer>
    </Dialog>
  );
}
