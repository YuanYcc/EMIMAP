import { useState } from "react";
import { ArrowRight, Newspaper } from "lucide-react";
import type { ComparePlace } from "@/lib/geo/drawing";
import { matchRegion } from "@/lib/geo/regions";
import styles from "./route-planner.module.css";

export function RouteBrief({
  points,
  open,
}: {
  points: ComparePlace[];
  open: (codes: string[]) => void;
}) {
  const regions = new Map<string, string>();
  let missing = 0;
  for (const point of points) {
    const region = matchRegion(point.country);
    if (region) regions.set(region.code, region.name);
    else missing++;
  }
  if (!regions.size) return null;
  // A change in the set of countries resets the preview, never the itinerary.
  const entries = Array.from(regions).sort(([a], [b]) =>
    a.localeCompare(b, "en"),
  );
  return (
    <BriefSelection
      key={entries.map(([code]) => code).join(",")}
      entries={entries}
      missing={missing}
      open={open}
    />
  );
}

function BriefSelection({
  entries,
  missing,
  open,
}: {
  entries: [string, string][];
  missing: number;
  open: (codes: string[]) => void;
}) {
  const [selected, setSelected] = useState(() =>
    entries.slice(0, 5).map(([code]) => code),
  );
  return (
    <details className={styles.brief}>
      <summary>
        <Newspaper size={16} /> 沿途简报
        <span>{entries.length} 个国家或地区</span>
      </summary>
      <p className="muted">
        按站点的国家或地区字段匹配。
        {missing > 0 && `另有 ${missing} 站未识别。`}
        最多选 5
        个。确认后用所选地区替换简报选区，仅向本站提交地区代码和日期范围，不附带坐标或个人模型设置。
      </p>
      <div className={styles.regions}>
        {entries.map(([code, name]) => {
          const active = selected.includes(code);
          return (
            <button
              key={code}
              className="em-btn em-small"
              aria-pressed={active}
              disabled={!active && selected.length >= 5}
              onClick={() =>
                setSelected(
                  active
                    ? selected.filter((id) => id !== code)
                    : [...selected, code],
                )
              }
            >
              {name}
            </button>
          );
        })}
      </div>
      <button
        className="em-btn em-small em-soft"
        disabled={!selected.length}
        onClick={() => open([...selected].sort())}
      >
        查看公开简报 <ArrowRight />
      </button>
    </details>
  );
}
