import { NodeError } from './lib/nodes/errors.js';

export const nodeTimedOut = () => new NodeError('node_unreachable', 'The machine did not answer in time');
export async function withinDeadline<T>(signal: AbortSignal, work: () => Promise<T>) {
  if (signal.aborted) throw nodeTimedOut();
  const { promise, reject } = Promise.withResolvers<never>();
  const expire = () => reject(nodeTimedOut());
  signal.addEventListener('abort', expire, { once: true });
  try { return await Promise.race([work(), promise]); }
  finally { signal.removeEventListener('abort', expire); }
}
