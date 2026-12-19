import { z } from "zod";
import type { CacheAdapter } from "@/lib/cache/store";
import {
  MAX_PACKET,
  PAIR_TTL,
  type PairCommand,
  type PairResponse,
} from "./contract";

const common = {
  id: z.string().regex(/^[0-9a-f]{64}$/),
  actor: z.string().regex(/^[0-9a-f]{32}$/),
};
const packet = z
  .string()
  .min(96)
  .max(MAX_PACKET)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);
export const PairRequest = z.discriminatedUnion("op", [
  z.strictObject({ ...common, op: z.literal("open"), packet }),
  z.strictObject({ ...common, op: z.literal("answer"), packet }),
  z.strictObject({ ...common, op: z.literal("join") }),
  z.strictObject({ ...common, op: z.literal("poll") }),
  z.strictObject({ ...common, op: z.literal("leave") }),
]);

type Room = {
  owner: string;
  guest?: string;
  offer?: string;
  answer?: string;
};

// A room has one writer for each step. A retry by the same guest can only
// retrieve its existing offer or acknowledge the same answer. All conflicting,
// missing and expired invitations have the same public failure response.
export async function exchange(
  db: CacheAdapter,
  input: PairCommand,
): Promise<PairResponse | null> {
  const key = "pair:v1:" + input.id;
  const actor = input.actor;
  const swap = (old: Room | null, next: Room | null) =>
    db.compareExchange(key, old, next, PAIR_TTL);
  if (input.op === "open") {
    const ok = await swap(null, { owner: actor, offer: input.packet });
    return ok ? { state: "waiting" } : null;
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const room = await db.get<Room>(key);
    if (!room) return null;
    switch (input.op) {
      case "join": {
        if (
          actor === room.owner ||
          !room.offer ||
          (room.guest && room.guest !== actor)
        )
          return null;
        if (!room.guest && !(await swap(room, { ...room, guest: actor })))
          continue;
        return { state: "offer", packet: room.offer };
      }
      case "answer": {
        if (room.guest !== actor) return null;
        if (room.answer)
          return room.answer === input.packet ? { state: "ready" } : null;
        if (
          !(await swap(room, {
            owner: room.owner,
            guest: actor,
            answer: input.packet,
          }))
        )
          continue;
        return { state: "ready" };
      }
      case "poll": {
        if (room.owner !== actor) return null;
        return room.answer
          ? { state: "answer", packet: room.answer }
          : { state: room.guest ? "claimed" : "waiting" };
      }
      case "leave": {
        if (actor !== room.owner && actor !== room.guest) return null;
        if (!(await swap(room, null))) continue;
        return { state: "closed" };
      }
    }
  }
  return null;
}
