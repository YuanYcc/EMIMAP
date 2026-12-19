// No media, file data, keys or filenames cross the HTTP signaling boundary.
export const PAIR_TTL = 120;
export const MAX_PACKET = 24 * 1024;
export const PAIR_API = "/api/device/pair";
export type PairCommand =
  | { op: "open" | "answer"; id: string; actor: string; packet: string }
  | { op: "join" | "poll" | "leave"; id: string; actor: string };
export type PairResponse =
  | { state: "waiting" | "claimed" | "ready" | "closed" }
  | { state: "offer" | "answer"; packet: string };
