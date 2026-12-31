import crypto from 'node:crypto';
import { z } from 'zod';

import { binding } from '../../../native.js';
import { workflowFiles, type WorkflowFiles } from '../../../workflow-files.js';

const CLAIMS_DIRECTORY = 'workflow-trigger-claims';
const CLAIM_RETENTION_MS = 24 * 60 * 60_000;

const lastFireSchema = z.object({
  at: z.number(),
  index: z.number().int().nonnegative(),
  outcome: z.enum(['started', 'skipped', 'failed', 'queued']),
  runId: z.string().optional(),
  reason: z.string().optional(),
});

const entrySchema = z.object({
  key: z.string().min(1),
  directory: z.string().min(1),
  name: z.string().min(1),
  approved: z.string().nullable(),
  lastFire: lastFireSchema.optional(),
  queue: z.array(z.object({
    id: z.string().default(''),
    fingerprint: z.string().default(''),
    index: z.number().int().nonnegative(),
    payload: z.record(z.string(), z.json()),
    at: z.number(),
  })).default([]),
});


export type TriggerEntry = z.infer<typeof entrySchema>;
export type TriggerFire = z.infer<typeof lastFireSchema>;

export const triggerKeyOf = (directory: string, name: string) => crypto.createHash('sha256').update(`${directory}\0${name}`).digest('hex').slice(0, 24);

const hashed = (text: string) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);

const claims = binding<(names: string[], prefix: string, file: string) => string[]>('workflowHook.claims');
export function createTriggerStore(options: WorkflowFiles) {
  const { path, dataDir, fsPromises, now = Date.now } = options;
  const files = workflowFiles(options, 'workflow-triggers', 'workflows', entrySchema);
  const { list, get } = files;
  const claimsPath = path.join(dataDir, CLAIMS_DIRECTORY);
  const update = (fallback: TriggerEntry, change: (entry: TriggerEntry) => void) =>
    files.update(fallback.key, previous => {
      const entry = previous ?? { ...fallback };
      change(entry);
      return { value: entry, result: entry };
    });
  const claim = async (slot: string, occurrence: string) => {
    const prefix = `${hashed(slot)}-`;
    const file = `${prefix}${hashed(occurrence)}`;
    await fsPromises.mkdir(claimsPath, { recursive: true, mode: 0o700 });
    try {
      await fsPromises.writeFile(path.join(claimsPath, file), String(now()), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error !== null && typeof error === 'object' && 'code' in error && error.code === 'EEXIST') return false;
      throw error;
    }
    const names = await fsPromises.readdir(claimsPath).catch(() => []);
    await Promise.all(claims(names, prefix, file).map(async (name) => {
      const claimedAt = Number(await fsPromises.readFile(path.join(claimsPath, name), 'utf8').catch(() => '0'));
      if (now() - claimedAt > CLAIM_RETENTION_MS) await fsPromises.rm(path.join(claimsPath, name), { force: true }).catch(() => undefined);
    }));
    return true;
  };

  const unclaim = (slot: string, occurrence: string) => fsPromises.rm(path.join(claimsPath, `${hashed(slot)}-${hashed(occurrence)}`), { force: true });

  return { update, get, list, claim, unclaim };
}

export type TriggerStore = ReturnType<typeof createTriggerStore>;
