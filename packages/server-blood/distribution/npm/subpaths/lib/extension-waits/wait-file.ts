import fs from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import type * as API from '../../../contracts/lib/extension-waits/wait-file.js';
export type { Wait } from '../../../contracts/lib/extension-waits/wait-file.js';

export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,128}$/);
const name = z.string().min(1);
const stamp = z.number().finite().nonnegative();
const waitSchema = z.object({
  id: z.string().regex(/^wait_[A-Za-z0-9-]{8,64}$/), sessionID: sessionIdSchema, directory: name.nullable(),
  guestId: name.nullable(), extensionName: name.nullable().catch(null), type: name, title: name, label: name.nullable(),
  args: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])), state: z.unknown(),
  startedAt: stamp, nextCheckAt: stamp, failingSince: stamp.nullable().catch(null),
  wake: z.object({ outcome: z.enum(['fired', 'ended']), summary: name, messageID: z.string().nullable() }).nullable(),
});
const snapshot = z.object({ revision: z.number().int().nonnegative().optional(),
  savedAt: z.number().nonnegative().optional(), waits: z.array(z.unknown()) });
const resume = binding<(waits: API.Wait[], saved: number | undefined, loaded: number) => API.Wait[]>('waits.resume');
export const parse: typeof API.parse = (schema, value) => {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
export const parseJson: typeof API.parseJson = text => {
  try { return JSON.parse(text); } catch { return undefined; }
};
export const createWaitFile: typeof API.createWaitFile = ({ dataDir, now, warn }) => {
  const file = join(dataDir, 'extension-waits.json');
  return {
    async read() {
      const raw = await fs.readFile(file, 'utf8').catch(error => {
        if (isMissingFileError(error)) return null;
        throw error;
      });
      if (raw === null) return { waits: [], revision: 0 };
      const data = parse(snapshot, parseJson(raw));
      if (!data) {
        const backup = `${file}.corrupt-${now()}`;
        await fs.rename(file, backup).catch(() => undefined);
        warn(`[extension-waits] file was unreadable and moved to ${backup}`);
        return { waits: [], revision: 0 };
      }
      const rows = data.waits.map(value => parse(waitSchema, value)).filter(row => row !== null);
      return { waits: resume(rows, data.savedAt, now()), revision: data.revision ?? 0 };
    },
    async write(waits, revision) {
      const raw = JSON.stringify({ version: 1, revision, savedAt: now(), waits });
      await fs.mkdir(dataDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await fs.writeFile(temp, raw, { mode: 0o600 });
      await fs.rename(temp, file);
    },
  };
};
