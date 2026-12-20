import { spawnSync } from 'node:child_process';
import { isRecord, isString } from '../shared/guards.js';

export interface ClaudeCliAuthOptions {
  spawnSyncFn?: typeof spawnSync;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

const readStatus = (spawnSyncFn: typeof spawnSync, command: string, env: NodeJS.ProcessEnv) => spawnSyncFn(command, ['auth', 'status', '--json'], {
  encoding: 'utf8',
  timeout: 6000,
  env,
  windowsHide: true,
});

const resolveFromLoginShell = (spawnSyncFn: typeof spawnSync, env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => {
  if (platform === 'win32') {
    const result = spawnSyncFn('where', ['claude'], {
      encoding: 'utf8',
      timeout: 6000,
      env,
      windowsHide: true,
    });
    return `${result.stdout || ''}`.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || null;
  }

  const shell = env.SHELL || '/bin/zsh';
  const result = spawnSyncFn(shell, ['-lic', 'command -v claude'], {
    encoding: 'utf8',
    timeout: 6000,
    env,
    windowsHide: true,
  });
  return `${result.stdout || ''}`.trim().split(/\s+/).pop() || null;
};

export const getClaudeCliAuthStatus = ({
  spawnSyncFn = spawnSync,
  env = process.env,
  platform = process.platform,
}: ClaudeCliAuthOptions = {}) => {
  const childEnv = { ...env };
  delete childEnv.ANTHROPIC_API_KEY;
  delete childEnv.ANTHROPIC_AUTH_TOKEN;
  delete childEnv.CLAUDE_CODE_OAUTH_TOKEN;

  try {
    let result = readStatus(spawnSyncFn, 'claude', childEnv);
    if (!`${result.stdout || ''}`.trim() && result.error) {
      const resolved = resolveFromLoginShell(spawnSyncFn, childEnv, platform);
      if (resolved) result = readStatus(spawnSyncFn, resolved, childEnv);
    }
    const output = `${result.stdout || ''}`.trim();
    if (!output && result.error && 'code' in result.error && result.error.code === 'ENOENT') return { connected: false, reason: 'not-installed' };
    if (!output) return { connected: false, reason: 'empty-status' };
    const parsed: unknown = JSON.parse(output);
    const payload = isRecord(parsed) ? parsed : undefined;
    if (payload?.loggedIn !== true && payload?.loggedIn !== false) return { connected: false, reason: 'empty-status' };
    if (payload.loggedIn && isString(payload.email) && /^[^\s@]+@[^\s@]+$/.test(payload.email)) {
      return { connected: true, reason: 'logged-in', account: payload.email.toLowerCase() };
    }
    return {
      connected: payload?.loggedIn === true,
      reason: payload?.loggedIn === true ? 'logged-in' : 'logged-out',
    };
  } catch {
    return {
      connected: false,
      reason: 'invalid-status',
    };
  }
};
