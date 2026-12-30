import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { shortenTimer } from '../test/short-deadlines.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createServer } from 'http';
import net from 'net';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import { spawn as spawnPty } from 'node-pty';

import { isModuleCliExecution, normalizeCliEntryPath } from './cli-entry.js';
import { INJECTED_ENV_KEY, assignInjectedEnv } from '../server/lib/injected-env.js';
import { requestJson } from './lib/cli-http.js';
import { requestControlAction } from './lib/cli-control.js';
import { inspectTunnelAttachability } from './lib/cli-lifecycle.js';
import { startupCommand } from './lib/commands-startup.js';
import { formatGoal, scheduleCommand } from './lib/commands-schedule.js';
import {
  buildSessionCreatePayload,
  buildSessionPromptPayload,
  formatSessionLine,
  sessionCommand,
} from './lib/commands-session.js';
import { createConnectUrlCommand } from './lib/commands-connect-url.js';
import { formatModelsOutput } from './lib/commands-models.js';
import { formatProjectLine } from './lib/commands-projects.js';
import { resolveTargetPort } from './lib/cli-api-target.js';
import { DEFAULT_TUNNEL_PROVIDER_CAPABILITIES } from './lib/cli-tunnel-capabilities.js';
import {
  TUNNEL_PROVIDER_CLOUDFLARE,
  TUNNEL_PROVIDER_NGROK,
  TUNNEL_PROVIDER_TAILSCALE,
} from '../server/lib/tunnels/types.js';
import {
  assertAuthenticatedNetworkExposure,
  commands,
  discoverOpenChamberInstanceOnPort,
  discoverLifecycleInstances,
  discoverRunningInstances,
  discoverUnconfirmedRegistryInstanceOnPort,
  ensureTunnelProfilesMigrated,
  EXIT_CODE,
  generateUiPassword,
  getInstanceFilePath,
  getPidFilePath,
  isOpenchamberCmdline,
  isOpenchamberProcessRunning,
  parseArgs,
  resolveServeHost,
  resolveServeUiPassword,
} from './cli.js';
import { buildWindowsStartupTaskCommand } from './lib/cli-startup.js';

async function withTempOpenChamberDataDir(fn) {
  const previous = process.env.OPENCHAMBER_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-cli-test-'));
  process.env.OPENCHAMBER_DATA_DIR = dir;
  try {
    return await fn(dir);
  } finally {
    if (typeof previous === 'string') {
      process.env.OPENCHAMBER_DATA_DIR = previous;
    } else {
      delete process.env.OPENCHAMBER_DATA_DIR;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function createMockJsonResponse(body, ok = true) {
  return {
    ok,
    json: async () => body,
  };
}

async function captureStdout(fn) {
  const originalWrite = process.stdout.write;
  let output = '';
  process.stdout.write = (chunk, encoding, callback) => {
    output += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    if (typeof encoding === 'function') encoding();
    if (typeof callback === 'function') callback();
    return true;
  };
  try {
    await fn();
    return output;
  } finally {
    process.stdout.write = originalWrite;
  }
}

function runTunnelCommand(args) {
  const { options, subcommand, tunnelAction } = parseArgs(['tunnel', ...args]);
  return captureStdout(() => commands.tunnel(options, subcommand, tunnelAction));
}

async function startMockOpenChamberServer(options = {}) {
  const runtime = options.runtime || 'web';
  const pid = Number.isFinite(options.pid) ? options.pid : null;
  const requests = [];
  let shutdownRequested = false;
  let closed = false;
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (req.method === 'GET' && req.url === '/api/system/info') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ runtime, pid }));
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.end('OK');
      return;
    }

    if (!options.refuseShutdown && req.method === 'POST' && req.url === '/api/system/shutdown') {
      shutdownRequested = true;
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify({ ok: true }));
      try {
        server.close(() => {
          closed = true;
        });
      } catch {
        closed = true;
      }
      return;
    }

    res.writeHead(404);
    res.end('not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    port,
    requests,
    get shutdownRequested() {
      return shutdownRequested;
    },
    close: async () => {
      if (closed || !server.listening) return;
      await new Promise((resolve) => {
        try {
          server.close(() => {
            closed = true;
            resolve();
          });
        } catch {
          closed = true;
          resolve();
        }
      });
    },
  };
}

