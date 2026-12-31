import { binding } from '../../native.js';
import { WorkflowAgentStopped } from '../../workflow-stopped.js';
import type * as API from '../../../contracts/lib/workflows/limiter.js';

type Targets = Map<string | null, { active: number; queue: (() => void)[] }>;
type Ticket = { signal: AbortSignal; resolve: (release: () => void) => void; cancel: () => void };
const schedule = binding<(targets: Targets, node: string | null, ticket: Ticket,
  limit: number, options: AddEventListenerOptions) => void>('spaces.limit');
export const createLimiter: typeof API.createLimiter = limit => {
  const targets: Targets = new Map();
  return {
    acquire: (signal, nodeId = null) => new Promise<() => void>((resolve, reject) => {
      const cancel = () => reject(new WorkflowAgentStopped());
      if (signal.aborted) return cancel();
      schedule(targets, nodeId, { signal, resolve, cancel }, limit, { once: true });
    }),
  };
};
