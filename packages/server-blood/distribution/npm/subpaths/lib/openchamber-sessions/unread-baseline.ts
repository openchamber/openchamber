import { promises } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isTimestamp } from './contracts.js';
import type { createUnreadBaseline as Create, UnreadBaselineOverlay } from '../../../contracts/lib/openchamber-sessions/unread-baseline.js';

const schema = z.object({ idle: z.number(), viewed: z.number().optional() });
const overlay = binding<<T>(session: T, since: number, time?: z.infer<typeof schema>) => T | UnreadBaselineOverlay>('core.unread');
export function withUnreadBaseline<T>(session: T, since: number) {
  const time = session && typeof session === 'object' && 'time' in session ? session.time : undefined;
  return overlay(session, since, schema.safeParse(time).data);
}

export const createUnreadBaseline: typeof Create = ({ dataDir, fsPromises = promises, now = Date.now }) => {
  const path = join(dataDir, 'sessions-unread.json');
  let pending: Promise<number | null> | undefined;
  async function create() {
    const since = now();
    const temporary = `${path}.${process.pid}.tmp`;
    try {
      await fsPromises.mkdir(dataDir, { recursive: true });
      await fsPromises.writeFile(temporary, JSON.stringify({ since }), 'utf8');
      await fsPromises.rename(temporary, path);
    } catch (error) {
      console.warn('[openchamber-sessions] could not save the unread baseline:', error instanceof Error ? error.message : error);
    }
    return since;
  }
  async function read() {
    let raw: string;
    try { raw = await fsPromises.readFile(path, 'utf8'); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return create();
      console.warn('[openchamber-sessions] could not read the unread baseline:', error instanceof Error ? error.message : error);
      throw error;
    }
    try {
      const saved: unknown = JSON.parse(raw);
      if (saved && typeof saved === 'object' && 'since' in saved && isTimestamp(saved.since)) return saved.since;
    } catch {}
    console.warn(`[openchamber-sessions] the unread baseline in ${path} is unreadable; it is left as is`);
    return null;
  }
  return { get() {
    pending ??= read().catch(() => { pending = undefined; return null; });
    return pending;
  } };
};