async function allocateLoopbackPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitForTcpPort(port, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const connected = await new Promise((resolve) => {
      const socket = net.createConnection({ port, host: '127.0.0.1' });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => {
        socket.destroy();
        resolve(false);
      });
      socket.setTimeout(250, () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (connected) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

function spawnOpenChamberLikeIdleProcess() {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'openchamber-idle'], { stdio: 'ignore' });
}

async function startRegisteredMockServer({ owner = spawnOpenChamberLikeIdleProcess(), launchMode = 'daemon', ...options } = {}) {
  const server = await startMockOpenChamberServer({ ...options, pid: owner.pid });
  fs.writeFileSync(await getPidFilePath(server.port), String(owner.pid));
  fs.writeFileSync(await getInstanceFilePath(server.port), JSON.stringify({ port: server.port, launchMode }));
  return { port: server.port, requests: server.requests, close: () => { owner.kill('SIGKILL'); return server.close(); } };
}

function spawnOpenChamberLikeHungServer(port) {
  const script = `
    const net = require('net');
    const sockets = new Set();
    const server = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    server.listen(${port}, '127.0.0.1');
    setInterval(() => {}, 1000);
  `;
  return spawn(process.execPath, ['-e', script, 'openchamber-hung-server'], { stdio: 'ignore' });
}

describe('cli args', () => {
  it('loads fallback tunnel provider capabilities for CLI startup', () => {
    expect(DEFAULT_TUNNEL_PROVIDER_CAPABILITIES.map((provider) => provider.provider)).toEqual([
      TUNNEL_PROVIDER_CLOUDFLARE,
      TUNNEL_PROVIDER_NGROK,
      TUNNEL_PROVIDER_TAILSCALE,
    ]);
  });

  it('parses --https-port as a number and refuses anything else', () => {
    expect(parseArgs(['tunnel', 'start', '--https-port', '8443']).options.httpsPort).toBe(8443);
    expect(() => parseArgs(['tunnel', 'start', '--https-port', 'abc'])).toThrow('Missing or invalid value for --https-port.');
  });

  it('accepts legacy daemon flags as no-ops', () => {
    expect(parseArgs(['serve', '--daemon']).removedFlagErrors).toEqual([]);
    expect(parseArgs(['serve', '-d']).removedFlagErrors).toEqual([]);
  });

  it('rejects a flag that only another command reads', () => {
    expect(parseArgs(['serve', '--daily', '09:30']).removedFlagErrors).toEqual([
      'Unknown option for serve: --daily (used by: schedule)',
    ]);
    expect(parseArgs(['--port', '8080', '--lines', '5']).removedFlagErrors).toEqual([
      'Unknown option for serve: --lines (used by: logs)',
    ]);
    expect(parseArgs(['status', '--token', 'x']).removedFlagErrors).toEqual([
      'Unknown option for status: --token (used by: tunnel)',
    ]);
  });

  it('accepts command-owned flags on their own commands and global flags anywhere', () => {
    expect(parseArgs(['schedule', 'create', '--daily', '09:30', '--prompt', 'hi', '--project', 'p']).removedFlagErrors).toEqual([]);
    expect(parseArgs(['session', 'send', '--session', 's', '--message', 'hi', '--wait', '--timeout', '30']).removedFlagErrors).toEqual([]);
    expect(parseArgs(['tunnel', 'start', '--provider', 'cloudflare', '--mode', 'quick', '--dry-run']).removedFlagErrors).toEqual([]);
    expect(parseArgs(['logs', '--lines', '20', '--no-follow']).removedFlagErrors).toEqual([]);
    expect(parseArgs(['--port', '8080']).command).toBe('serve');
    expect(parseArgs(['serve', '--hostname', 'h', '--port', '3000', '--json', '--quiet']).removedFlagErrors).toEqual([]);
  });

  it('parses explicit connect-url server overrides', () => {
    const parsed = parseArgs(['connect-url', '--server', 'https://openchamber.example.com', '--port', '3002']);

    expect(parsed.command).toBe('connect-url');
    expect(parsed.options.server).toBe('https://openchamber.example.com');
    expect(parsed.options.port).toBe(3002);
  });

  it('parses connect-url server-url alias', () => {
    const parsed = parseArgs(['connect-url', '--server-url=http://homebridge:3002']);

    expect(parsed.options.server).toBe('http://homebridge:3002');
  });

  it('parses connect-url --relay flag', () => {
    const parsed = parseArgs(['connect-url', '--relay', '--name', 'My laptop']);

    expect(parsed.command).toBe('connect-url');
    expect(parsed.options.relay).toBe(true);
    expect(parsed.options.name).toBe('My laptop');
  });

  it('parses connect-url api-only help', () => {
    const parsed = parseArgs(['connect-url', '--api-only', '--help']);

    expect(parsed.command).toBe('connect-url');
    expect(parsed.options.apiOnly).toBe(true);
    expect(parsed.helpRequested).toBe(true);
  });

  it('parses startup api-only option', () => {
    const parsed = parseArgs(['startup', 'enable', '--api-only', '--port', '3002']);

    expect(parsed.command).toBe('startup');
    expect(parsed.startupAction).toBe('enable');
    expect(parsed.options.apiOnly).toBe(true);
    expect(parsed.options.port).toBe(3002);
  });

  it('parses schedule commands and options', () => {
    const parsed = parseArgs([
      'schedule',
      'create',
      '--project',
      'proj_1',
      '--name',
      'Daily review',
      '--prompt',
      'Review the repo',
      '--model',
      'openai/gpt-5.5',
      '--daily',
      '09:30',
      '--timezone',
      'Europe/Kyiv',
    ]);

    expect(parsed.command).toBe('schedule');
    expect(parsed.scheduleAction).toBe('create');
    expect(parsed.options.project).toBe('proj_1');
    expect(parsed.options.name).toBe('Daily review');
    expect(parsed.options.prompt).toBe('Review the repo');
    expect(parsed.options.model).toBe('openai/gpt-5.5');
    expect(parsed.options.daily).toBe('09:30');
    expect(parsed.options.timezone).toBe('Europe/Kyiv');
  });

  it('parses goal-enabled scheduled task options', () => {
    const parsed = parseArgs([
      'schedule',
      'create',
      '--dir',
      '/repo',
      '--name',
      'Finish migration',
      '--prompt',
      'Complete and verify the migration',
      '--model',
      'openai/gpt-5.5',
      '--daily',
      '09:30',
      '--goal',
      '--goal-token-budget',
      '200000',
    ]);

    expect(parsed.options.goal).toBe(true);
    expect(parsed.options.goalTokenBudget).toBe('200000');
  });

  it('parses --target-session on schedule create and update only', () => {
    for (const action of ['create', 'update']) {
      const parsed = parseArgs(['schedule', action, '--target-session', 'ses_1']);
      expect(parsed.scheduleAction).toBe(action);
      expect(parsed.options.targetSession).toBe('ses_1');
      expect(parsed.removedFlagErrors).toEqual([]);
    }
    expect(parseArgs(['session', 'list', '--target-session', 'ses_1']).removedFlagErrors).toEqual([
      'Unknown option for session: --target-session (used by: schedule)',
    ]);
  });

  it('refuses --target-session without a value instead of dropping the target', () => {
    for (const argv of [
      ['schedule', 'create', '--target-session', '--daily', '09:30'],
      ['schedule', 'update', '--target-session', ''],
      ['schedule', 'update', '--target-session'],
    ]) {
      const parsed = parseArgs(argv);
      expect(parsed.options.targetSession).toBeUndefined();
      expect(parsed.removedFlagErrors).toEqual(['Missing value for --target-session.']);
    }
  });

  it('never takes the next word as the target after an empty inline --target-session=', () => {
    for (const argv of [
      ['schedule', '--target-session=', 'update', '--task', 't'],
      ['schedule', 'update', '--target-session=', 'ses_other', '--task', 't'],
    ]) {
      const parsed = parseArgs(argv);
      expect(parsed.scheduleAction).toBe('update');
      expect(parsed.options.targetSession).toBeUndefined();
      expect(parsed.removedFlagErrors).toEqual(['Missing value for --target-session.']);
    }
  });

  it.each(['run', 'list', 'status', 'delete', 'enable', 'disable'])('rejects --target-session on schedule %s', (action) => {
    const parsed = parseArgs(['schedule', action, '--task', 't', '--target-session', 'ses_1']);
    expect(parsed.removedFlagErrors).toEqual([
      `Unknown option for schedule ${action}: --target-session (used by: schedule create, schedule update)`,
    ]);
  });

  it.each(['name', 'prompt', 'model', 'agent', 'variant', 'daily', 'weekly', 'once', 'time', 'cron', 'timezone', 'goal-token-budget'])(
    'refuses schedule update with --%s given but no value',
    (flag) => {
      for (const argv of [
        ['schedule', 'update', '--task', 't', `--${flag}`, '--json'],
        ['schedule', 'update', '--task', 't', `--${flag}`],
        ['schedule', 'update', '--task', 't', `--${flag}=`],
      ]) {
        expect(parseArgs(argv).removedFlagErrors).toEqual([`Missing value for --${flag}.`]);
      }
    },
  );

  it('keeps missing-value handling unchanged outside schedule update', () => {
    expect(parseArgs(['schedule', 'update', '--task', 't']).removedFlagErrors).toEqual([]);
    expect(parseArgs(['schedule', 'create', '--prompt', '--json']).removedFlagErrors).toEqual([]);
    expect(parseArgs(['session', 'send', '--prompt', '--json']).removedFlagErrors).toEqual([]);
  });

  it('formats scheduled goal state compactly', () => {
    expect(formatGoal({})).toBe('goal:no');
    expect(formatGoal({ goalEnabled: true })).toBe('goal:yes');
    expect(formatGoal({ goalEnabled: true, goalTokenBudget: 200000 })).toBe('goal:yes budget:200000');
  });

  it('parses session create options', () => {
    const parsed = parseArgs([
      'session',
      'create',
      '--dir',
      '.',
      '--name',
      'Side task',
      '--prompt',
      'Investigate cache invalidation',
      '--model',
      'openai/gpt-5.5',
      '--worktree',
      'side-task',
      '--branch',
      'openchamber/side-task',
      '--base',
      'main',
      '--no-upstream',
    ]);

    expect(parsed.command).toBe('session');
    expect(parsed.sessionAction).toBe('create');
    expect(parsed.options.directory).toBe('.');
    expect(parsed.options.name).toBe('Side task');
    expect(parsed.options.prompt).toBe('Investigate cache invalidation');
    expect(parsed.options.model).toBe('openai/gpt-5.5');
    expect(parsed.options.worktree).toBe('side-task');
    expect(parsed.options.branch).toBe('openchamber/side-task');
    expect(parsed.options.startRef).toBe('main');
    expect(parsed.options.setUpstream).toBe(false);
  });

  it('parses control help command', () => {
    const parsed = parseArgs(['control', 'help']);
    expect(parsed.command).toBe('control');
    expect(parsed.controlAction).toBe('help');
  });

  it('builds session create payloads from CLI options', () => {
    expect(buildSessionCreatePayload({
      directory: '.',
      name: 'Side task',
      prompt: 'Investigate cache invalidation',
      model: 'openai/gpt-5.5',
      agent: 'build',
      worktree: 'side-task',
      branch: 'openchamber/side-task',
      startRef: 'main',
      setUpstream: true,
    })).toEqual({
      directory: '.',
      title: 'Side task',
      worktree: {
        name: 'side-task',
        branchName: 'openchamber/side-task',
        startRef: 'main',
      },
      prompt: 'Investigate cache invalidation',
      model: 'openai/gpt-5.5',
      agent: 'build',
      setUpstream: true,
    });
  });

  it('allows session create prompts without an explicit model', () => {
    expect(buildSessionCreatePayload({
      directory: '.',
      prompt: 'Investigate cache invalidation',
    })).toEqual({
      directory: '.',
      prompt: 'Investigate cache invalidation',
    });
  });

  it('builds goal-enabled session create payloads', () => {
    const parsed = parseArgs([
      'session',
      'create',
      '--dir',
      '/repo',
      '--prompt',
      'Finish and verify the migration',
      '--goal',
      '--goal-token-budget',
      '200000',
    ]);

    expect(buildSessionCreatePayload(parsed.options)).toEqual({
      directory: '/repo',
      prompt: 'Finish and verify the migration',
      goal: true,
      goalTokenBudget: 200000,
    });
  });

  it('validates session goal options before HTTP', () => {
    expect(() => buildSessionCreatePayload({ directory: '/repo', goal: true })).toThrow('--goal requires --prompt.');
    expect(() => buildSessionCreatePayload({
      directory: '/repo',
      prompt: 'Run',
      goalTokenBudget: '200000',
    })).toThrow('--goal-token-budget requires --goal.');
    for (const value of ['999', '1.5', '100000001', 'nope']) {
      expect(() => buildSessionCreatePayload({
        directory: '/repo',
        prompt: 'Run',
        goal: true,
        goalTokenBudget: value,
      })).toThrow('--goal-token-budget must be an integer from 1000 to 100000000.');
    }
  });

  it('parses session list filters', () => {
    const parsed = parseArgs(['session', 'list', '--dir', '/repo', '--limit', '5']);

    expect(parsed.command).toBe('session');
    expect(parsed.sessionAction).toBe('list');
    expect(parsed.options.directory).toBe('/repo');
    expect(parsed.options.limit).toBe(5);
  });

  it('parses session status and message options', () => {
    const status = parseArgs(['session', 'status', '--session', 'ses_123', '--dir', '/repo']);
    expect(status.sessionAction).toBe('status');
    expect(status.options.session).toBe('ses_123');
    expect(status.options.directory).toBe('/repo');

    const messages = parseArgs([
      'session',
      'messages',
      '--session',
      'ses_123',
      '--dir',
      '/repo',
      '--last',
      '--role',
      'assistant',
    ]);
    expect(messages.sessionAction).toBe('messages');
    expect(messages.options.last).toBe(true);
    expect(messages.options.role).toBe('assistant');

    const waiting = parseArgs([
      'session',
      'messages',
      '--session',
      'ses_123',
      '--dir',
      '/repo',
      '--wait',
      '--timeout',
      '30',
      '--last-assistant',
    ]);
    expect(waiting.options.wait).toBe(true);
    expect(waiting.options.timeout).toBe('30');
    expect(waiting.options.lastAssistant).toBe(true);

    const list = parseArgs(['session', 'list', '--dir', '/repo', '--with-status']);
    expect(list.options.withStatus).toBe(true);
  });

  it('parses session send and fork actions', () => {
    const send = parseArgs([
      'session', 'send', '--session', 'ses_123', '--dir', '/repo', '--prompt', 'Continue',
      '--goal', '--wait', '--last-assistant',
    ]);
    expect(send.sessionAction).toBe('send');
    expect(send.options).toMatchObject({
      session: 'ses_123',
      directory: '/repo',
      prompt: 'Continue',
      goal: true,
      wait: true,
      lastAssistant: true,
    });

    const fork = parseArgs([
      'session', 'fork', '--session', 'ses_123', '--dir', '/repo', '--message', 'msg_123',
      '--prompt', 'Try another approach',
    ]);
    expect(fork.sessionAction).toBe('fork');
    expect(fork.options.message).toBe('msg_123');
  });

  it('builds session send and fork prompt payloads', () => {
    expect(buildSessionPromptPayload({
      session: 'ses_123',
      directory: '/repo',
      prompt: 'Continue',
      model: 'openai/gpt-5.5',
      agent: 'build',
      goal: true,
      goalTokenBudget: '200000',
    }, 'send')).toEqual({
      directory: '/repo',
      prompt: 'Continue',
      model: 'openai/gpt-5.5',
      agent: 'build',
      goal: true,
      goalTokenBudget: 200000,
    });
    expect(buildSessionPromptPayload({
      session: 'ses_123',
      directory: '/repo',
      message: 'msg_123',
      prompt: 'Try another approach',
    }, 'fork')).toEqual({
      directory: '/repo',
      messageId: 'msg_123',
      prompt: 'Try another approach',
    });
  });

  it('exits non-zero when a wait ends on a session that waits for the user', async () => {
    const originalFetch = globalThis.fetch;
    const originalExitCode = process.exitCode;
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    let type = 'waiting';
    globalThis.fetch = async () => createMockJsonResponse({ sessionStatus: { type }, messages: [] });
    const run = (extra) => sessionCommand({ session: 'ses_1', directory: '/repo', port: 45677, ...extra }, 'messages');
    try {
      await run({ wait: true, json: true });
      expect(process.exitCode).toBe(1);
      expect(stderr).not.toHaveBeenCalled();

      process.exitCode = undefined;
      await run({ wait: true, quiet: true });
      expect(process.exitCode).toBe(1);
      expect(stderr).toHaveBeenCalledWith('Session is waiting for the user and has not finished.\n');

      process.exitCode = undefined;
      await run({});
      expect(process.exitCode).toBeUndefined();

      type = 'idle';
      await run({ wait: true, quiet: true });
      expect(process.exitCode).toBeUndefined();
    } finally {
      globalThis.fetch = originalFetch;
      process.exitCode = originalExitCode;
      stdout.mockRestore();
      stderr.mockRestore();
    }
  });

  it('validates session message selectors before HTTP', async () => {
    await expect(sessionCommand({ session: 'ses_123', directory: '/repo', all: true, last: true }, 'messages'))
      .rejects.toThrow('--all cannot be combined with --last or --limit.');
    await expect(sessionCommand({ session: 'ses_123', directory: '/repo', role: 'tool' }, 'messages'))
      .rejects.toThrow('--role must be one of: all, user, assistant.');
    await expect(sessionCommand({ session: 'ses_123' }, 'status'))
      .rejects.toThrow('Missing required --dir.');
    await expect(sessionCommand({ session: 'ses_123', directory: '/repo', timeout: '30' }, 'messages'))
      .rejects.toThrow('--timeout requires --wait.');
    await expect(sessionCommand({ directory: '/repo', lastAssistant: true }, 'create'))
      .rejects.toThrow('--last-assistant requires --wait for session create.');
    await expect(sessionCommand({ directory: '/repo', timeout: '30' }, 'create'))
      .rejects.toThrow('--timeout requires --wait.');
    await expect(sessionCommand({ session: 'ses_123', directory: '/repo', wait: true, timeout: '30s' }, 'messages'))
      .rejects.toThrow('--timeout must be a whole number of seconds from 1 to 86400.');
    await expect(sessionCommand({ session: 'ses_123', directory: '/repo' }, 'send'))
      .rejects.toThrow('Missing required --prompt.');
    await expect(sessionCommand({ session: 'ses_123', directory: '/repo', prompt: 'Run', message: 'msg_1' }, 'send'))
      .rejects.toThrow('--message is only valid for session fork.');
    await expect(sessionCommand({ session: 'ses_123', directory: '/repo', prompt: 'Run', lastAssistant: true }, 'fork'))
      .rejects.toThrow('--last-assistant requires --wait for session fork.');
  });

  it('parses models command', () => {
    const parsed = parseArgs(['models', '--json']);

    expect(parsed.command).toBe('models');
    expect(parsed.options.json).toBe(true);
  });

  it('parses projects command', () => {
    const parsed = parseArgs(['projects', '--json']);

    expect(parsed.command).toBe('projects');
    expect(parsed.options.json).toBe(true);
  });

  it('formats projects compactly', () => {
    expect(formatProjectLine({
      id: 'path_repo',
      label: 'Openchamber',
      path: '/repo/openchamber',
    })).toBe('- `Openchamber` — `path_repo` — `/repo/openchamber`');
  });

  it('formats model defaults and favorites compactly', () => {
    expect(formatModelsOutput({
      defaultModel: 'opencode-go/deepseek-v4-flash',
      defaultAgent: 'build',
      favoriteModels: [
        { providerID: 'openai', modelID: 'gpt-5.5' },
        { providerID: 'opencode-go', modelID: 'deepseek-v4-pro' },
      ],
      recentModels: [
        { providerID: 'zai-coding-plan', modelID: 'glm-5.2' },
      ],
    })).toBe('Default: `opencode-go/deepseek-v4-flash` / `build`\n\nFavorites:\n- `openai/gpt-5.5`\n- `opencode-go/deepseek-v4-pro`\n\nRecent:\n- `zai-coding-plan/glm-5.2`\n');
  });

  it('formats compact session list lines', () => {
    expect(formatSessionLine({
      title: 'Default model smoke test',
      agent: 'build',
      directory: '/repo',
      model: { providerID: 'opencode-go', id: 'deepseek-v4-flash', variant: 'default' },
    })).toBe('- `Default model smoke test` — `opencode-go/deepseek-v4-flash`, `build` — `/repo`');
    expect(formatSessionLine({
      title: 'Working session',
      agent: 'build',
      directory: '/repo',
      model: { providerID: 'openai', id: 'gpt-5.4-mini' },
      status: { type: 'busy' },
    })).toContain('status:busy');
  });

  it('parses tunnel auto-start server options', () => {
    const parsed = parseArgs(['tunnel', 'start', '--port', '3002', '--api-only', '--lan', '--ui-password', 'secret']);

    expect(parsed.command).toBe('tunnel');
    expect(parsed.subcommand).toBe('start');
    expect(parsed.options.port).toBe(3002);
    expect(parsed.options.apiOnly).toBe(true);
    expect(parsed.options.host).toBe('0.0.0.0');
    expect(parsed.options.uiPassword).toBe('secret');
  });

  it('maps --lan to wildcard bind host', () => {
    const parsed = parseArgs(['serve', '--lan', '--port', '3002']);

    expect(parsed.options.host).toBe('0.0.0.0');
    expect(parsed.options.lan).toBe(true);
  });

  it('supports --hostname as top-level bind alias', () => {
    const parsed = parseArgs(['serve', '--hostname', '0.0.0.0']);

    expect(parsed.options.host).toBe('0.0.0.0');
  });

  it('keeps --hostname for tunnel commands', () => {
    const parsed = parseArgs(['tunnel', 'start', '--hostname', 'app.example.com']);

    expect(parsed.options.hostname).toBe('app.example.com');
    expect(parsed.options.host).toBeUndefined();
  });
});

describe('cli API target resolution', () => {
  it('uses an explicit port without discovery', async () => {
    await expect(resolveTargetPort(
      { explicitPort: true, port: 4567 },
      {
        discoverDesktopInstance: async () => { throw new Error('should not discover desktop'); },
        discoverLifecycleInstances: async () => { throw new Error('should not discover lifecycle'); },
      },
    )).resolves.toBe(4567);
  });

  it('prefers a desktop instance when no port is explicit', async () => {
    await expect(resolveTargetPort({}, {
      discoverDesktopInstance: async () => ({ port: 4500 }),
      discoverLifecycleInstances: async () => [{ port: 3001 }],
      isServerHealthReady: async () => false,
    })).resolves.toBe(4500);
  });

  it('uses the only discovered lifecycle instance', async () => {
    await expect(resolveTargetPort({}, {
      discoverDesktopInstance: async () => null,
      discoverLifecycleInstances: async () => [{ port: 3002 }],
      isServerHealthReady: async () => false,
    })).resolves.toBe(3002);
  });

  it('uses healthy default port when discovery finds no instances', async () => {
    await expect(resolveTargetPort({}, {
      discoverDesktopInstance: async () => null,
      discoverLifecycleInstances: async () => [],
      isServerHealthReady: async (port) => port === 3000,
    })).resolves.toBe(3000);
  });

  it('fails when multiple non-default instances are running', async () => {
    await expect(resolveTargetPort({}, {
      discoverDesktopInstance: async () => null,
      discoverLifecycleInstances: async () => [{ port: 3001 }, { port: 3002 }],
      isServerHealthReady: async () => false,
    })).rejects.toThrow('Multiple OpenChamber instances are running');
  });
});

describe('network-exposed auth validation', () => {
  it('allows loopback without a UI password', () => {
    expect(() => assertAuthenticatedNetworkExposure({ host: '127.0.0.1' })).not.toThrow();
    expect(() => assertAuthenticatedNetworkExposure({ host: 'localhost' })).not.toThrow();
    expect(() => assertAuthenticatedNetworkExposure({ host: '::1' })).not.toThrow();
  });

  it('requires a UI password for LAN and wildcard bind hosts', () => {
    expect(() => assertAuthenticatedNetworkExposure({ host: '0.0.0.0' })).toThrow(/refuses to bind/);
    expect(() => assertAuthenticatedNetworkExposure({ host: '192.168.1.10' })).toThrow(/refuses to bind/);
  });

  it('allows network-exposed bind hosts with a UI password', () => {
    expect(() => assertAuthenticatedNetworkExposure({ host: '0.0.0.0', uiPassword: 'secret' })).not.toThrow();
  });

  it('allows explicit unsafe LAN override from process env only', () => {
    const previous = process.env.OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN;
    process.env.OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN = 'true';
    try {
      expect(() => assertAuthenticatedNetworkExposure({ host: '0.0.0.0' })).not.toThrow();
    } finally {
      if (typeof previous === 'string') {
        process.env.OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN = previous;
      } else {
        delete process.env.OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN;
      }
    }
  });
});

describe('serve UI password resolution', () => {
  it('keeps a configured password untouched', () => {
    expect(resolveServeUiPassword({ uiPassword: 'secret', explicitUiPassword: true }))
      .toEqual({ password: 'secret', generated: false });
  });

  it('generates a password for an explicit --ui-password flag without a value', () => {
    const resolved = resolveServeUiPassword({ uiPassword: '', explicitUiPassword: true });
    expect(resolved.generated).toBe(true);
    expect(typeof resolved.password).toBe('string');
    expect(resolved.password.length).toBe(16);
  });

  it('does not generate a password when the flag is absent', () => {
    expect(resolveServeUiPassword({ uiPassword: undefined, explicitUiPassword: false }))
      .toEqual({ password: undefined, generated: false });
  });

  it('generates passwords from an ambiguity-free charset', () => {
    const resolved = resolveServeUiPassword({ uiPassword: '', explicitUiPassword: true });
    expect(resolved.password).toMatch(/^[A-HJ-NP-Za-km-z2-9]{16}$/);
    expect(resolved.password).not.toMatch(/[0O1Il]/);
  });

  it('generates distinct passwords on repeated calls', () => {
    const a = generateUiPassword();
    const b = generateUiPassword();
    expect(a).not.toBe(b);
  });

  it('parses --ui-password without a value as explicit but empty', () => {
    const parsed = parseArgs(['serve', '--ui-password']);
    expect(parsed.options.explicitUiPassword).toBe(true);
    expect(parsed.options.uiPassword).toBe('');
  });
});

describe('serve host resolution', () => {
  it('uses OPENCHAMBER_HOST when --host is not provided', () => {
    const previous = { OPENCHAMBER_HOST: process.env.OPENCHAMBER_HOST, [INJECTED_ENV_KEY]: process.env[INJECTED_ENV_KEY] };
    delete process.env[INJECTED_ENV_KEY];
    process.env.OPENCHAMBER_HOST = '192.0.2.20';
    try {
      expect(resolveServeHost(undefined)).toBe('192.0.2.20');
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('ignores an OPENCHAMBER_HOST that OpenChamber put into the shell', () => {
    const previous = { OPENCHAMBER_HOST: process.env.OPENCHAMBER_HOST, [INJECTED_ENV_KEY]: process.env[INJECTED_ENV_KEY] };
    delete process.env[INJECTED_ENV_KEY];
    delete process.env.OPENCHAMBER_HOST;
    assignInjectedEnv(process.env, { OPENCHAMBER_HOST: '0.0.0.0' });
    try {
      expect(resolveServeHost(undefined)).toBe('127.0.0.1');
      expect(resolveServeHost('192.0.2.21')).toBe('192.0.2.21');
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('prefers explicit --host over OPENCHAMBER_HOST', () => {
    const previous = process.env.OPENCHAMBER_HOST;
    process.env.OPENCHAMBER_HOST = '192.0.2.20';
    try {
      expect(resolveServeHost('192.0.2.21')).toBe('192.0.2.21');
    } finally {
      if (typeof previous === 'string') {
        process.env.OPENCHAMBER_HOST = previous;
      } else {
        delete process.env.OPENCHAMBER_HOST;
      }
    }
  });
});

describe('tunnel commands', () => {
  // A start dry run that would start a server runs its checks, the OpenCode CLI lookup among them.
  beforeEach(() => vi.stubEnv('OPENCODE_BINARY', process.execPath));
  afterEach(() => vi.unstubAllEnvs());

  it('allows tunnel profile migration before command options are initialized', async () => {
    await withTempOpenChamberDataDir(async () => {
      const store = ensureTunnelProfilesMigrated();

      expect(store).toEqual({ version: 1, profiles: [] });
    });
  });

  it('includes ngrok in fallback tunnel providers when no server is reachable', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = await allocateLoopbackPort();
      const output = await captureStdout(async () => {
        await commands.tunnel({ json: true, explicitPort: true, port }, 'providers');
      });

      const body = JSON.parse(output);
      expect(body.source).toBe('fallback');
      expect(body.providers.map((entry) => entry.provider)).toContain('ngrok');
    });
  });

  it('supports ngrok quick dry-run with an explicit port', async () => {
    await withTempOpenChamberDataDir(async () => {
      const output = await captureStdout(async () => {
        await commands.tunnel({
          json: true,
          dryRun: true,
          explicitPort: true,
          port: await allocateLoopbackPort(),
          provider: 'ngrok',
          mode: 'quick',
        }, 'start');
      });

      const body = JSON.parse(output);
      expect(body).toEqual(expect.objectContaining({
        ok: true,
        dryRun: true,
        provider: 'ngrok',
        mode: 'quick',
      }));
    });
  });

  it('starts Tailscale in its own first mode, Serve, when no mode is given', async () => {
    await withTempOpenChamberDataDir(async () => {
      const output = await captureStdout(async () => {
        await commands.tunnel({
          json: true,
          dryRun: true,
          explicitPort: true,
          port: await allocateLoopbackPort(),
          provider: 'tailscale',
          httpsPort: 8443,
        }, 'start');
      });

      expect(JSON.parse(output)).toEqual(expect.objectContaining({
        provider: 'tailscale',
        mode: 'serve',
        httpsPort: 8443,
      }));
    });
  });

  it.each([
    { args: ['stop', '--dry-run'], json: (port) => ({ ok: true, dryRun: true, instances: [{ port }] }), exitCode: undefined, writes: [] },
    { args: ['start', '--dry-run'], json: () => ({ ok: true, dryRun: true, provider: 'cloudflare', mode: 'quick' }), exitCode: undefined, writes: [] },
    { args: ['stop'], json: (port) => ({ status: 'error', instances: [{ port, error: 'stop 404' }] }), exitCode: EXIT_CODE.GENERAL_ERROR, writes: ['POST /api/openchamber/tunnel/stop'] },
    { args: ['status'], json: (port) => ({ status: 'error', instances: [{ port, error: 'status 404' }] }), exitCode: EXIT_CODE.GENERAL_ERROR, writes: [] },
    { args: ['ready'], json: (port) => ({ status: 'error', instances: [{ port, error: 'check 404' }] }), exitCode: EXIT_CODE.GENERAL_ERROR, writes: [] },
  ])('tunnel $args --json on an instance that refuses tunnel requests', async ({ args, json, exitCode, writes }) => {
    const originalExitCode = process.exitCode;
    await withTempOpenChamberDataDir(async () => {
      const server = await startRegisteredMockServer();
      try {
        const output = await runTunnelCommand([...args, '--port', String(server.port), '--json']);

        expect(JSON.parse(output)).toMatchObject(json(server.port));
        expect(process.exitCode).toBe(exitCode);
        expect(server.requests.filter((request) => !request.startsWith('GET '))).toEqual(writes);
      } finally {
        process.exitCode = originalExitCode;
        await server.close();
      }
    });
  });

  it.each([
    ['a port the desktop app uses', () => startMockOpenChamberServer({ runtime: 'desktop' }), (port) => `Port ${port} is used by OpenChamber Desktop app. Tunnel attach requires a CLI instance from \`openchamber serve\`.`],
    ['a port another program holds', async () => {
      const listener = net.createServer((socket) => socket.destroy());
      await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
      return { port: listener.address().port, close: () => new Promise((resolve) => listener.close(resolve)) };
    }, (port) => `Port ${port} is already in use by another process.`],
    ['an auto-start while OPENCHAMBER_UI_PASSWORD_FILE is set', async () => {
      vi.stubEnv('OPENCHAMBER_UI_PASSWORD_FILE', '/run/secrets/openchamber_ui_password');
      return { port: await allocateLoopbackPort(), close: async () => {} };
    }, () => 'Tunnel start cannot auto-start a server with OPENCHAMBER_UI_PASSWORD_FILE.'],
  ])('tunnel start --dry-run refuses %s as the real start does', async (_target, setup, message) => {
    await withTempOpenChamberDataDir(async () => {
      const target = await setup();
      try {
        await expect(runTunnelCommand(['start', '--port', String(target.port), '--dry-run'])).rejects.toThrow(message(target.port));
      } finally {
        await target.close();
      }
    });
  });
});

describe('tunnel dry runs and the data folder', () => {
  beforeEach(() => vi.stubEnv('OPENCODE_BINARY', process.execPath));
  afterEach(() => vi.unstubAllEnvs());

  const readFolder = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).map((entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(dir, file), entry.isFile() ? fs.readFileSync(file, 'utf8') : null];
  }));

  // A refusal is a valid preview here: a stop has nothing to stop. Only the folder matters.
  const previewAll = async (port) => {
    const portFlags = ['--port', String(port), '--json', '--dry-run'];
    const start = await runTunnelCommand(['start', ...portFlags]);
    await runTunnelCommand(['start', '--json', '--dry-run']).catch(() => undefined);
    await expect(runTunnelCommand(['stop', ...portFlags])).rejects.toThrow(`No running OpenChamber instance found on port ${port}.`);
    await expect(runTunnelCommand(['stop', '--all', '--json', '--dry-run'])).rejects.toThrow('No running OpenChamber instance found.');
    await expect(runTunnelCommand(['status', ...portFlags])).rejects.toThrow('No running OpenChamber instance found');
    await runTunnelCommand(['providers', ...portFlags]);
    await runTunnelCommand(['doctor', ...portFlags]);
    expect(JSON.parse(start)).toMatchObject({ status: 'ok', ok: true, dryRun: true });
  };

  it('leave a fresh data folder empty', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      await previewAll(await allocateLoopbackPort());

      expect(readFolder(dir)).toEqual({});
    });
  });

  it('leave stale registry records that an ordinary lookup removes', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      const exited = spawn(process.execPath, ['-e', '']);
      await new Promise((resolve) => exited.once('exit', resolve));
      const deadPort = await allocateLoopbackPort();
      fs.writeFileSync(await getPidFilePath(deadPort), String(exited.pid));
      fs.writeFileSync(await getInstanceFilePath(deadPort), JSON.stringify({ port: deadPort }));
      const unreadablePort = await allocateLoopbackPort();
      fs.writeFileSync(await getPidFilePath(unreadablePort), '');
      fs.writeFileSync(await getInstanceFilePath(unreadablePort), JSON.stringify({ port: unreadablePort }));
      const desktop = await startRegisteredMockServer({ runtime: 'desktop' });
      try {
        const before = readFolder(dir);
        expect(Object.keys(before)).toHaveLength(7);
        await previewAll(deadPort);
        expect(readFolder(dir)).toEqual(before);

        await discoverRunningInstances();
        expect(readFolder(dir)).toEqual({ run: null });
      } finally {
        await desktop.close();
      }
    });
  });
});

