import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { parse } from 'yaml';
import { binding } from '../../native.js';
import { normalizeOriginInstance } from '../source-control/origin-instance.js';
export type * from '../../../contracts/lib/gitea/gt-cli.js';
type Create = typeof import('../../../contracts/lib/gitea/gt-cli.js').createGtCli;
const warn = (reason: string) => console.warn(`[gitea] gt credential lookup failed (${reason})`);
const result = binding<(kind: string, output: unknown, failure: unknown, log: typeof warn) =>
  Awaited<ReturnType<ReturnType<Create>['tokenResult']>>>('forges.cliResult');
function normalize(value: string) {
  try { return normalizeOriginInstance(value, { label: 'Gitea' }); }
  catch { return null; }
}
const hosts = binding<(config: unknown, resolve: typeof normalize) => string[]>('forges.gtHosts');
export const createGtCli: Create = ({ execFile: run = promisify(execFile), readFile: read = readFile, now = Date.now, timeoutMs = 5000 } = {}) => {
  const command = (...args: string[]) => run('gt', [...args, '--no-input'], { timeout: timeoutMs, windowsHide: true, encoding: 'utf8' });
  let path: string | undefined;
  let missing: number | undefined;
  return Object.freeze<ReturnType<Create>>({
    async tokenResult(origin) {
      try { return result('gt', await command('auth', 'token', '--host', origin), undefined, warn); }
      catch (error) { return result('gt', undefined, error, warn); }
    },
    async listInstances() {
      if (!path) {
        if (missing !== undefined && now() - missing < 60000) return [];
        try {
          const { stdout } = await command('config', 'path');
          if (typeof stdout === 'string') path = stdout.split(/\r?\n/).find(line => line.startsWith('hosts\t'))?.slice(6).trim();
        } catch (error) {
          if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') path = undefined;
          else warn(error && typeof error === 'object' && 'killed' in error && error.killed ? 'timeout' :
            error && typeof error === 'object' && 'code' in error && (typeof error.code === 'string' || Number.isInteger(error.code)) ? String(error.code) : 'unknown');
        }
        if (!path) { missing = now(); return []; }
      }
      try { return hosts(parse(await read(path, 'utf8')), normalize); }
      catch { return []; }
    },
  });
};
