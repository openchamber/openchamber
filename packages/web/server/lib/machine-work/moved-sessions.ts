import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import type { MovedTo } from './move-session.js';

const movedSchema = z.object({
  nodeId: z.string(), machine: z.string(), sessionId: z.string(), directory: z.string(), key: z.string(), at: z.number(),
});
const fileSchema = z.object({ version: z.literal(1), sessions: z.record(z.string(), movedSchema) });

export function createMovedSessions(dataDir: string, logger: Pick<Console, 'warn'> = console) {
  const file = path.join(dataDir, 'machine-work', 'moved-sessions.json');
  let sessions = new Map<string, MovedTo>();
  try {
    const parsed = fileSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (parsed.success) sessions = new Map(Object.entries(parsed.data.sessions));
    else logger.warn('[machine-work] moved-sessions.json is not readable; moved sessions accept prompts until it is fixed');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) logger.warn(`[machine-work] moved-sessions.json: ${error instanceof Error ? error.message : error}`);
  }

  const moving = new Set<string>();
  let writes: Promise<void> = Promise.resolve();
  return {
    get: (sessionId: string): MovedTo | null => sessions.get(sessionId) ?? null,
    isMoving: (sessionId: string) => moving.has(sessionId),
    startMove(sessionId: string) {
      if (moving.has(sessionId) || sessions.has(sessionId)) return false;
      moving.add(sessionId);
      return true;
    },
    endMove: (sessionId: string) => { moving.delete(sessionId); },
    mark(sessionId: string, movedTo: MovedTo) {
      const write = writes.then(async () => {
        const next = new Map(sessions).set(sessionId, movedTo);
        await fs.promises.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        const temporary = `${file}.${process.pid}.tmp`;
        await fs.promises.writeFile(temporary, JSON.stringify({ version: 1, sessions: Object.fromEntries(next) }), { mode: 0o600 });
        await fs.promises.rename(temporary, file);
        sessions = next;
      });
      writes = write.catch(() => undefined);
      return write;
    },
  };
}
