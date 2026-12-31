import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import type * as contract from '../../../contracts/lib/fs/workspace-file-names.js';
import { binding } from '../../native.js';

const match = binding<(listing: string, name: string) => string[]>('fs.match');
interface Listing { order: number; loaded?: number; result: Promise<string | null> }
async function exists(file: string) {
  try { return (await stat(file)).isFile(); }
  catch (error) { return !(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')); }
}
export const createWorkspaceFileNameIndex: typeof contract.createWorkspaceFileNameIndex = ({
  spawn, resolveGitBinary, ttlMs = 30000, timeoutMs = 5000, maxOutputBytes = 16777216, now = () => Date.now(),
}) => {
  const cache = new Map<string, Listing>();
  let order = 0;
  function read(dir: string, binary: string) {
    return new Promise<string | null>(resolve => {
      const child = spawn(binary, gitArgsIn(dir, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']),
        { cwd: GIT_LAUNCH_DIRECTORY, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const chunks: Buffer[] = [];
      let total = 0;
      function finish(value: string | null) { clearTimeout(timer); resolve(value); }
      function cancel() { child.kill(); finish(null); }
      const timer = setTimeout(cancel, timeoutMs);
      child.stdout?.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxOutputBytes) return cancel();
        chunks.push(chunk);
      });
      child.on('error', () => finish(null));
      child.on('close', code => finish(code === 0 ? Buffer.concat(chunks).toString() : null));
    });
  }
  function load(dir: string, after: number) {
    const hit = cache.get(dir);
    if (hit && hit.order > after && (hit.loaded === undefined || now() - hit.loaded < ttlMs)) return hit.result;
    const result = Promise.resolve().then(resolveGitBinary).then(binary => read(dir, binary)).catch(() => null);
    const entry: Listing = { order: ++order, result };
    void result.then(() => { entry.loaded = now(); });
    cache.delete(dir);
    cache.set(dir, entry);
    if (cache.size > 8) cache.delete(cache.keys().next().value!);
    return result;
  }
  async function lookup(dir: string, name: string, live: boolean, after = 0) {
    const listing = await load(dir, after);
    if (listing === null) return null;
    const files = match(listing, name).map(relative => join(dir, relative));
    if (!live) return files.slice(0, 20);
    const found: string[] = [];
    for (let i = 0; i < files.length && found.length < 20; i += 20) {
      const batch = files.slice(i, i + 20);
      const valid = await Promise.all(batch.map(exists));
      found.push(...batch.filter((_, n) => valid[n]));
    }
    return found.slice(0, 20);
  }
  return {
    find: (dir, name) => lookup(dir, name, false),
    async findLive(dir, name) {
      const previous = order;
      const entries = await lookup(dir, name, true);
      return entries?.length ? entries : lookup(dir, name, true, previous);
    },
  };
};
