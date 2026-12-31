import type { ComparePlace } from "../geo/drawing";
import { localTime } from "../geo/local-time";

export type City = ComparePlace & { id: string; zone: string };
export const defaultCities = ["shanghai", "tokyo", "london"];
export const quarter = 15 * 60_000;

export function resolveClocks(
  cities: City[],
  ids: unknown,
): City[] | undefined {
  if (!Array.isArray(ids) || ids.length !== 3 || new Set(ids).size !== 3)
    return;
  const chosen = ids.map((id) => cities.find((city) => city.id === id));
  if (chosen.every((city): city is City => !!city)) return chosen;
}

export function readClocks(cities: City[], value: string | null): City[] {
  if (value && value.length < 120) {
    try {
      const chosen = resolveClocks(cities, JSON.parse(value));
      if (chosen) return chosen;
    } catch {
      /* Corrupt preferences should not prevent opening the planner. */
    }
  }
  return resolveClocks(cities, defaultCities)!;
}

export function replaceCity(chosen: City[], index: number, replacement: City) {
  // Picking a city already in view doubles as a shortcut for changing the reference.
  const original = chosen[index];
  if (!original) return chosen;
  return chosen.map((city, i) =>
    i === index ? replacement : city.id === replacement.id ? original : city,
  );
}

// Traverse real instants. Missing and repeated local hours have zero and two
// sets of slots respectively, including on dates with no local midnight.
export function cityDay(at: number, zone: string) {
  const day = localTime(at, zone).day;
  let first = at;
  while (localTime(first - quarter, zone).day === day) first -= quarter;
  const slots: number[] = [];
  for (let t = first; localTime(t, zone).day === day; t += quarter)
    slots.push(t);
  return slots;
}

export function relativeDay(day: string, base: string) {
  const n = Math.round((Date.parse(day) - Date.parse(base)) / 86400000);
  return n === 0
    ? "同日"
    : n === 1
      ? "次日"
      : n === -1
        ? "前日"
        : (n > 0 ? "+" : "") + n + " 天";
}
