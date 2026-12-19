import { signal, untracked } from "nsh";

const pending = signal<ReadonlySet<string>>(new Set());

export const isFirstSendPending = (sessionId: string): boolean => pending().has(sessionId);

export function holdFirstSend(sessionId: string): () => void {
  pending.set(new Set(untracked(pending)).add(sessionId));
  return () => {
    const next = new Set(untracked(pending));
    if (next.delete(sessionId)) pending.set(next);
  };
}