describe('CLI HTTP helpers', () => {
  it('sends one typed request to the shared control endpoint', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options = {}) => {
      expect(new URL(String(url)).pathname).toBe('/api/openchamber/control');
      expect(options.method).toBe('POST');
      expect(JSON.parse(options.body)).toEqual({
        action: 'session.status',
        input: { sessionId: 'ses_1', directory: '/repo' },
      });
      return createMockJsonResponse({ status: 'ok', sessionStatus: { type: 'idle' } });
    };
    try {
      await expect(requestControlAction(45677, 'session.status', {
        sessionId: 'ses_1',
        directory: '/repo',
      })).resolves.toEqual({ status: 'ok', sessionStatus: { type: 'idle' } });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('keeps parsed CLI options out of fetch', async () => {
    const originalFetch = globalThis.fetch;
    let init;
    globalThis.fetch = async (_url, options = {}) => {
      init = options;
      return createMockJsonResponse({ status: 'ok' });
    };
    try {
      await requestControlAction(45677, 'session.status', { sessionId: 'ses_1', directory: '/repo' }, {
        session: 'ses_1',
        directory: '/repo',
        json: true,
        uiPassword: 'secret',
      });
      expect(Object.keys(init).filter((key) => init[key] !== undefined).sort()).toEqual(['body', 'headers', 'method', 'signal']);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('reports the enabled state the server saved and fails when it did not change', async () => {
    const originalFetch = globalThis.fetch;
    let saved = { task: { id: 'loop:user:mine', name: 'mine', enabled: true }, enabled: true };
    globalThis.fetch = async () => createMockJsonResponse(saved);
    const options = { port: 45680, explicitPort: true, directory: '/repo', task: 'loop:user:mine', json: true };
    try {
      const output = await captureStdout(() => scheduleCommand(options, 'enable'));
      expect(JSON.parse(output)).toMatchObject(saved);

      saved = { task: { id: 'loop:user:mine', name: 'mine', enabled: false }, enabled: false };
      await expect(scheduleCommand(options, 'enable')).rejects.toThrow('mine is still disabled.');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  describe('schedule create and update requests', () => {
    const savedTask = { id: 'task_1', name: 'Review', execution: {}, schedule: { kind: 'cron', cron: '0 9 * * *' } };

    // Runs one schedule action with real parsed defaults and returns the posted bodies and stdout.
    const runSchedule = async (argv, respond = () => createMockJsonResponse({ task: savedTask, created: true, updated: true })) => {
      const originalFetch = globalThis.fetch;
      const requests = [];
      globalThis.fetch = async (_url, init = {}) => {
        requests.push(JSON.parse(init.body));
        return respond();
      };
      try {
        const parsed = parseArgs(['schedule', ...argv, '--port', '45681']);
        const output = await captureStdout(() => scheduleCommand(parsed.options, parsed.scheduleAction));
        return { requests, output };
      } finally {
        globalThis.fetch = originalFetch;
      }
    };

    it('sends a target on create only when one is given, and no model with it', async () => {
      const base = ['create', '--dir', '/repo', '--name', 'Review', '--prompt', 'p', '--cron', '0 9 * * *', '--json'];
      const plain = await runSchedule([...base, '--model', 'openai/gpt-5.5']);
      expect(plain.requests[0].input).not.toHaveProperty('targetSessionId');

      const targeted = await runSchedule([...base, '--target-session', 'ses_1']);
      expect(targeted.requests[0].action).toBe('schedule.create');
      expect(targeted.requests[0].input.targetSessionId).toBe('ses_1');
      expect(targeted.requests[0].input).not.toHaveProperty('model');
    });

    it('scopes target-session model inheritance to create in the help', async () => {
      const output = await captureStdout(() => scheduleCommand({}, 'help'));
      expect(output).toContain('required on create without --target-session');
      expect(output).toMatch(/On create,\s+without --model or --agent it keeps the session's own/);
      expect(output).toMatch(/Retargeting with update\s+keeps the task's stored model and agent/);
    });

    it('updates only the fields given and prints JSON only', async () => {
      const { requests, output } = await runSchedule(['update', '--dir', '/repo', '--task', 'task_1', '--prompt', 'New prompt', '--json']);
      expect(requests).toEqual([
        { action: 'schedule.update', input: { directory: '/repo', taskId: 'task_1', prompt: 'New prompt' } },
      ]);
      expect(JSON.parse(output)).toEqual({ status: 'ok', task: savedTask, updated: true });
    });

    it('passes target, disabled and goal flags on update when they are given', async () => {
      const { requests } = await runSchedule([
        'update', '--dir', '/repo', '--task', 'task_1', '--target-session', 'ses_2',
        '--disabled', '--goal', '--goal-token-budget', '5000', '--json',
      ]);
      expect(requests[0].input).toEqual({
        directory: '/repo', taskId: 'task_1', targetSessionId: 'ses_2', disabled: true, goal: true, goalTokenBudget: 5000,
      });
    });

    it('refuses an update without --task before any request', async () => {
      const originalFetch = globalThis.fetch;
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy;
      try {
        const parsed = parseArgs(['schedule', 'update', '--dir', '/repo', '--prompt', 'p', '--port', '45681']);
        await expect(scheduleCommand(parsed.options, 'update')).rejects.toThrow('Missing required --task.');
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('prints only the saved task id with --quiet', async () => {
      const { output } = await runSchedule(['update', '--dir', '/repo', '--task', 'task_1', '--name', 'Review', '--quiet']);
      expect(output).toBe('task_1\n');
    });

    it.each([true, false])('prints a framed human summary of the saved task with TTY=%s', async (isTTY) => {
      const descriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
      Object.defineProperty(process.stdout, 'isTTY', { configurable: true, value: isTTY });
      try {
        const { output } = await runSchedule(['update', '--dir', '/repo', '--task', 'task_1', '--cron', '0 9 * * *']);
        expect(output).toContain('Scheduled Task Updated');
        expect(output).toContain('Review');
        expect(output).toContain('id: task_1; goal:no; cron 0 9 * * *');
        expect(output).toContain('updated');
      } finally {
        if (descriptor) Object.defineProperty(process.stdout, 'isTTY', descriptor);
        else delete process.stdout.isTTY;
      }
    });

    it('passes a refused update through with the server message', async () => {
      const message = 'This task comes from /repo/.agents/loops/x.md; change that file instead';
      await expect(runSchedule(
        ['update', '--dir', '/repo', '--task', 'loop:x', '--prompt', 'p', '--json'],
        () => ({ ...createMockJsonResponse({ error: message }, false), status: 400 }),
      )).rejects.toMatchObject({ message, exitCode: EXIT_CODE.USAGE_ERROR });
    });
  });

  it.each(['oc_ui_session', 'oc_ui_session_3000'])('retries UI-authenticated API requests with the %s cookie', async (cookieName) => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45678;
      fs.writeFileSync(await getInstanceFilePath(port), JSON.stringify({ port, uiPassword: 'secret' }, null, 2));
      const originalFetch = globalThis.fetch;
      const calls = [];
      globalThis.fetch = async (url, options = {}) => {
        calls.push({ url: String(url), options });
        if (String(url).endsWith('/auth/session')) {
          expect(JSON.parse(options.body)).toEqual({ password: 'secret' });
          return {
            ok: true,
            headers: { get: (name) => name.toLowerCase() === 'set-cookie' ? `${cookieName}=session-token; Path=/; HttpOnly` : null },
            json: async () => ({ authenticated: true }),
          };
        }
        if (options.headers?.Cookie === `${cookieName}=session-token`) {
          return createMockJsonResponse({ ok: true });
        }
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'UI authentication required', locked: true }),
        };
      };

      try {
        const { response, body } = await requestJson(port, '/api/openchamber/tunnel/start', {
          method: 'POST',
          body: JSON.stringify({ provider: 'ngrok', mode: 'quick' }),
        });

        expect(response.ok).toBe(true);
        expect(body).toEqual({ ok: true });
        expect(calls.at(-1).options.headers.Cookie).toBe(`${cookieName}=session-token`);
        expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
          '/api/openchamber/tunnel/start',
          '/auth/session',
          '/api/openchamber/tunnel/start',
        ]);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it.each(['oc_ui_session', 'oc_ui_session_3000'])('uses the stored password and getSetCookie for %s', async (cookieName) => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45679;
      fs.writeFileSync(await getInstanceFilePath(port), JSON.stringify({ port, uiPassword: 'stored-secret' }, null, 2));
      const originalFetch = globalThis.fetch;
      globalThis.fetch = async (url, options = {}) => {
        if (String(url).endsWith('/auth/session')) {
          expect(JSON.parse(options.body)).toEqual({ password: 'stored-secret' });
          return {
            ok: true,
            headers: { getSetCookie: () => [`${cookieName}=session-token; Path=/; HttpOnly`] },
            json: async () => ({ authenticated: true }),
          };
        }
        if (options.headers?.Cookie === `${cookieName}=session-token`) {
          return createMockJsonResponse({ ok: true });
        }
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'UI authentication required', locked: true }),
        };
      };

      try {
        const { response, body } = await requestJson(port, '/api/openchamber/scheduled-tasks/status', {
          uiPassword: 'stale-env-secret',
          explicitUiPassword: false,
        });

        expect(response.ok).toBe(true);
        expect(body).toEqual({ ok: true });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it('authenticates desktop-local API requests with the stored client token', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      const port = 57123;
      fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
        desktopLocalPort: port,
        desktopLocalClientToken: 'oc_client_test',
      }, null, 2));
      const originalFetch = globalThis.fetch;
      globalThis.fetch = async (_url, options = {}) => {
        if (options.headers?.Authorization === 'Bearer oc_client_test') {
          return createMockJsonResponse({ ok: true });
        }
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'Client authentication required', locked: true }),
        };
      };

      try {
        const { response, body } = await requestJson(port, '/api/openchamber/scheduled-tasks/status');

        expect(response.ok).toBe(true);
        expect(body).toEqual({ ok: true });
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });
});

describe('cli entry detection', () => {
  const modulePath = '/tmp/openchamber/bin/cli.js';
  const moduleUrl = pathToFileURL(modulePath).href;

  it('resolves symlinked entry paths before comparing', () => {
    const symlinkPath = '/usr/local/bin/openchamber';
    const realpath = (filePath) => {
      if (filePath === path.resolve(symlinkPath)) {
        return modulePath;
      }
      return filePath;
    };

    expect(isModuleCliExecution(symlinkPath, moduleUrl, realpath)).toBe(true);
  });

  it('falls back to resolved paths when realpath fails', () => {
    const realpath = () => {
      throw new Error('realpath unavailable');
    };

    expect(isModuleCliExecution(modulePath, moduleUrl, realpath)).toBe(true);
  });

  it('returns false for non-matching entry path', () => {
    expect(isModuleCliExecution('/tmp/other-cli.js', moduleUrl)).toBe(false);
  });

  it('returns false for empty entry path', () => {
    expect(isModuleCliExecution('', moduleUrl)).toBe(false);
  });

  it('returns false when module url is not provided', () => {
    expect(isModuleCliExecution(modulePath)).toBe(false);
  });

  it('accepts wrapper binary name fallback when requested', () => {
    const wrapperPath = '/home/user/.local/bin/openchamber';
    expect(isModuleCliExecution(wrapperPath, moduleUrl, undefined, 'openchamber')).toBe(true);
  });

  it('normalizes direct paths when realpath fails', () => {
    const unresolvedPath = './packages/web/bin/cli.js';
    const realpath = () => {
      throw new Error('no symlink resolution');
    };

    expect(normalizeCliEntryPath(unresolvedPath, realpath)).toBe(path.resolve(unresolvedPath));
  });
});

describe('isOpenchamberCmdline', () => {
  it('accepts OpenChamber CLI and daemon cmdlines', () => {
    expect(isOpenchamberCmdline('node /x/@openchamber/web/bin/cli.js serve')).toBe(true);
    expect(isOpenchamberCmdline('node /x/@openchamber/web/server/index.js --port 9090')).toBe(true);
    expect(isOpenchamberCmdline('bun /home/u/projects/openchamber/packages/web/server/index.js --port 3001')).toBe(true);
  });

  it('rejects recycled and unrelated processes (issue #1721)', () => {
    expect(isOpenchamberCmdline('node /home/herjarsa/npm-global/bin/agentmemory')).toBe(false);
    expect(isOpenchamberCmdline('node /usr/lib/node_modules/npm/bin/npm-cli.js install')).toBe(false);
    expect(isOpenchamberCmdline('')).toBe(false);
    expect(isOpenchamberCmdline(null)).toBe(false);
  });
});

describe('isOpenchamberProcessRunning', () => {
  it('returns false for a dead PID', () => {
    expect(isOpenchamberProcessRunning(2147483646)).toBe(false);
  });

  // Identity verification is available on Linux (/proc) and macOS (ps); on those
  // platforms a live but unrelated process (a recycled stale PID) must read as
  // not-running so it can't trip the "already running" guard (issue #1721).
  it.skipIf(process.platform !== 'linux' && process.platform !== 'darwin')(
    'returns false for a live non-OpenChamber PID',
    async () => {
      const child = spawn('sleep', ['30'], { stdio: 'ignore' });
      try {
        await new Promise((resolve) => setTimeout(resolve, 150));
        expect(isOpenchamberProcessRunning(child.pid)).toBe(false);
      } finally {
        child.kill('SIGKILL');
      }
    }
  );
});

describe('lifecycle instance discovery', () => {
  it('does not attribute a desktop runtime response to a different explicit port', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ desktopLocalPort: 57123 }, null, 2));

      const instance = await discoverOpenChamberInstanceOnPort(3003, {
        fetchImpl: async () => createMockJsonResponse({ runtime: 'desktop', pid: 934 }),
      });

      expect(instance).toBeNull();
    });
  });

  it('attributes a desktop runtime response to its configured desktop port', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ desktopLocalPort: 57123 }, null, 2));

      const instance = await discoverOpenChamberInstanceOnPort(57123, {
        fetchImpl: async () => createMockJsonResponse({ runtime: 'desktop', pid: 934 }),
      });

      expect(instance).toEqual(expect.objectContaining({
        port: 57123,
        pid: 934,
        runtime: 'desktop',
      }));
    });
  });

  it('does not mark tunnel attachability as desktop for a different explicit port', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ desktopLocalPort: 57123 }, null, 2));
      const originalFetch = globalThis.fetch;
      globalThis.fetch = async () => createMockJsonResponse({ runtime: 'desktop', pid: 934 });
      try {
        const attachability = await inspectTunnelAttachability(3004, { requireHealthy: false });

        expect(attachability.reason).not.toBe('desktop');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  it('keeps pid and instance files when live port probe confirms a cmdline mismatch', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45123;
      const pid = 12345;
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      fs.writeFileSync(pidFile, String(pid));
      fs.writeFileSync(instanceFile, JSON.stringify({ port, launchMode: 'daemon', startedAt: 123 }, null, 2));

      const instances = await discoverRunningInstances({
        fetchImpl: async () => createMockJsonResponse({ runtime: 'web', pid }),
        getOpenchamberProcessState: () => 'mismatched',
      });

      expect(instances).toEqual([
        expect.objectContaining({ port, pid, runtime: 'web', source: 'registry+probe' }),
      ]);
      expect(fs.existsSync(pidFile)).toBe(true);
      expect(fs.existsSync(instanceFile)).toBe(true);
    });
  });

  it('removes stale pid and instance files when a cmdline mismatch is not confirmed by live probe', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45124;
      const pid = 12346;
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      fs.writeFileSync(pidFile, String(pid));
      fs.writeFileSync(instanceFile, JSON.stringify({ port, launchMode: 'daemon' }, null, 2));

      const instances = await discoverRunningInstances({
        fetchImpl: async () => createMockJsonResponse(null, false),
        getOpenchamberProcessState: () => 'mismatched',
      });

      expect(instances).toEqual([]);
      expect(fs.existsSync(pidFile)).toBe(false);
      expect(fs.existsSync(instanceFile)).toBe(false);
    });
  });

  it('preserves matched pid and instance files when the recorded port probe is inconclusive', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45126;
      const pid = 12347;
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      fs.writeFileSync(pidFile, String(pid));
      fs.writeFileSync(instanceFile, JSON.stringify({ port, launchMode: 'daemon' }, null, 2));

      const instances = await discoverRunningInstances({
        fetchImpl: async () => createMockJsonResponse(null, false),
        getOpenchamberProcessState: () => 'matched',
      });

      expect(instances).toEqual([]);
      expect(fs.existsSync(pidFile)).toBe(true);
      expect(fs.existsSync(instanceFile)).toBe(true);
    });
  });

  it('preserves unknown-identity pid and instance files when the recorded port probe is inconclusive', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45129;
      const pid = 12350;
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      fs.writeFileSync(pidFile, String(pid));
      fs.writeFileSync(instanceFile, JSON.stringify({ port, launchMode: 'daemon' }, null, 2));

      const instances = await discoverRunningInstances({
        fetchImpl: async () => createMockJsonResponse(null, false),
        getOpenchamberProcessState: () => 'unknown',
      });

      expect(instances).toEqual([]);
      expect(fs.existsSync(pidFile)).toBe(true);
      expect(fs.existsSync(instanceFile)).toBe(true);
    });
  });

  it('uses the live system-info pid instead of a stale OpenChamber-looking pid-file pid', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45127;
      const stalePid = 12348;
      const livePid = 54321;
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      fs.writeFileSync(pidFile, String(stalePid));
      fs.writeFileSync(instanceFile, JSON.stringify({ port, launchMode: 'daemon' }, null, 2));

      const instances = await discoverRunningInstances({
        fetchImpl: async () => createMockJsonResponse({ runtime: 'web', pid: livePid }),
        getOpenchamberProcessState: () => 'matched',
      });

      expect(instances).toEqual([
        expect.objectContaining({ port, pid: livePid, runtime: 'web', source: 'registry+probe' }),
      ]);
    });
  });

  it('uses the explicit host when probing a pid-file entry without a stored host', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45128;
      const pid = 12349;
      const host = '192.0.2.10';
      const urls = [];
      fs.writeFileSync(await getPidFilePath(port), String(pid));
      fs.writeFileSync(await getInstanceFilePath(port), JSON.stringify({ port, launchMode: 'daemon' }, null, 2));

      const instances = await discoverLifecycleInstances(
        { explicitPort: true, port, host },
        {
          fetchImpl: async (url) => {
            urls.push(String(url));
            return createMockJsonResponse({ runtime: 'web', pid });
          },
          getOpenchamberProcessState: () => 'matched',
        },
      );

      expect(instances).toEqual([
        expect.objectContaining({ port, pid, runtime: 'web', source: 'registry+probe' }),
      ]);
      expect(new URL(urls[0]).hostname).toBe(host);
    });
  });

  it('tries loopback before treating an explicit-host pid-file probe as inconclusive', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45130;
      const pid = 12351;
      const host = '192.0.2.11';
      const urls = [];
      fs.writeFileSync(await getPidFilePath(port), String(pid));
      fs.writeFileSync(await getInstanceFilePath(port), JSON.stringify({ port, launchMode: 'daemon' }, null, 2));

      const instances = await discoverLifecycleInstances(
        { explicitPort: true, port, host },
        {
          fetchImpl: async (url) => {
            urls.push(String(url));
            return new URL(String(url)).hostname === '127.0.0.1'
              ? createMockJsonResponse({ runtime: 'web', pid })
              : createMockJsonResponse(null, false);
          },
          getOpenchamberProcessState: () => 'matched',
        },
      );

      expect(urls.map((url) => new URL(url).hostname)).toContain(host);
      expect(urls.map((url) => new URL(url).hostname)).toContain('127.0.0.1');
      expect(instances).toEqual([
        expect.objectContaining({ port, pid, runtime: 'web', source: 'registry+probe' }),
      ]);
    });
  });

  it('does not accept a fallback loopback probe with a different pid for a concrete host registry', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45131;
      const pid = 12352;
      const otherPid = 54322;
      const host = '192.0.2.12';
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      fs.writeFileSync(pidFile, String(pid));
      fs.writeFileSync(instanceFile, JSON.stringify({ port, host, launchMode: 'daemon' }, null, 2));

      const instances = await discoverLifecycleInstances(
        { explicitPort: true, port, host },
        {
          fetchImpl: async (url) => {
            return new URL(String(url)).hostname === '127.0.0.1'
              ? createMockJsonResponse({ runtime: 'web', pid: otherPid })
              : createMockJsonResponse(null, false);
          },
          getOpenchamberProcessState: () => 'matched',
        },
      );

      expect(instances).toEqual([]);
      expect(fs.existsSync(pidFile)).toBe(true);
      expect(fs.existsSync(instanceFile)).toBe(true);
    });
  });

  it('discovers an explicit live OpenChamber port without a pid-file registry entry', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = 45125;
      const instances = await discoverLifecycleInstances(
        { explicitPort: true, port },
        { fetchImpl: async () => createMockJsonResponse({ runtime: 'web', pid: null }) },
      );

      expect(instances).toEqual([
        expect.objectContaining({ port, pid: null, runtime: 'web', source: 'probe' }),
      ]);
    });
  });

  it('cleans a matched pid-file entry without stopping it when the recorded port is free', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = await allocateLoopbackPort();
      const child = spawnOpenChamberLikeIdleProcess();
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      try {
        await new Promise((resolve) => setTimeout(resolve, 150));
        fs.writeFileSync(pidFile, String(child.pid));
        fs.writeFileSync(instanceFile, JSON.stringify({ port, host: '127.0.0.1', launchMode: 'daemon' }, null, 2));

        const instance = await discoverUnconfirmedRegistryInstanceOnPort(port, { host: '127.0.0.1' });

        expect(instance).toBeNull();
        expect(fs.existsSync(pidFile)).toBe(false);
        expect(fs.existsSync(instanceFile)).toBe(false);
        expect(child.exitCode).toBeNull();
      } finally {
        child.kill('SIGKILL');
      }
    });
  });
});

