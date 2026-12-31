import { binding } from '../../native.js';
import type { StatusBatchApp, StatusBatchDirectoryResult } from '../../../contracts/lib/git/status-batch.js';

export type * from '../../../contracts/lib/git/status-batch.js';
const parse = binding<(value: unknown) => { directories: string[]; mode?: 'light' } | null>('git.batchDirectories');
export function registerGitStatusBatchRoute(app: StatusBatchApp,
  readDirectory: (directory: string, mode: 'light' | undefined) => Promise<StatusBatchDirectoryResult>) {
  app.post('/api/git/status/batch', async (req, res) => {
    const input = parse(req.body);
    if (!input) return res.status(400).json({ error: 'Expected 1 to 200 directories and an optional light mode' });
    const { directories, mode } = input;
    let closed = false;
    const close = () => { closed = true; };
    res.on('close', close);
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const pending = directories.values();
    const drain = () => new Promise<void>(done => {
      const resume = () => {
        res.off('drain', resume);
        res.off('close', resume);
        done();
      };
      res.once('drain', resume);
      res.once('close', resume);
    });
    const worker = async () => {
      while (!closed) {
        const { value: directory, done } = pending.next();
        if (done) return;
        let entry;
        try { entry = { directory, ...await readDirectory(directory, mode) }; }
        catch (error) {
          if (error == null) throw new TypeError(`Cannot read properties of ${error} (reading 'message')`);
          const fields = Object(error);
          entry = { directory, error: fields.message || 'Git status failed', code: fields.code ?? null };
        }
        if (!closed && !res.write(`${JSON.stringify(entry)}\n`)) await drain();
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(4, directories.length) }, worker));
      if (!closed) res.end();
    } finally { res.off('close', close); }
  });
}
