import { binding } from './native.js';
import type * as API from '../contracts/lib/pools/queue.js';

export const resourcesFor: typeof API.resourcesFor = binding<typeof API.resourcesFor>('pools.resources');
export const dependenciesFor: typeof API.dependenciesFor = binding<typeof API.dependenciesFor>('pools.dependencies');
export const dependencyMet: typeof API.dependencyMet = binding<typeof API.dependencyMet>('pools.met');
export const heldResources: typeof API.heldResources = binding<typeof API.heldResources>('pools.held');
export const blockers: typeof API.blockers = binding<typeof API.blockers>('pools.blockers');
export const eligibleTasks: typeof API.eligibleTasks = function* (pool, held, candidate) {
  for (const item of candidate ? [candidate] : pool.tasks) {
    if (item.state !== 'queued' || blockers(pool, item, held).length) continue;
    const profile = pool.roles.find(row => row.name === item.role);
    if (profile) yield { item, profile };
  }
};
