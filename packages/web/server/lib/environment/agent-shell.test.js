import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { agentShellChanges, agentShellRequestSchema } from './agent-shell.js';

const PROJECT = path.resolve('/work/repo');

describe('agent shell environment', () => {
  it('answers only the names whose value changes, with a PATH-like value in front of the inherited one', async () => {
    const forAgentShell = vi.fn(async () => ({ API_KEY: 'k', SAME: 'x', PATH: '/repo/bin' }));
    const env = { PATH: `/usr/bin${path.delimiter}/repo/bin`, SAME: 'x', HOME: '/home/me' };

    expect(await agentShellChanges({ forAgentShell }, { directory: PROJECT, env })).toEqual({
      API_KEY: 'k',
      PATH: `/repo/bin${path.delimiter}/usr/bin`,
    });
    expect(forAgentShell).toHaveBeenCalledWith(PROJECT);
  });

  it('resolves a relative working directory against the location, and skips one it cannot place', async () => {
    const forAgentShell = vi.fn(async () => null);

    await agentShellChanges({ forAgentShell }, { directory: 'packages/web', base: PROJECT, env: { PATH: '/usr/bin' } });
    expect(forAgentShell).toHaveBeenCalledWith(path.join(PROJECT, 'packages', 'web'));

    expect(await agentShellChanges({ forAgentShell }, { directory: 'packages/web', env: { PATH: '/usr/bin' } })).toEqual({});
    expect(forAgentShell).toHaveBeenCalledTimes(1);
  });

  it('leaves a command for another machine alone, and places ~ in the home folder', async () => {
    const forAgentShell = vi.fn(async () => ({ API_KEY: 'k' }));

    expect(await agentShellChanges({ forAgentShell }, { directory: PROJECT, env: { TERM: 'xterm-256color', OPENCODE_TERMINAL: '1' } })).toEqual({});
    expect(forAgentShell).not.toHaveBeenCalled();

    await agentShellChanges({ forAgentShell }, { directory: '~/notes', base: PROJECT, env: { PATH: '/usr/bin' } });
    expect(forAgentShell).toHaveBeenCalledWith(path.join(os.homedir(), 'notes'));
  });

  it('refuses a request without the command environment', () => {
    expect(agentShellRequestSchema.safeParse({ directory: PROJECT }).success).toBe(false);
  });
});
