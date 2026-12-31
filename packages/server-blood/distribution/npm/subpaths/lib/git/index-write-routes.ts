import { binding } from '../../native.js';
import { runAsUserAction } from '../environment/refresh-scope.js';
import { isPlainObject } from '../shared/guards.js';
import type { Request, Response } from '../shared/http-contracts.js';
type Register = typeof import('../../../contracts/lib/git/index-write-routes.js').registerGitIndexWriteRoutes;
const parse = binding<(directory: unknown, body: unknown, commit: boolean, plain: typeof isPlainObject) =>
  { error: string } | { directory: string; value: string; options: { scope?: unknown; files?: unknown; stageFiles?: unknown; addAll?: unknown } }
>('git.writeInput');

export const registerGitIndexWriteRoutes: Register = (app, load) => {
  const active = new Map<string, Set<Promise<unknown>>>();
  async function handle(req: Request, res: Response, commit: boolean) {
    try {
      const input = parse(req.query.directory, req.body, commit, isPlainObject);
      if ('error' in input) return res.status(400).json(input);
      const { directory, value, options } = input;
      const key = directory.trim();
      const group = active.get(key) ?? new Set<Promise<unknown>>();
      const pending = Promise.resolve().then(async () => {
        if (commit) {
          const { commit: write } = await load();
          return write(directory, value, options);
        }
        const { revertFile } = await load();
        await revertFile(directory, value, options);
      });
      group.add(pending);
      active.set(key, group);
      let output;
      try { output = await pending; }
      finally {
        group.delete(pending);
        if (!group.size) active.delete(key);
      }
      res.json(commit ? output : { success: true });
    } catch (error) {
      console.error(commit ? 'Failed to commit:' : 'Failed to revert git file:', error);
      res.status(500).json({ error: (error instanceof Error && error.message) ||
        (commit ? 'Failed to create commit' : 'Failed to revert git file') });
    }
  }
  app.post('/api/git/revert', async (req, res) => handle(req, res, false));
  app.post('/api/git/commit', (req, res) => runAsUserAction(() => handle(req, res, true)));
  return directory => Promise.allSettled(active.get(directory) ?? []);
};
