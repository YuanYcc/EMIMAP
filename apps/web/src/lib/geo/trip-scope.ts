import { createHash } from "node:crypto";

// Server only. Scope browser data without passing the HttpOnly workspace ID
// through the client component boundary. This is a namespace, not a secret.
export function tripScope(clientId: string) {
  return createHash("sha256")
    .update("emimap.local-trips.v1\0" + clientId)
    .digest("hex");
}