describe('lifecycle commands with unmanaged explicit ports', () => {
  it('serve refuses to start on a live OpenChamber port without requiring pid files', async () => {
    await withTempOpenChamberDataDir(async () => {
      const server = await startMockOpenChamberServer();
      try {
        await expect(commands.serve({ explicitPort: true, port: server.port, quiet: true })).rejects.toThrow(
          /already running on port/
        );
      } finally {
        await server.close();
      }
    });
  });

  it('status --port reports a live unmanaged server when the registry is empty', async () => {
    await withTempOpenChamberDataDir(async () => {
      const server = await startMockOpenChamberServer();
      try {
        const output = await captureStdout(() => commands.status({ explicitPort: true, port: server.port, json: true }));
        const payload = JSON.parse(output);
        expect(payload.state).toBe('running');
        expect(payload.runningCount).toBe(1);
        expect(payload.instances).toEqual([
          expect.objectContaining({ runtime: 'unmanaged', port: server.port, pid: null }),
        ]);
      } finally {
        await server.close();
      }
    });
  });

  it('status --json reports the address a registered server was asked to bind', async () => {
    await withTempOpenChamberDataDir(async () => {
      const server = await startMockOpenChamberServer();
      const child = spawnOpenChamberLikeIdleProcess();
      try {
        await new Promise((resolve) => setTimeout(resolve, 150));
        fs.writeFileSync(await getPidFilePath(server.port), String(child.pid));
        fs.writeFileSync(await getInstanceFilePath(server.port), JSON.stringify({ port: server.port, host: '0.0.0.0', launchMode: 'daemon' }, null, 2));

        const output = await captureStdout(() => commands.status({ json: true }));

        // The probe answers on loopback; the bind address comes from the registry.
        expect(JSON.parse(output).instances).toEqual([
          expect.objectContaining({ runtime: 'cli', port: server.port, launchMode: 'daemon', bindHost: '0.0.0.0' }),
        ]);
      } finally {
        child.kill('SIGKILL');
        await server.close();
      }
    });
  });

  it('connect-url uses the address the instance was bound to, not one OpenChamber put in this shell', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = await allocateLoopbackPort();
      const instanceFile = await getInstanceFilePath(port);
      vi.stubEnv('OPENCHAMBER_HOST', '127.0.0.1');
      vi.stubEnv(INJECTED_ENV_KEY, 'OPENCHAMBER_HOST');
      onTestFinished(() => vi.unstubAllEnvs());
      const connectUrl = createConnectUrlCommand({
        serveCommand: async () => {
          fs.mkdirSync(path.dirname(instanceFile), { recursive: true });
          fs.writeFileSync(instanceFile, JSON.stringify({ port, host: '192.0.2.7', launchMode: 'daemon' }));
          return port;
        },
      });
      const { serverUrl } = JSON.parse(await captureStdout(() => connectUrl({ port, json: true })));
      expect(serverUrl).toBe(`http://192.0.2.7:${port}`);

      vi.stubEnv(INJECTED_ENV_KEY, '');
      const chosen = JSON.parse(await captureStdout(() => connectUrl({ port, json: true })));
      expect(chosen.serverUrl).toBe(`http://127.0.0.1:${port}`);
    });
  });

  it('stop --port reaches unmanaged shutdown when the registry is empty', async () => {
    await withTempOpenChamberDataDir(async () => {
      const server = await startMockOpenChamberServer();
      try {
        await commands.stop({ explicitPort: true, port: server.port, quiet: true, suppressQuietOutput: true });
        expect(server.shutdownRequested).toBe(true);
      } finally {
        await server.close();
      }
    });
  });

  it.each([
    { shutdownMs: 6000, forced: false },
    { shutdownMs: Infinity, forced: true },
  ])('waits for accepted shutdown and bounds a stuck server: $shutdownMs ms', async ({ shutdownMs, forced }) => {
    await withTempOpenChamberDataDir(async () => {
      vi.useFakeTimers();
      const pid = 987654321;
      const port = 52073;
      let shutdownAt = null;
      let killedAt = null;
      const kill = vi.spyOn(process, 'kill').mockImplementation((target, signal) => {
        expect(target).toBe(pid);
        if (signal !== 0) killedAt = Date.now();
        if (killedAt !== null || (shutdownAt !== null && Date.now() - shutdownAt >= shutdownMs)) {
          throw Object.assign(new Error('Process exited'), { code: 'ESRCH' });
        }
        return true;
      });
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
        if (String(url).endsWith('/api/system/shutdown')) {
          expect(options.method).toBe('POST');
          shutdownAt = Date.now();
          return createMockJsonResponse({ ok: true });
        }
        return createMockJsonResponse({ status: 'ok', runtime: 'web', pid });
      });
      try {
        const stop = captureStdout(() => commands.stop({ explicitPort: true, port, host: '127.0.0.1', json: true }));
        await vi.runAllTimersAsync();
        const output = await stop;
        expect(shutdownAt).not.toBeNull();
        expect(killedAt !== null).toBe(forced);
        if (forced) expect(killedAt - shutdownAt).toBe(30_000);
        expect(JSON.parse(output).stoppedCount).toBe(1);
      } finally {
        kill.mockRestore();
        fetchMock.mockRestore();
        vi.useRealTimers();
      }
    });
  });

  it('stop --port can recover a matched pid-file instance whose HTTP endpoint is unresponsive', async () => {
    await withTempOpenChamberDataDir(async () => {
      const port = await allocateLoopbackPort();
      const child = spawnOpenChamberLikeHungServer(port);
      const pidFile = await getPidFilePath(port);
      const instanceFile = await getInstanceFilePath(port);
      try {
        expect(await waitForTcpPort(port)).toBe(true);
        fs.writeFileSync(pidFile, String(child.pid));
        fs.writeFileSync(instanceFile, JSON.stringify({ port, host: '127.0.0.1', launchMode: 'daemon' }, null, 2));

        onTestFinished(() => vi.restoreAllMocks());
        shortenTimer(1500, 100);
        await commands.stop({ explicitPort: true, port, host: '127.0.0.1', quiet: true, suppressQuietOutput: true });

        expect(fs.existsSync(pidFile)).toBe(false);
        expect(fs.existsSync(instanceFile)).toBe(false);
        expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
      } finally {
        child.kill('SIGKILL');
      }
    });
  });

  it('plain stop ignores a stale CLI registry entry that resolves to desktop runtime', async () => {
    await withTempOpenChamberDataDir(async () => {
      const server = await startMockOpenChamberServer({ runtime: 'desktop' });
      const child = spawn('sleep', ['30'], { stdio: 'ignore' });
      const pidFile = await getPidFilePath(server.port);
      const instanceFile = await getInstanceFilePath(server.port);
      try {
        await new Promise((resolve) => setTimeout(resolve, 150));
        fs.writeFileSync(pidFile, String(child.pid));
        fs.writeFileSync(instanceFile, JSON.stringify({ port: server.port, launchMode: 'daemon' }, null, 2));

        await commands.stop({ quiet: true, suppressQuietOutput: true });

        expect(server.shutdownRequested).toBe(false);
        expect(fs.existsSync(pidFile)).toBe(false);
        expect(fs.existsSync(instanceFile)).toBe(false);
      } finally {
        child.kill('SIGKILL');
        await server.close();
      }
    });
  });

  it('restart starts the server with the launch settings it was started with, not the restarting shell\'s', async () => {
    onTestFinished(() => vi.restoreAllMocks());
    shortenTimer(500, 1);
    await withTempOpenChamberDataDir(async () => {
      const server = await startMockOpenChamberServer();
      const { getRunDir } = await import('./lib/cli-paths.js');
      fs.mkdirSync(getRunDir(), { recursive: true });
      fs.writeFileSync(path.join(getRunDir(), `openchamber-${server.port}.json`), JSON.stringify({
        port: server.port,
        launchMode: 'daemon',
        launchEnv: { OPENCHAMBER_NODE_BINARY: '/opt/node22/bin/node' },
      }));
      const served = [];
      try {
        await captureStdout(() => commands.restart.call({
          stop: async () => {},
          serve: async (options) => {
            served.push(process.env.OPENCHAMBER_NODE_BINARY);
            return options.port;
          },
        }, { explicitPort: true, port: server.port, host: '127.0.0.1', json: true }));
        expect(served).toEqual(['/opt/node22/bin/node']);
        expect(process.env.OPENCHAMBER_NODE_BINARY).toBeUndefined();
      } finally {
        await server.close();
      }
    });
  });

  it('restart --port restarts a live unmanaged server through the shared explicit-port discovery path', async () => {
    onTestFinished(() => vi.restoreAllMocks());
    shortenTimer(500, 1);
    await withTempOpenChamberDataDir(async () => {
      const server = await startMockOpenChamberServer();
      const calls = [];
      const host = '127.0.0.1';
      try {
        const output = await captureStdout(() => commands.restart.call({
          stop: async (options) => {
            calls.push(['stop', options.port, options.host]);
          },
          serve: async (options) => {
            calls.push(['serve', options.port, options.host]);
            return options.port;
          },
        }, { explicitPort: true, port: server.port, host, json: true }));

        const payload = JSON.parse(output);
        expect(calls).toEqual([
          ['stop', server.port, host],
          ['serve', server.port, host],
        ]);
        expect(payload.restartedCount).toBe(1);
        expect(payload.results).toEqual([
          expect.objectContaining({ fromPort: server.port, toPort: server.port, ok: true }),
        ]);
      } finally {
        await server.close();
      }
    });
  });
});

