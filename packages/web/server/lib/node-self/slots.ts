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

  const reserve = (readFree: () => Promise<{ total: number; free: number }>) => {
    const run = queue.then(async (): Promise<SlotReservation> => {
      const slots = await readFree();
      if (slots.free <= 0) throw new NoFreeSlotError(slots.total);
      const reservation: Held = { at: now(), sessionId: null };
      held.add(reservation);
      return {
        bind: (sessionId) => { reservation.sessionId = sessionId; },
        release: () => { held.delete(reservation); },
      };
    });
    queue = run.catch(() => undefined);
    return run;
  };

  return { reserve, outstanding };
}

export type SlotReservations = ReturnType<typeof createSlotReservations>;
