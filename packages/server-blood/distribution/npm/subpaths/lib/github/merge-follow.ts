import fs from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { resolvePrimaryWorktreeRoot } from '../git/service.js';
import { isTrackedItemInput, parseTrackedItem, threadInstance, trackedItemKey } from '../tracked-items/items.js';

type API = typeof import('../../../contracts/lib/github/merge-follow.js');
const snapshot = z.object({
  state: z.enum(['open', 'closed', 'merged']), headSha: z.string().optional(),
  checks: z.object({ state: z.string() }).nullable().optional(), isInMergeQueue: z.boolean().optional(),
  autoMergeRequest: z.object({ enabledAt: z.string(), mergeMethod: z.string() }).nullish(),
});
const entry = z.object({
  item: z.unknown(), directory: z.string().min(1).optional(), startedAt: z.number(), observedAt: z.number().optional(), last: snapshot,
});
const store = z.object({ version: z.literal(1), entries: z.array(z.unknown()).max(200) });
function storage(directory: string) {
  const file = join(directory, 'github-merge-follow.json');
  return {
    async read() {
      let text;
      try { text = await fs.readFile(file, 'utf8'); }
      catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
        throw error;
      }
      try { return store.parse(JSON.parse(text)).entries; } catch { return null; }
    },
    async backup(timestamp: number) {
      const backup = `${file}.corrupt-${timestamp}`;
      await fs.rename(file, backup);
      console.warn(`[merge-follow] moved unreadable file to ${backup}`);
    },
    async write(entries: unknown[]) {
      await fs.mkdir(directory, { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      try {
        await fs.writeFile(temporary, JSON.stringify({ version: 1, entries }), { mode: 0o600 });
        await fs.chmod(temporary, 0o600);
        await fs.rename(temporary, file);
      } finally { await fs.rm(temporary, { force: true }).catch(() => undefined); }
    },
  };
}
const deps = {
  snapshot, entry, storage, isTrackedItemInput, parseTrackedItem, threadInstance, trackedItemKey,
  primary: async (folder: string) => (await resolvePrimaryWorktreeRoot(folder)).root,
};
type Create = API['createMergeFollowRuntime'];
export const mergeFollowEvents = binding<API['mergeFollowEvents']>('github.followEvents');
export const createMergeFollowRuntime = binding<(wire: typeof deps, ...args: Parameters<Create>) => ReturnType<Create>>('github.follow').bind(null, deps);