describe('Windows startup task command builder', () => {
  it('default-path length stays under 200 chars', () => {
    const cmd = buildWindowsStartupTaskCommand(
      'C:\\Users\\test\\.config\\openchamber\\bin\\OpenChamber.ps1'
    );
    expect(cmd).toMatch(/^powershell\.exe -NoProfile -ExecutionPolicy Bypass -File /);
    expect(cmd.length).toBeLessThan(200);
  });

  it('worst-case long path stays under 261-char Task Scheduler ceiling', () => {
    // Build a wrapper path >= 180 chars (simulates long OPENCHAMBER_DATA_DIR)
    // Overhead = 57 chars (prefix + closing quote), so max wrapper for <261 total is 203
    const longPath =
      'C:\\Users\\' +
      'a'.repeat(139) +
      '\\.config\\openchamber\\bin\\OpenChamber.ps1';
    expect(longPath.length).toBeGreaterThanOrEqual(180);

    const cmd = buildWindowsStartupTaskCommand(longPath);
    expect(cmd.length).toBeLessThan(261);
  });

  it('does NOT inline SetEnvironmentVariable (externalization invariant)', () => {
    const cmd = buildWindowsStartupTaskCommand('C:\\wrapper.ps1');
    expect(cmd).not.toContain('SetEnvironmentVariable');
  });

  it('uses -File form, not -Command', () => {
    const cmd = buildWindowsStartupTaskCommand('C:\\wrapper.ps1');
    expect(cmd).toContain('-File ');
    expect(cmd).not.toContain('-Command ');
  });
});

