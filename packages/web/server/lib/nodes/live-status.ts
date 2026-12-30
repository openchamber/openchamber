import { z } from 'zod';
import { resourcesSchema } from '../node-self/resources.js';
import { machineIcon } from '../node-self/machine-icon.js';
import { satelliteStatusSchema } from './satellites.js';

export const ONLINE_INTERVAL_MS = 10_000;
export const staleReport = (checkedAt: number | null, now = Date.now()) =>
  checkedAt === null || now - checkedAt > 3 * ONLINE_INTERVAL_MS;

export const statusSchema = z.object({
  resources: resourcesSchema.optional().catch(undefined),
  icon: machineIcon.optional().catch(undefined),
  v: z.literal(1),
  serverId: z.string(),
  name: z.string(),
  version: z.string(),
  platform: z.string(),
  capabilities: z.array(z.string()),
  running: z.number().int().nonnegative().optional(),
  slots: z.object({ total: z.number(), busy: z.number(), free: z.number() }),
  models: z.array(z.string()).optional().catch(undefined),
  satellite: z.array(satelliteStatusSchema).optional().catch(undefined),
  agentsOff: z.array(z.string()).optional().catch(undefined),
});
