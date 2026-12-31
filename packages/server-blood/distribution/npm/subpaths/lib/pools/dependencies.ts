import { binding } from '../../native.js';
import type { Pool, Item } from './contracts.js';

export { dependenciesFor, dependencyMet } from '../../pool-demand.js';
export const verifierOf = binding<(pool: Pool, key: string) => Item | undefined>('squadPool.verifierOf');
export const canAnalyze = binding<(pool: Pool, task: Item) => boolean>('squadPool.canAnalyze');
export const impossibleDependencies = binding<(pool: Pool) => string[]>('squadPool.impossibleDependencies');
