import fs from 'node:fs/promises';
import path from 'node:path';
import { writePrivateFileAtomic } from '../opencode/atomic-write.js';
import { z } from 'zod';

const turnSchema = z.object({
  sessionId: z.string().optional(),
  afterIdleId: z.string().nullable().optional(),
  admitted: z.boolean().optional(),
  delivered: z.boolean().optional(),
  answer: z.object({ value: z.unknown() }).optional(),
});
type SavedTurn = z.infer<typeof turnSchema>;

export const openMachineWorkflowTurn = async (dataDir: string, key: string) => {
  const directory = path.join(dataDir, 'node-workflow-turns');
  const file = path.join(directory, `${key}.json`);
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
      writePrivateFileAtomic(file, JSON.stringify(state));
      saved = state;
    });
    writing = next.catch(() => undefined);
    return next;
  };

  return { get saved() { return saved; }, update, flush: () => writing };
};
