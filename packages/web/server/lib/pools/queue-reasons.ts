import { z } from 'zod';
import type { Pool } from './contracts.js';
import type { Blocker } from './queue.js';
import type { PoolPlan } from './store.js';

export const reasonSchema = z.object({
  code: z.enum(['squadPaused', 'agentLimit', 'workerBusy', 'dependsOn', 'lockHeld', 'waits']),
  name: z.string().optional(), count: z.number().optional(), of: z.number().optional(), text: z.string(),
});
type Reason = z.infer<typeof reasonSchema>;

export function queueReason(pool: Pool, blocker: Blocker): Reason {
  switch (blocker.reason) {
    case 'paused': return { code: 'squadPaused', text: 'Squad paused' };
    case 'squad-limit':
    case 'role-limit': {
      const role = blocker.reason === 'role-limit' ? blocker.role : undefined;
      return { code: 'agentLimit', count: blocker.running, of: blocker.limit, name: role,
        text: `${role ? `Role "${role}"` : 'Squad'} limit reached (${blocker.running}/${blocker.limit})` };
    }
    case 'worker':
    case 'dependency': {
      const other = pool.tasks.find(t => t.key === blocker.key);
      const name = other?.title ?? blocker.key;
      if (other?.question || other?.state === 'blocked') {
        return { code: 'waits', name, text: `Waiting for a decision on "${name}"` };
      }
      if (blocker.reason === 'dependency' && blocker.needs) {
        return { code: 'dependsOn', name, text: `Waiting for ${blocker.needs === 'pass' ? 'a pass on' : 'acceptance of'} "${name}"` };
      }
      return { code: blocker.reason === 'worker' ? 'workerBusy' : 'dependsOn', name, text: `Waiting for "${name}" to finish` };
    }
    case 'resource': return { code: 'lockHeld', name: blocker.name, text: `Waiting for "${blocker.name}"` };
  }
}

export function occupiedNames(owner: string, plans: PoolPlan[]) {
  const held = new Map<string, Reason>();
  for (const plan of plans) for (const worker of plan.workers) {
    for (const name of worker.resources) {
      const known = owner === plan.owner && worker.title && plan.title;
      held.set(name, { code: 'lockHeld', name: known ? `${name} · ${worker.title} (${plan.title})` : name,
        text: known ? `"${name}" held by "${worker.title}" in "${plan.title}"` : `Waiting for "${name}"` });
    }
  }
  return held;
}

export function queueText(reasons: Reason[]) {
  return reasons.map(reason => reason.text).join('; ') || 'Ready to start';
}
