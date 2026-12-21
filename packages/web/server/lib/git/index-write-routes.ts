import { runAsUserAction } from '../environment/refresh-scope.js';
import { isPlainObject, isString } from '../shared/guards.js';
import type { Application } from '../shared/http-contracts.js';

type IndexWrites = Pick<typeof import('./index.js'), 'revertFile' | 'commit'>;

export const registerGitIndexWriteRoutes = (app: Application, getGitLibraries: () => Promise<IndexWrites>) => {
  const running = new Map<string, Set<Promise<unknown>>>();

  const track = async <T>(directory: string, write: () => Promise<T>): Promise<T> => {
    const key = directory.trim();
    const writes = running.get(key) ?? new Set<Promise<unknown>>();
    const pending = Promise.resolve().then(write);
    writes.add(pending);
    running.set(key, writes);
    try {
      return await pending;
    } finally {
      writes.delete(pending);
      if (!writes.size) running.delete(key);
    }
  };

  app.post('/api/git/revert', async (req, res) => {
    try {
      const { directory } = req.query;
      if (!directory || !isString(directory)) {
        return res.status(400).json({ error: 'directory parameter is required' });
      }
      const { path, scope } = isPlainObject(req.body) ? req.body : {};
      if (!path || !isString(path)) {
        return res.status(400).json({ error: 'path parameter is required' });
      }
      await track(directory, async () => {
        const { revertFile } = await getGitLibraries();
        await revertFile(directory, path, { scope });
      });
      res.json({ success: true });
    } catch (error) {
      console.error('Failed to revert git file:', error);
      res.status(500).json({ error: (error instanceof Error && error.message) || 'Failed to revert git file' });
    }
  });

  app.post('/api/git/commit', (req, res) => runAsUserAction(async () => {
    try {
      const { directory } = req.query;
      if (!directory || !isString(directory)) {
        return res.status(400).json({ error: 'directory parameter is required' });
      }
      const { message, addAll, files, stageFiles } = isPlainObject(req.body) ? req.body : {};
      if (req.body == null) throw new TypeError('Request body is missing');
      if (!message || !isString(message)) {
        return res.status(400).json({ error: 'message is required' });
      }
      const result = await track(directory, async () => {
        const { commit } = await getGitLibraries();
        return commit(directory, message, { addAll, files, stageFiles });
      });
      res.json(result);
    } catch (error) {
      console.error('Failed to commit:', error);
      res.status(500).json({ error: (error instanceof Error && error.message) || 'Failed to create commit' });
    }
  }));

  return (directory: string) => Promise.allSettled(running.get(directory) ?? []);
};
