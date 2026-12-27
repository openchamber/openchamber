import type { Status } from "openchamber-native";

export const OPENCODE_START_MS = 30_000;

export function ownServerFailed(current: Pick<Status, "state" | "error">, opencodeMayStart: boolean): boolean {
  if (current.state === "error") return true;
  const waiting = current.state === "down" || (current.state === "connecting" && Boolean(current.error));
  return waiting && (!opencodeMayStart || /\b401\b/.test(current.error));
}
