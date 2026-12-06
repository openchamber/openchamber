import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

const turnSchema = z.object({
  fingerprint: z.string(),
  directory: z.string().optional(),
  sessionId: z.string().optional(),
  forkStarted: z.boolean().optional(),
  afterIdleId: z.string().nullable().optional(),
  admitted: z.boolean().optional(),
  answer: z.object({ value: z.unknown() }).optional(),
});
type SavedTurn = z.infer<typeof turnSchema>;

export const openMachineWorkflowTurn = async (dataDir: string, key: string) => {
  const directory = path.join(dataDir, 'node-workflow-turns');
  const file = path.join(directory, `${key}.json`);
  const cancellation = path.join(directory, `${key}.cancelled`);
  let saved: SavedTurn | null;
  try {
    saved = turnSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    saved = null;
  }
  let writing = Promise.resolve();

  const update = (patch: Partial<SavedTurn>) => {
    const next = writing.then(async () => {
      const state = turnSchema.parse({ ...saved, ...patch });
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = `${file}.${crypto.randomUUID()}.tmp`;
      try {
        await fs.writeFile(temporary, JSON.stringify(state), { mode: 0o600 });
        await fs.rename(temporary, file);
      } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => undefined);
        throw error;
      }
      saved = state;
    });
    writing = next.catch(() => undefined);
    return next;
  };

  const cancel = async () => {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.writeFile(cancellation, '', { mode: 0o600 });
  };
  const isCancelled = async () => {
    try {
      await fs.access(cancellation);
      return true;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
      throw error;
    }
  };

  return { get saved() { return saved; }, update, cancel, isCancelled, flush: () => writing };
};
