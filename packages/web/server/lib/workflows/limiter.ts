import { WorkflowAgentStopped } from './agent-session.js';

export const createLimiter = (limit: number) => {
  const targets = new Map<string | null, { active: number; queue: (() => void)[] }>();
  const acquire = (signal: AbortSignal, nodeId: string | null = null) => new Promise<() => void>((resolve, reject) => {
    if (signal.aborted) return reject(new WorkflowAgentStopped());
    const target = targets.get(nodeId) ?? { active: 0, queue: [] };
    targets.set(nodeId, target);
    const grant = () => {
      signal.removeEventListener('abort', cancel);
      target.active += 1;
      resolve(() => {
        target.active -= 1;
        target.queue.shift()?.();
        if (target.active === 0) targets.delete(nodeId);
      });
    };
    const cancel = () => {
      const index = target.queue.indexOf(grant);
      if (index !== -1) target.queue.splice(index, 1);
      reject(new WorkflowAgentStopped());
    };
    if (target.active < limit) return grant();
    target.queue.push(grant);
    signal.addEventListener('abort', cancel, { once: true });
  });
  return { acquire };
};
