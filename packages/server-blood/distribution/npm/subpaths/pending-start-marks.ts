import type { PendingStarts } from './lib/node-self/pending-starts.js';

const known = new WeakSet<PendingStarts>();
export const markPendingStarts = (starts: PendingStarts) => { known.add(starts); };
export const isPendingStarts = <Candidate extends object>(candidate: Candidate | PendingStarts | undefined): candidate is PendingStarts =>
  candidate !== undefined && 'outstanding' in candidate && known.has(candidate);
