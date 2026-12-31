import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { writePrivateFileAtomic } from '../opencode/atomic-write.js';

const turn = z.object({
  sessionId: z.string().optional(), afterIdleId: z.string().nullish(),
  admitted: z.boolean().optional(), delivered: z.boolean().optional(),
  answer: z.object({ value: z.unknown() }).optional(),
});
type Turn = z.infer<typeof turn>;

export async function openMachineWorkflowTurn(dataDir: string, key: string) {
  const directory = join(dataDir, 'node-workflow-turns');
  const file = join(directory, `${key}.json`);
  let saved: Turn | null = null;
  try {
    saved = turn.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch (cause) {
    if (!(cause instanceof Error && 'code' in cause && cause.code === 'ENOENT')) throw cause;
  }
  let tail = Promise.resolve();
  function update(patch: Partial<Turn>) {
    const write = tail.then(async () => {
      const next = turn.parse({ ...saved, ...patch });
      await mkdir(directory, { recursive: true, mode: 0o700 });
      writePrivateFileAtomic(file, JSON.stringify(next));
      saved = next;
    });
    tail = write.catch(() => undefined);
    return write;
  }
  return { get saved() { return saved; }, update, flush: () => tail };
}
