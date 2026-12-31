import { WAITS_STOP_PATH, WAITS_WIRE_VERSION, type WaitContribution } from '@openchamber/sdk';
import { binding } from '../../native.js';
import type { Wait } from './wait-file.js';
import type { createStopWaits as Create } from '../../../contracts/lib/extension-waits/stop-notices.js';

type Provider = { waits: WaitContribution[] };
type Stop = ReturnType<typeof Create>;
const fields = binding<(wait: Wait, guest: Provider) => Pick<Wait, 'id' | 'type' | 'args' | 'state'> | null>('waits.stopInfo');
const reason = <T>(error: T) => error instanceof Error ? error.message : String(error);
export const createStopWaits: typeof Create = options => {
  const { waitsOf, load, drop, toPublicWait, listProviders, ask, createId, warn, requireSession } = options;
  const pending = new Set<Promise<void>>();
  async function notifyGuests(rows: Wait[]) {
    let guests;
    try { guests = await listProviders(); }
    catch (error) {
      warn('[extension-waits] the extension catalog could not be read, so stopped waits were not reported:', reason(error));
      return;
    }
    await Promise.allSettled(rows.map(async row => {
      if (row.guestId === null) return;
      const guest = guests.get(row.guestId);
      if (!guest) return;
      const wait = fields(row, guest);
      if (!wait) return;
      try { await ask(guest, WAITS_STOP_PATH, { v: WAITS_WIRE_VERSION, requestId: createId(), wait }); }
      catch (error) { warn(`[extension-waits] ${row.guestId}/${row.type} was stopped, but its service could not be told: ${reason(error)}`); }
    }));
  }
  async function stop(...[raw, id, { notify = true } = {}]: Parameters<Stop>) {
    const session = requireSession(raw, 'wait.stop');
    await load();
    const all = id === undefined || id === null || id === '';
    const rows = waitsOf(session).filter(row => all || row.id === id);
    if (!all && !rows.length) throw Object.assign(new Error(`This session has no wait ${id}; wait.list names its waits`), { status: 404 });
    let removed;
    try { removed = await drop(...rows); }
    catch (error) {
      throw Object.assign(new Error(`OpenChamber could not save the stop, so the wait goes on: ${reason(error)}`), { status: 500 });
    }
    if (notify && removed.some(row => row.guestId !== null)) {
      const notice = notifyGuests(removed).finally(() => pending.delete(notice));
      pending.add(notice);
    }
    return { waiting: waitsOf(session).map(toPublicWait), stopped: removed.length };
  }
  return Object.assign(stop, { async flush() { await Promise.allSettled([...pending]); } });
};
