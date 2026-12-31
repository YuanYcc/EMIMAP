import { z } from "zod";
import {
  MAX_ROUTE_POINTS,
  routeModeSchema,
  routePointKey,
  routePointsSchema,
} from "./route";
import type { RoutePlan } from "./route-io";

const zone = z
  .string()
  .min(1)
  .max(80)
  .refine((name) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: name });
      return true;
    } catch {
      return false;
    }
  });

// Incomplete numeric fields are editable drafts, not calendar times. Export
// always revalidates actual times, including any daylight-saving transition.
const minutes = z
  .string()
  .max(40)
  .regex(/^[\d.eE+-]*$/);
const stop = z.object({
  zone: zone.nullable(),
  stay: minutes,
  travel: minutes.nullable(), // outgoing, null means use the estimate
});
export function emptyStop(): z.infer<typeof stop> {
  return { zone: null, stay: "0", travel: null };
}
const timeline = z.object({
  day: z.string().regex(/^(?:\d{4,6}-\d\d-\d\d)?$/),
  clock: z.string().regex(/^(?:\d\d:\d\d)?$/),
  choice: z.number().int().nullable(),
  stops: z.array(stop).min(1).max(MAX_ROUTE_POINTS),
});
export type TripDraft = z.infer<typeof timeline>;

const id = z.string().regex(/^[a-f0-9]{32}$/);
export const tripName = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]+$/u);
export const tripData = z
  .object({
    name: tripName,
    plan: z.object({
      mode: routeModeSchema,
      unit: z.enum(["km", "mi", "nmi"]),
      points: routePointsSchema,
    }),
    timeline: timeline.optional(),
  })
  .refine(
    (value) =>
      !value.timeline ||
      value.plan.points.length === value.timeline.stops.length,
  );
export const savedTrip = tripData.safeExtend({
  id,
  revision: id,
  updatedAt: z.number().int().min(0).max(8640000000000000),
});
export type SavedTrip = z.infer<typeof savedTrip>;

type WorkingTrip = {
  plan: RoutePlan;
  timeline?: TripDraft;
  saved?: SavedTrip;
  review?: string;
};

function onward(keys: string[], index: number, mode: RoutePlan["mode"]) {
  return (
    keys[index + 1] ??
    (mode === "route" || keys.length < 2 ? undefined : keys[0])
  );
}

// Coordinates identify a station, an ordered pair identifies a journey.
// Never copy times by list position or reuse the reverse leg's travel time.
export function changePlan(before: WorkingTrip, plan: RoutePlan): WorkingTrip {
  const { timeline } = before;
  if (!plan.points.length) return { plan };
  const was = before.plan.points.map(routePointKey);
  const now = plan.points.map(routePointKey);
  if (!now.some((key) => was.includes(key))) return { plan };
  if (!timeline) return { ...before, plan };
  const differentOrigin = now[0] !== was[0];
  const stops = now.map((key, i) => {
    const oldIndex = was.indexOf(key);
    const old = timeline.stops[oldIndex];
    if (!old) return emptyStop();
    const to = onward(now, i, plan.mode);
    return {
      zone: old.zone,
      stay: i && to ? old.stay : "0",
      travel:
        to && to === onward(was, oldIndex, before.plan.mode)
          ? old.travel
          : null,
    };
  });
  const changed =
    was.join(";") !== now.join(";") ||
    (before.plan.mode === "loop") !== (plan.mode === "loop");
  const review = differentOrigin
    ? "起点已变。请核对新起点的当地出发时间和各段用时。"
    : changed
      ? "行程已变。新路段使用估算用时，请核对时间轴。"
      : before.review;
  return {
    ...before,
    plan,
    review,
    timeline: {
      ...timeline,
      stops,
      choice: differentOrigin ? null : timeline.choice,
    },
  };
}

export function matchesSaved({ plan, timeline, saved }: WorkingTrip) {
  if (!saved) return false;
  const old = saved.plan;
  return (
    old.mode === plan.mode &&
    old.unit === plan.unit &&
    old.points.length === plan.points.length &&
    old.points.every((point, i) => {
      const current = plan.points[i]!;
      return (
        routePointKey(point) === routePointKey(current) &&
        point.name === current.name &&
        point.country === current.country
      );
    }) &&
    timeline?.day === saved.timeline?.day &&
    timeline?.clock === saved.timeline?.clock &&
    timeline?.choice === saved.timeline?.choice &&
    (!timeline ||
      timeline.stops.every(({ zone, travel, stay }, i) => {
        const other = saved.timeline?.stops[i];
        return (
          other?.zone === zone && other.travel === travel && other.stay === stay
        );
      }))
  );
}
export type TripHistory = { present: WorkingTrip; past: WorkingTrip[] };
export function pushTrip(
  state: TripHistory,
  present: WorkingTrip,
): TripHistory {
  return { present, past: [...state.past.slice(-23), state.present] };
}
