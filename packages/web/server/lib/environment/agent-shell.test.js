import { shortenAbortTimeout } from '../../../test/short-deadlines.js';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { agentShellChanges, agentShellRequestSchema, registerAgentShellEnvironmentRoute } from './agent-shell.js';
import { createStorePowerShellFallback } from './store-powershell.js';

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

describe('Store PowerShell fallback', () => {
  const localAppData = 'C:\\Users\\lab\\AppData\\Local';
  const alias = `${localAppData}\\Microsoft\\WindowsApps\\pwsh.exe`;
  const powershell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const target = 'C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\\pwsh.exe';
  const base = 'C:\\work\\repo';
  const command = { directory: 'packages', base, env: { Path: 'C:\\Windows' }, shell: powershell };

  const postCommand = (body, options = {}, projectVariables = null) => {
    const app = express();
    registerAgentShellEnvironmentRoute(app, express, {
      authorizeRequest: () => true,
      runtime: { forAgentShell: async () => projectVariables },
      storePowerShell: createStorePowerShellFallback({
        platform: 'win32',
        hostEnv: { LOCALAPPDATA: localAppData, SystemRoot: 'C:\\Windows' },
        isBundledDesktop: () => true,
        // Model the Windows filesystem: the alias is readable, but only its target can be statted.
        fs: {
          readlink: async (file) => {
            if (file !== alias) throw new Error('Not a link');
            return target;
          },
          stat: async (file) => {
            if (file !== target) throw new Error('Cannot stat alias');
            return { isFile: () => true };
          },
        },
        readConfig: async () => [],
        ...options,
      }),
    });
    return request(app).post('/api/openchamber/agent-shell-environment').send(body).timeout({ response: 2_500 }).expect(200);
  };

  it('returns the stable Store alias for a local command using automatic Windows PowerShell', async () => {
    expect((await postCommand(command)).body).toEqual({ env: {}, shell: alias });
  });

  it('respects shell set in the OpenCode location and leaves the shell alone if config cannot be read', async () => {
    const readConfig = async (directory) => {
      if (directory !== base) return [];
      return [{ type: 'document', info: { shell: 'powershell' } }];
    };
    expect((await postCommand(command, { readConfig })).body).toEqual({ env: {} });
    expect((await postCommand(command, {
      readConfig: async () => { throw new Error('Service unavailable'); },
    })).body).toEqual({ env: {} });
  });

  it('still returns the project environment when the config read never answers', async () => {
    onTestFinished(() => vi.restoreAllMocks());
    shortenAbortTimeout(1_000, 20);
    const response = await postCommand({ ...command, directory: PROJECT }, {
      readConfig: () => new Promise(() => {}),
    }, { PROJECT_VALUE: 'configured' });
    expect(response.body).toEqual({ env: { PROJECT_VALUE: 'configured' } });
  });

  it('leaves remote commands, other runtimes, and an already selected PowerShell 7 alone', async () => {
    expect((await postCommand({ ...command, env: {} })).body).toEqual({ env: {} });
    expect((await postCommand(command, { isBundledDesktop: () => false })).body).toEqual({ env: {} });
    expect((await postCommand(command, { platform: 'darwin' })).body).toEqual({ env: {} });
    expect((await postCommand({ ...command, shell: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' })).body).toEqual({ env: {} });
  });

  it('keeps Windows PowerShell when the Store package is absent or the alias points somewhere else', async () => {
    const fs = {
      readlink: async () => 'C:\\Tools\\pwsh.exe',
      stat: async () => ({ isFile: () => true }),
    };
    expect((await postCommand(command, { fs })).body).toEqual({ env: {} });
    expect((await postCommand(command, {
      fs: { ...fs, readlink: async () => target, stat: async () => { throw new Error('Not installed'); } },
    })).body).toEqual({ env: {} });
  });
});
