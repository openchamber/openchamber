import { signal, untracked } from "nsh";

const staged = signal<ReadonlyMap<string, string>>(new Map());

export const stagedReverts = staged;

export function setStagedRevert(sessionId: string, messageId: string | null): void {
  const current = untracked(staged);
  if ((current.get(sessionId) ?? null) === messageId) return;
  const next = new Map(current);
  if (messageId === null) next.delete(sessionId);
  else next.set(sessionId, messageId);
  staged.set(next);
}
