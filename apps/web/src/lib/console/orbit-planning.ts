import type { Integration, OrbitWindow } from "./model";
import { isCurrent } from "./orbit-metrics";

type Agent = Integration["agents"][number];
export const periods = ["five_hour", "seven_day"] as const;

export const categories = {
  enough: "额度达标",
  low: "不足或用尽",
  uncertain: "数据不足",
  none: "不适用",
};
export type Category = keyof typeof categories;
export interface QuotaView {
  minimum: number;
  query: string;
  detected: boolean;
  filter: Category | null;
  hours: 6 | 24 | 168;
}
export const defaultView: QuotaView = {
  minimum: 20,
  query: "",
  detected: false,
  filter: null,
  hours: 24,
};

export interface UpcomingReset {
  name: string;
  index: number;
  period: OrbitWindow;
  at: number;
  remaining: number;
}

export function belowMinimum(value: number, minimum: number) {
  return value <= 1 || value < minimum;
}

function categoryFor(agent: Agent, now: number, minimum: number): Category {
  let applicable = false;
  let missing = false;
  for (const period of periods) {
    const reading = agent.windows?.[period];
    if (reading?.state === "not_applicable") continue;
    applicable = true;
    if (!isCurrent(reading, now)) missing = true;
    else if (belowMinimum(reading.remaining, minimum)) return "low";
  }
  return !applicable ? "none" : missing ? "uncertain" : "enough";
}

// Work only with named observations checked by the OrbitRun adapter.
// Legacy single-window values are still displayed but never guessed into a slot.
export function planQuotas(
  agents: readonly Agent[],
  now: number,
  view: QuotaView,
) {
  const counts: Record<Category, number> = {
    enough: 0,
    low: 0,
    uncertain: 0,
    none: 0,
  };
  const query = view.query.trim().toLowerCase();
  const end = now + view.hours * 3600000;
  const resets: UpcomingReset[] = [];
  let visible = 0;
  const rows = agents.map((agent, index) => {
    const category = categoryFor(agent, now, view.minimum);
    const matches =
      (!view.detected || agent.status !== "not_detected") &&
      agent.name.toLowerCase().includes(query);
    if (matches) counts[category]++;
    const show = matches && (!view.filter || view.filter === category);
    if (show) {
      visible++;
      for (const period of periods) {
        const reading = agent.windows?.[period];
        if (!isCurrent(reading, now) || !reading.reset) continue;
        const at = Date.parse(reading.reset);
        if (at <= end)
          resets.push({
            index,
            name: agent.name,
            period,
            at,
            remaining: reading.remaining,
          });
      }
    }
    return { agent, index, visible: show, category };
  });
  resets.sort((a, b) => a.at - b.at);
  return { rows, counts, visible, resets };
}
