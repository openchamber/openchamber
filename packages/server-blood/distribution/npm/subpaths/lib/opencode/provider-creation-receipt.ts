import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { writePrivateFileAtomic } from './atomic-write.js';
import type { providerCreationReceipt as Receipt } from '../../../contracts/lib/opencode/provider-creation-receipt.js';

const attemptId = z.uuid();
const schema = z.object({ attempt: attemptId, request: z.string(), entry: z.string(), completed: z.boolean().optional() });
const retirement = binding<(current: z.infer<typeof schema> | null, attempt?: string) => string | null>('core.retireAttempt');
export const creationDigest = (text: string) => createHash('sha256').update(text).digest('hex');
export const providerCreationReceipt: typeof Receipt = id => {
  const base = process.env.OPENCHAMBER_DATA_DIR || join(os.homedir(), '.config', 'openchamber');
  const directory = join(base, 'pending-providers');
  const file = join(directory, `${id}.json`);
  const read = () => existsSync(file) ? schema.parse(JSON.parse(readFileSync(file, 'utf8'))) : null;
  const marker = (attempt: string) => join(directory, 'retired', id, attemptId.parse(attempt));
  function retire(next?: string) {
    const previous = retirement(read(), next);
    if (!previous) return;
    const path = marker(previous);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, '', { mode: 0o600 });
  }
  return {
    read,
    retired: attempt => existsSync(marker(attempt)),
    clear() { retire(); rmSync(file, { force: true }); },
    save(attempt, request, entry, completed = false) {
      retire(attempt);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      writePrivateFileAtomic(file, JSON.stringify({ attempt, request, entry: creationDigest(JSON.stringify(entry)), completed }));
    },
  };
};
