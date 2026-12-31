import { spawnSync } from 'node:child_process';
import { isBoolean, isRecord, isString } from '../shared/guards.js';
import type { getClaudeCliAuthStatus as Status } from '../../../contracts/lib/opencode/claude-cli-auth.js';
export type * from '../../../contracts/lib/opencode/claude-cli-auth.js';

export const getClaudeCliAuthStatus: typeof Status = ({
  env = process.env, platform = process.platform, spawnSyncFn = spawnSync,
} = {}) => {
  const { ANTHROPIC_API_KEY: _key, ANTHROPIC_AUTH_TOKEN: _auth, CLAUDE_CODE_OAUTH_TOKEN: _oauth, ...child } = env;
  const run = (binary: string, args: string[]) => spawnSyncFn(binary, args, {
    env: child, encoding: 'utf8', windowsHide: true, timeout: 6000,
  });
  const status = (binary: string) => run(binary, ['auth', 'status', '--json']);
  function resolve() {
    if (platform === 'win32') {
      const { stdout } = run('where', ['claude']);
      return String(stdout || '').split(/\r?\n/).map(line => line.trim()).find(Boolean);
    }
    const { stdout } = run(child.SHELL || '/bin/zsh', ['-lic', 'command -v claude']);
    return String(stdout || '').trim().split(/\s+/).at(-1);
  }
  try {
    let response = status('claude');
    if (response.error && !String(response.stdout || '').trim()) {
      const binary = resolve();
      if (binary) response = status(binary);
    }
    const output = String(response.stdout || '').trim();
    if (!output) {
      const missing = response.error && 'code' in response.error && response.error.code === 'ENOENT';
      return { connected: false, reason: missing ? 'not-installed' : 'empty-status' };
    }
    const row: unknown = JSON.parse(output);
    if (!isRecord(row) || !isBoolean(row.loggedIn)) return { connected: false, reason: 'empty-status' };
    if (!row.loggedIn) return { connected: false, reason: 'logged-out' };
    if (isString(row.email) && /^[^\s@]+@[^\s@]+$/.test(row.email)) {
      return { connected: true, reason: 'logged-in', account: row.email.toLowerCase() };
    }
    return { connected: true, reason: 'logged-in' };
  } catch { return { connected: false, reason: 'invalid-status' }; }
};
