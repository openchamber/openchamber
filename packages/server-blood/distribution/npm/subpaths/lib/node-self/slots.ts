import { binding } from '../../native.js';
import type { SlotReservation, SlotReservations } from '../../../contracts/lib/node-self/slots.js';

class NoFreeSlotError extends Error {
  readonly code = 'no_free_slot';
  readonly statusCode = 409;
  constructor(total: number) {
    super(`All ${total} agent slots of this machine are taken`);
    this.name = 'NoFreeSlotError';
  }
}

const slots = binding<(options: {
  clock(): number; holdMs: number; unavailable(total: number): never;
}) => {
  allocate(capacity: { total: number; free: number }): SlotReservation;
  outstanding: SlotReservations['outstanding'];
}>('spaces.slots');

export function createSlotReservations({ now = Date.now, holdMs = 60_000 } = {}): SlotReservations {
  const { allocate, outstanding } = slots({
    clock: now, holdMs, unavailable(total) { throw new NoFreeSlotError(total); },
  });
  let tail: Promise<unknown> = Promise.resolve();
  const reserve: SlotReservations['reserve'] = readFree => {
    const result = tail.then(async () => allocate(await readFree()));
    tail = result.catch(() => undefined);
    return result;
  };
  return { reserve, outstanding };
}
