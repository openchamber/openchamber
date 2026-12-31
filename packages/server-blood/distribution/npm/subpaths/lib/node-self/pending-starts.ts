import { binding } from '../../native.js';
import { markPendingStarts } from '../../pending-start-marks.js';

export interface PendingStart {
  bind(sessionId: string): void;
  release(): void;
}
export interface PendingStarts {
  reserve(): Promise<PendingStart>;
  outstanding(busy: ReadonlySet<string>): number;
}
const starts = binding<(options: { clock(): number; holdMs: number }) => {
  reserve(): PendingStart; outstanding: PendingStarts['outstanding'];
}>('spaces.pendingStarts');
export function createPendingStarts({ now = Date.now, holdMs = 60000 } = {}): PendingStarts {
  const { reserve, outstanding } = starts({ clock: now, holdMs });
  const pending: PendingStarts = { reserve: async () => reserve(), outstanding };
  markPendingStarts(pending);
  return pending;
}
