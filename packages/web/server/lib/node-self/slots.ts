const SLOT_HOLD_MS = 60_000;

class NoFreeSlotError extends Error {
  readonly code = 'no_free_slot';
  readonly statusCode = 409;

  constructor(total: number) {
    super(`All ${total} agent slots of this machine are taken`);
    this.name = 'NoFreeSlotError';
  }
}

export interface SlotReservation {
  bind(sessionId: string): void;
  release(): void;
}

interface Held {
  at: number;
  sessionId: string | null;
  claim?: string;
}

export function createSlotReservations({ now = Date.now, holdMs = SLOT_HOLD_MS }: { now?: () => number; holdMs?: number } = {}) {
  const held = new Set<Held>();
  let queue: Promise<unknown> = Promise.resolve();

  const outstanding = (busySessionIds: ReadonlySet<string>) => {
    for (const reservation of held) {
      const settled = reservation.sessionId !== null && busySessionIds.has(reservation.sessionId);
      if (settled || now() - reservation.at >= holdMs) held.delete(reservation);
    }
    return held.size;
  };

  const reserve = (readFree: () => Promise<{ total: number; free: number }>, claim?: string) => {
    const run = queue.then(async (): Promise<SlotReservation> => {
      const slots = await readFree();
      let reservation = claim ? [...held].find((entry) => entry.claim === claim) : undefined;
      if (!reservation) {
        if (slots.free <= 0) throw new NoFreeSlotError(slots.total);
        reservation = { at: now(), sessionId: null };
        if (claim) reservation.claim = claim;
        held.add(reservation);
      }
      const active = reservation;
      return {
        bind: (sessionId) => { active.sessionId = sessionId; },
        release: () => { held.delete(active); },
      };
    });
    queue = run.catch(() => undefined);
    return run;
  };

  const release = (claim: string) => {
    for (const reservation of held) if (reservation.claim === claim) held.delete(reservation);
  };

  return { reserve, outstanding, release };
}

export type SlotReservations = ReturnType<typeof createSlotReservations>;