describe('startup command lingering output', () => {
  const linuxStatus = (lingerEnabled, lingerUser = 'alice') => ({
    supported: true,
    platform: 'linux',
    enabled: true,
    active: true,
    activeState: 'active',
    servicePath: '/home/alice/.config/systemd/user/openchamber.service',
    lingerEnabled,
    lingerUser,
  });

  const dependenciesFor = (status) => ({
    getStartupStatus: () => status,
    enableStartupService: () => status,
    disableStartupService: () => status,
  });

  const runCommand = (status, options, action) => startupCommand(options, action, dependenciesFor(status));

  it.each([
    ['enable', true, 'ok', undefined],
    ['enable', false, 'warning', 'LINGER_DISABLED'],
    ['enable', null, 'warning', 'LINGER_UNKNOWN'],
    ['status', true, 'ok', undefined],
    ['status', false, 'warning', 'LINGER_DISABLED'],
    ['status', null, 'warning', 'LINGER_UNKNOWN'],
  ])('reports %s with Linux linger=%s as JSON-only output', async (action, lingerEnabled, expectedStatus, warningCode) => {
    const output = await captureStdout(() => runCommand(linuxStatus(lingerEnabled), { json: true }, action));
    const payload = JSON.parse(output);

    expect(payload.status).toBe(expectedStatus);
    expect(payload.action).toBe(action);
    expect(payload.lingerEnabled).toBe(lingerEnabled);
    expect(payload.messages?.[0]?.code).toBe(warningCode);
  });

  it.each([
    ['enable', true, 'yes'],
    ['enable', false, 'no'],
    ['enable', null, 'unknown'],
    ['status', true, 'yes'],
    ['status', false, 'no'],
    ['status', null, 'unknown'],
  ])('reports %s with Linux linger=%s in one quiet result line', async (action, lingerEnabled, label) => {
    const output = await captureStdout(() => runCommand(linuxStatus(lingerEnabled), { quiet: true }, action));

    expect(output.split('\n')).toHaveLength(2);
    expect(output).toContain(` linger:${label}\n`);
    expect(output).not.toContain('loginctl');
  });

  it.each([true, false])('warns with an actionable command in human TTY=%s output', async (isTTY) => {
    const descriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', { configurable: true, value: isTTY });
    try {
      const output = await captureStdout(() => runCommand(linuxStatus(false), {}, 'enable'));

      expect(output).toContain('[LINGER_DISABLED]');
      expect(output).toContain('sudo loginctl enable-linger alice');
    } finally {
      if (descriptor) Object.defineProperty(process.stdout, 'isTTY', descriptor);
      else delete process.stdout.isTTY;
    }
  });

  it('reports unknown state without inventing a user when detection is unavailable', async () => {
    const output = await captureStdout(() => runCommand(linuxStatus(null, null), {}, 'status'));

    expect(output).toContain('[LINGER_UNKNOWN]');
    expect(output).toContain('loginctl show-user "$USER" -p Linger');
  });

  it('reports disabled-service linger state without warning or remediation', async () => {
    const output = await captureStdout(() => runCommand({ ...linuxStatus(false), enabled: false }, {}, 'status'));

    expect(output).toContain('user lingering is disabled');
    expect(output).not.toContain('[LINGER_DISABLED]');
    expect(output).not.toContain('loginctl enable-linger');
  });

  it('does not emit linger guidance for unsupported systems', async () => {
    await expect(runCommand(
      { supported: false, platform: 'freebsd', enabled: false, servicePath: null },
      { json: true },
      'status'
    )).rejects.toMatchObject({ exitCode: EXIT_CODE.USAGE_ERROR });
  });
});

