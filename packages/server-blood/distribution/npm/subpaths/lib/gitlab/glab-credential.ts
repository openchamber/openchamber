import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { binding } from '../../native.js';
import type { GlabLookupOptions, GlabTokenResult } from '../../../contracts/lib/gitlab/glab-credential.js';
export type * from '../../../contracts/lib/gitlab/glab-credential.js';
const warn = (reason: string) => console.warn(`[gitlab] glab credential lookup failed (${reason})`);
const result = binding<(kind: string, output: unknown, error: unknown, log: typeof warn) => GlabTokenResult | null>('forges.cliResult');
export async function getGlabTokenResult(origin: string, options: GlabLookupOptions = {}): Promise<GlabTokenResult> {
  const run = options.execFile ?? promisify(execFile);
  const host = new URL(origin).host;
  async function command(mode: string, args: string[]) {
    try {
      const output = await run('glab', args, { timeout: options.timeoutMs ?? 5000, windowsHide: true, encoding: 'utf8' });
      return result(mode, output, typeof output === 'object' && 'failed' in output ? output.failed : undefined, warn);
    } catch (error) { return result(mode, error, error, warn); }
  }
  return await command('config', ['config', 'get', 'token', '--host', host])
    ?? await command('status', ['auth', 'status', '--hostname', host, '--show-token'])
    ?? { unknown: true, reason: 'unrecognized' };
}
export async function getGlabToken(origin: string, options: GlabLookupOptions = {}) {
  return (await getGlabTokenResult(origin, options)).token ?? null;
}
