const START_HOLD_MS = 60_000;

export interface PendingStart {
  bind(sessionId: string): void;
  release(): void;
}

interface Held {
  at: number;
  sessionId: string | null;
}

export function createPendingStarts({ now = Date.now, holdMs = START_HOLD_MS }: { now?: () => number; holdMs?: number } = {}) {
  const held = new Set<Held>();

  const outstanding = (busySessionIds: ReadonlySet<string>) => {
    for (const reservation of held) {
      const settled = reservation.sessionId !== null && busySessionIds.has(reservation.sessionId);
      if (settled || now() - reservation.at >= holdMs) held.delete(reservation);
    }
    return held.size;
  };

  const reserve = async (): Promise<PendingStart> => {
    outstanding(new Set());
    const reservation: Held = { at: now(), sessionId: null };
    held.add(reservation);
    return {
      bind: (sessionId) => { reservation.sessionId = sessionId; },
      release: () => { held.delete(reservation); },
    };
  };

  return { reserve, outstanding };
}

export type PendingStarts = ReturnType<typeof createPendingStarts>;
