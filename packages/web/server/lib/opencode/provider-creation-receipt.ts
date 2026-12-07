import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { ProviderEntity } from './config-v2.js';

const receipt = z.object({ attempt: z.uuid(), request: z.string(), entry: z.string(), completed: z.boolean().optional() });
export const creationDigest = (serialized: string) => createHash('sha256').update(serialized).digest('hex');

export function providerCreationReceipt(id: string) {
  const directory = path.join(process.env.OPENCHAMBER_DATA_DIR || path.join(os.homedir(), '.config', 'openchamber'), 'pending-providers');
  const file = path.join(directory, `${id}.json`);
  const read = () => fs.existsSync(file) ? receipt.parse(JSON.parse(fs.readFileSync(file, 'utf8'))) : null;
  const retiredFile = (attempt: string) => path.join(directory, 'retired', id, z.uuid().parse(attempt));
  const retire = (attempt: string) => {
    const target = retiredFile(attempt);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, '', { mode: 0o600 });
  };
  return {
    read,
    retired: (attempt: string) => fs.existsSync(retiredFile(attempt)),
    save: (attempt: string, request: string, entry: ProviderEntity, completed = false) => {
      const previous = read();
      if (previous && previous.attempt !== attempt) retire(previous.attempt);
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const temp = `${file}.${randomUUID()}.tmp`;
      try {
        fs.writeFileSync(temp, JSON.stringify({ attempt, request, entry: creationDigest(JSON.stringify(entry)), completed }), { mode: 0o600, flag: 'wx', flush: true });
        fs.renameSync(temp, file);
      } finally {
        fs.rmSync(temp, { force: true });
      }
    },
    clear: () => {
      const previous = read();
      if (previous) retire(previous.attempt);
      fs.rmSync(file, { force: true });
    },
  };
}
