import { binding } from '../../native.js';
import { mutationPorts } from '../../pool-mutation.js';
import type { Pool, Item, Report } from './contracts.js';

const decide = binding<(api: typeof mutationPorts, pool: Pool, manager: Item, report: Report, session: string) => void>('squadPool.decide');
export const decideForSquad = (pool: Pool, manager: Item, report: Report, session: string) => decide(mutationPorts, pool, manager, report, session);
