import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/browser-control/broker.js';
export type { BrowserControlBrokerOptions, BrowserControlOptions, BrowserControlParameters, BrowserControlRequest, BrowserControlResult } from '../../../contracts/lib/browser-control/broker.js';

type Outcome = { data: API.BrowserControlResult['data'] } | { error: BrowserControlError };
interface Entry { finish(outcome: Outcome): void; timer: NodeJS.Timeout; claimed: boolean; sessionId: string | null; action: string }
const unreachable = binding<(clients: number | undefined) => string>('browserControl.unreachable');
export class BrowserControlError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'BrowserControlError';
  }
}
export const createBrowserControlBroker: typeof API.createBrowserControlBroker = ({
  emitRequest, connectedClientCount, createId, setTimer = setTimeout, clearTimer = clearTimeout,
}) => {
  const pending = new Map<string, Entry>();
  function settle(id: string, outcome: Outcome) {
    const entry = pending.get(id);
    if (!entry) return false;
    pending.delete(id);
    clearTimer(entry.timer);
    entry.finish(outcome);
    return true;
  }
  const fail = (id: string, message: string, status: number) =>
    settle(id, { error: new BrowserControlError(message || 'Browser action failed', status) });
  return {
    get pendingCount() { return pending.size; },
    request(action, parameters = {}, { timeoutMs: wanted = 20000, signal, context } = {}) {
      const requestId = createId?.() ?? `browser-${Date.now()}-${pending.size}`;
      const timeoutMs = Math.min(Math.max(1000, Number(wanted) || 20000), 120000);
      const sessionId = context?.sessionId ?? null;
      const request = { requestId, action, parameters, context: { directory: context?.directory ?? null, sessionId }, timeoutMs };
      if (!emitRequest(request)) return Promise.reject(new BrowserControlError(unreachable(connectedClientCount?.()), 503));
      if (signal?.aborted) return Promise.reject(new BrowserControlError('Browser action was cancelled', 499));
      return new Promise((resolve, reject) => {
        const cancel = () => fail(requestId, 'Browser action was cancelled', 499);
        signal?.addEventListener('abort', cancel, { once: true });
        const timer = setTimer(() => {
          fail(requestId, `The in-app browser did not respond within ${Math.round(timeoutMs / 1000)}s`, 504);
        }, timeoutMs);
        pending.set(requestId, { timer, claimed: false, sessionId, action, finish(outcome) {
          signal?.removeEventListener('abort', cancel);
          if ('error' in outcome) reject(outcome.error);
          else resolve(outcome.data ?? null);
        } });
      });
    },
    matchesView(id, sessionId, action) {
      const entry = pending.get(id);
      return !!entry?.sessionId && entry.sessionId === sessionId && entry.action === action;
    },
    claim(id) {
      const entry = pending.get(id);
      if (!id || !entry || entry.claimed) return false;
      return entry.claimed = true;
    },
    resolve(id, result) {
      if (!id) return false;
      return result?.ok === true ? settle(id, { data: result.data }) : fail(id, result?.error ?? '', 400);
    },
    rejectAll(message) { for (const id of [...pending.keys()]) fail(id, message, 503); },
  };
};