describe('the CLI entrypoint', () => {
  it('names an unknown command that every JavaScript object has', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      const result = await runCli(['toString'], dir);
      expect(result.code).toBe(EXIT_CODE.USAGE_ERROR);
      expect(result.stdout + result.stderr).toContain('toString');
    });
  });

  const cliPath = fileURLToPath(new URL('./cli.js', import.meta.url));

  // Runs the real entrypoint as a script would: piped output, own data dir, explicit port.
  const runCli = (argv, dataDir, env = {}) => new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...argv], {
      env: { ...process.env, OPENCHAMBER_DATA_DIR: dataDir, HOME: dataDir, NO_COLOR: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });

  const runInTerminal = (argv, home, answers) => new Promise((resolve) => {
    const pending = [...answers];
    let output = '';
    const child = spawnPty(process.execPath, [cliPath, ...argv], {
      env: { ...process.env, HOME: home, USERPROFILE: home, OPENCHAMBER_DATA_DIR: home, NO_COLOR: '1', OPENCODE_BINARY: process.execPath },
    });
    child.onData((chunk) => {
      output += chunk;
      if (pending.length > 0 && output.includes(pending[0][0])) {
        output = '';
        child.write(pending.shift()[1]);
      }
    });
    child.onExit(() => resolve({ output, unanswered: pending.map(([question]) => question) }));
  });

  const withControlServer = async (fn) => {
    const requests = [];
    const server = createServer((req, res) => {
      requests.push(req.url);
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Scheduled target not found' }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      await withTempOpenChamberDataDir((dir) => fn(server.address().port, requests, dir));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  };

  it('answers a missing --target-session value with JSON only under --json, before any request', async () => {
    await withControlServer(async (port, requests, dir) => {
      const result = await runCli(['schedule', 'update', '--task', 't', '--json', '--port', String(port), '--target-session'], dir);
      expect(result.code).not.toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ status: 'error', error: { message: 'Missing value for --target-session.' } });
      expect(result.stderr).toBe('');
      expect(requests).toEqual([]);
    });
  });

  it('prints a missing --target-session value as a plain error without --json', async () => {
    await withControlServer(async (port, requests, dir) => {
      const result = await runCli(['schedule', 'create', '--target-session', '--port', String(port)], dir);
      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('Error: Missing value for --target-session.');
      expect(requests).toEqual([]);
    });
  });

  it.each([
    [['schedule', '--target-session=', 'update', '--task', 't', '--prompt', 'hello'], 'Missing value for --target-session.'],
    [['schedule', 'update', '--target-session=', 'ses_other', '--task', 't', '--prompt', 'hello'], 'Missing value for --target-session.'],
    [['schedule', 'run', '--dir', '/repo', '--task', 't', '--target-session', 'ses_1'], 'Unknown option for schedule run: --target-session (used by: schedule create, schedule update)'],
    [['schedule', 'list', '--dir', '/repo', '--target-session', 'ses_1'], 'Unknown option for schedule list: --target-session (used by: schedule create, schedule update)'],
    [['schedule', 'update', '--dir', '/repo', '--task', 't', '--prompt'], 'Missing value for --prompt.'],
  ])('refuses %j with JSON only, a non-zero exit and no request', async (argv, message) => {
    await withControlServer(async (port, requests, dir) => {
      const result = await runCli([...argv, '--json', '--port', String(port)], dir);
      expect(result.code).not.toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ status: 'error', error: { message } });
      expect(result.stderr).toBe('');
      expect(requests).toEqual([]);
    });
  });

  it.each([
    [['--json'], (result) => expect(JSON.parse(result.stdout)).toEqual({ status: 'error', error: { message: 'Scheduled target not found' } })],
    [[], (result) => expect(result.stderr).toContain('Error: Scheduled target not found')],
  ])('reports a refused update with %j as its mode requires', async (modeFlags, check) => {
    await withControlServer(async (port, requests, dir) => {
      const result = await runCli(['schedule', 'update', '--dir', '/repo', '--task', 't', '--target-session', 'ses_gone', ...modeFlags, '--port', String(port)], dir);
      expect(result.code).toBe(EXIT_CODE.USAGE_ERROR);
      expect(requests).toEqual(['/api/openchamber/control']);
      check(result);
    });
  });

  it.each([
    ['--json', ({ stdout }) => expect(JSON.parse(stdout)).toMatchObject({
      status: 'warning',
      ok: true,
      dryRun: true,
      messages: [{ level: 'warning', code: 'OPENCODE_BINARY_INVALID', message: expect.stringContaining('is not an executable file') }],
    })],
    ['--quiet', ({ stdout }) => expect(stdout).toBe('')],
  ])('tunnel start --port --dry-run %s keeps an invalid OPENCODE_BINARY notice out of plain output', async (modeFlag, check) => {
    await withTempOpenChamberDataDir(async (dir) => {
      const binDir = path.join(dir, 'bin');
      fs.mkdirSync(binDir);
      fs.writeFileSync(path.join(binDir, process.platform === 'win32' ? 'opencode.exe' : 'opencode'), '', { mode: 0o755 });

      const result = await runCli(['tunnel', 'start', '--port', String(await allocateLoopbackPort()), '--dry-run', modeFlag], dir, {
        OPENCODE_BINARY: path.join(dir, 'missing-opencode'),
        PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
      });

      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      check(result);
    });
  });

  it('tunnel profile dry runs leave a profile saved by an older version on disk and refuse its name', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      const legacyFile = path.join(dir, 'cloudflare-managed-remote-tunnels.json');
      const legacy = JSON.stringify({ version: 1, tunnels: [{ id: 't1', name: 'prod-main', hostname: 'app.example.com', token: 'example-token', updatedAt: 1 }] });
      fs.writeFileSync(legacyFile, legacy);

      const remove = await runCli(['tunnel', 'profile', 'remove', '--name', 'prod-main', '--dry-run', '--json'], dir);
      const add = await runCli(['tunnel', 'profile', 'add', '--provider', 'cloudflare', '--mode', 'managed-remote', '--name', 'prod-main', '--hostname', 'app.example.com', '--token', 'example-token', '--dry-run'], dir);

      expect(JSON.parse(remove.stdout)).toMatchObject({ ok: true, dryRun: true, action: 'remove', profile: { name: 'prod-main' } });
      expect(add.stderr).toContain("Error: Profile 'prod-main' already exists for provider 'cloudflare'. Use --force to overwrite.");
      expect(add.code).toBe(EXIT_CODE.GENERAL_ERROR);
      expect(fs.readdirSync(dir)).toEqual(['cloudflare-managed-remote-tunnels.json']);
      expect(fs.readFileSync(legacyFile, 'utf8')).toBe(legacy);
    });
  });

  it.skipIf(process.platform === 'win32')('stop and a foreground restart exit 1 when the server outlives its stop', async () => {
    await withTempOpenChamberDataDir(async (dir) => {
      // A child that exited and that its parent never reaps stays in the process table, so no signal ends it.
      const parent = spawn('sh', ['-c', 'sleep 0 & echo $!; exec sleep 600'], { stdio: ['ignore', 'pipe', 'ignore'] });
      const pid = await new Promise((resolve) => parent.stdout.once('data', (chunk) => resolve(Number.parseInt(String(chunk), 10))));
      const registered = await startRegisteredMockServer({ owner: { pid, kill: (signal) => parent.kill(signal) }, launchMode: 'foreground', refuseShutdown: true });
      const unmanaged = await startMockOpenChamberServer({ refuseShutdown: true });
      try {
        const [stop, restart, unmanagedStop] = await Promise.all([
          runCli(['stop', '--port', String(registered.port), '--json'], dir),
          runCli(['restart', '--port', String(registered.port), '--json'], dir),
          runCli(['stop', '--port', String(unmanaged.port), '--host', '127.0.0.1', '--json'], dir),
        ]);

        expect([stop, unmanagedStop].map((result) => JSON.parse(result.stdout))).toMatchObject([{ status: 'error', stoppedCount: 0 }, { status: 'error', stoppedCount: 0 }]);
        expect(JSON.parse(restart.stdout)).toEqual({ status: 'error', error: { message: `Could not stop OpenChamber on port ${registered.port}.` } });
        expect([stop.code, unmanagedStop.code, restart.code]).toEqual([EXIT_CODE.GENERAL_ERROR, EXIT_CODE.GENERAL_ERROR, EXIT_CODE.GENERAL_ERROR]);
      } finally {
        await registered.close();
        await unmanaged.close();
      }
    });
  });

  // Windows runs node-pty through its own ConPTY build, which these runs do not load.
  it.skipIf(process.platform === 'win32').each([
    { when: '"Save profile and run" is chosen', file: 'tunnel-profiles.json', flags: ['--mode', 'managed-remote', '--hostname', 'app.example.com', '--token', 'example-token'], answers: [['Run once, or save profile and run?', '\x1b[B\r'], ['Profile name', '\r']] },
    { when: 'the found managed-local config is picked', file: 'tunnel-cli-state.json', flags: ['--mode', 'managed-local'], answers: [['Managed-local config', '\r']] },
  ])('an interactive tunnel start --dry-run saves nothing when $when', async ({ file, flags, answers }) => {
    await withTempOpenChamberDataDir(async (home) => {
      fs.mkdirSync(path.join(home, '.cloudflared'));
      fs.writeFileSync(path.join(home, '.cloudflared', 'config.yml'), 'tunnel: example\n');

      const result = await runInTerminal(['tunnel', 'start', '--provider', 'cloudflare', ...flags, '--connect-ttl', '30m', '--dry-run'], home, answers);

      expect(result.unanswered).toEqual([]);
      expect(result.output).toContain('dry-run complete (no changes applied)');
      expect(fs.existsSync(path.join(home, file))).toBe(false);
    });
  });
});

