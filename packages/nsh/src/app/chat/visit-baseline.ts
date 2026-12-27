import { readVisitBaseline } from "@/sync/session-unread";

export type Visit = { readonly since: number | undefined };

let held: { readonly sessionId: string; readonly visit: Visit } | null = null;

export function holdVisit(sessionId: string, since: number | undefined): void {
  if (held?.sessionId !== sessionId) held = { sessionId, visit: { since } };
}

export function startVisit(sessionId: string): Visit {
  const early = held;
  held = null;
  return early?.sessionId === sessionId ? early.visit : { since: readVisitBaseline(sessionId) };
}
