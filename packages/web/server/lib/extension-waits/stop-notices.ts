import { WAITS_STOP_PATH, WAITS_WIRE_VERSION } from '@openchamber/sdk';
import type { JsonValue, WaitContribution } from '@openchamber/sdk';

import type { PublicWait } from './public-wait.js';
import type { StopWaitInput } from './runtime.js';
import type { Wait } from './wait-file.js';

type StopProvider = { waits: WaitContribution[] };
type StopRequestBody = { v: typeof WAITS_WIRE_VERSION; requestId: string; wait: Pick<Wait, 'id' | 'type' | 'args' | 'state'> };

interface StopWaitsHost<Provider extends StopProvider> {
  waitsOf: (sessionID: string) => Wait[];
  load: () => Promise<void>;
  drop: (...waits: Wait[]) => Promise<Wait[]>;
  toPublicWait: (wait: Wait) => PublicWait;
  listProviders: () => Promise<Map<string, Provider>>;
  ask: (guest: Provider, path: string, body: StopRequestBody) => Promise<JsonValue | undefined>;
  createId: () => string;
  warn: (...args: unknown[]) => void;
  requireSession: (rawSessionID: StopWaitInput['sessionID'], action: string) => string;
}

type StopOptions = { notify?: boolean };
type StopWaits = ((rawSessionID: StopWaitInput['sessionID'], waitId?: StopWaitInput['waitId'], options?: StopOptions) => Promise<{ waiting: PublicWait[]; stopped: number }>) & { flush: () => Promise<void> };

const httpError = (message: string, status: number) => Object.assign(new Error(message), { status });
const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export const createStopWaits = <Provider extends StopProvider>({ waitsOf, load, drop, toPublicWait, listProviders, ask, createId, warn, requireSession }: StopWaitsHost<Provider>): StopWaits => {
  const pending = new Set<Promise<void>>();

  const report = (removed: Wait[]) => {
    const extensionWaits = removed.filter((wait): wait is Wait & { guestId: string } => wait.guestId !== null);
    if (extensionWaits.length === 0) return;
    const notice = (async () => {
      let providers: Map<string, Provider>;
      try {
        providers = await listProviders();
      } catch (error) {
        warn('[extension-waits] the extension catalog could not be read, so stopped waits were not reported:', reasonOf(error));
        return;
      }
      await Promise.allSettled(extensionWaits.map(async (wait) => {
        const guest = providers.get(wait.guestId);
        const type = guest?.waits.find((entry) => entry.id === wait.type);
        if (!guest || type?.stop !== true) return;
        try {
          await ask(guest, WAITS_STOP_PATH, {
            v: WAITS_WIRE_VERSION,
            requestId: createId(),
            wait: { id: wait.id, type: wait.type, args: wait.args, state: wait.state ?? null },
          });
        } catch (error) {
          warn(`[extension-waits] ${wait.guestId}/${wait.type} was stopped, but its service could not be told: ${reasonOf(error)}`);
        }
      }));
    })().finally(() => pending.delete(notice));
    pending.add(notice);
  };

  const stop = async (rawSessionID: StopWaitInput['sessionID'], waitId?: StopWaitInput['waitId'], { notify = true }: StopOptions = {}) => {
    const sessionID = requireSession(rawSessionID, 'wait.stop');
    await load();
    const every = waitId === undefined || waitId === null || waitId === '';
    const ending = waitsOf(sessionID).filter((wait) => every || wait.id === waitId);
    if (!every && ending.length === 0) throw httpError(`This session has no wait ${waitId}; wait.list names its waits`, 404);
    let removed: Wait[];
    try {
      removed = await drop(...ending);
    } catch (error) {
      throw httpError(`OpenChamber could not save the stop, so the wait goes on: ${reasonOf(error)}`, 500);
    }
    if (notify) report(removed);
    return { waiting: waitsOf(sessionID).map(toPublicWait), stopped: removed.length };
  };

  const flush = async () => {
    await Promise.allSettled([...pending]);
  };

  return Object.assign(stop, { flush });
};