describe('openchamber update', () => {
  it('trusts the system CA store and sends only its version check through HTTP_PROXY', async () => {
    await withTempOpenChamberDataDir(() => {
      const hostNetworkVariable = /^(?:(?:https?|all|no)_proxy|node_(?:options|use_env_proxy|use_system_ca|extra_ca_certs)|ssl_cert_(?:file|dir))$/i;
      const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !hostNetworkVariable.test(name)));
      const result = spawnSync(process.execPath, ['--input-type=module', '--eval', `
        import assert from 'node:assert/strict';
        import { writeFileSync } from 'node:fs';
        import { createServer } from 'node:http';
        import tls from 'node:tls';
        const proxy = createServer((req, res) => res.end('{"dist-tags":{"latest":"0.0.0"}}')).on('connect', (req, socket) => {
          socket.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n');
          proxy.emit('connection', socket);
        });
        await new Promise((done) => proxy.listen(0, '127.0.0.1', done));
        const dir = process.env.OPENCHAMBER_DATA_DIR;
        writeFileSync(dir + '/system-ca.pem', tls.getCACertificates('bundled')[0]);
        Object.assign(process.env, {
          HTTP_PROXY: 'http://127.0.0.1:' + proxy.address().port, SSL_CERT_FILE: dir + '/system-ca.pem', DO_NOT_TRACK: '1',
          OPENCHAMBER_UPDATE_API_URL: 'http://openchamber.invalid/', npm_config_registry: 'http://openchamber.invalid/',
          npm_config_userconfig: dir + '/npmrc',
        });
        tls.setDefaultCACertificates([]);
        const { commands } = await import(${JSON.stringify(new URL('./cli.js', import.meta.url).href)});
        await commands.update({ quiet: true });
        await assert.rejects(fetch('http://openchamber.invalid/'));
        assert.notEqual(tls.getCACertificates('default').length, 0);
        process.exit(0);
      `], { env, encoding: 'utf8', timeout: 25_000 });
      expect(result.status, result.stderr).toBe(0);
    });
  });
});
