import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServeCommand } from './commands-serve.js';

describe('serve passwordless LAN output', () => {
  const spawnDaemon = vi.fn();
  const serve = createServeCommand({
    serverPath: 'missing-server.js',
    spawnDaemon,
    checkOpenCodeCLI: async () => undefined,
    getServerRuntimeBinary: () => process.execPath,
    setForegroundServerActive: () => {},
    setForegroundShutdown: () => {},
  });
  const lanOptions = { host: '0.0.0.0', port: 0, explicitPort: true };
  const daemonPort = 39101;
  let stdout;
  let stderr;

  const daemonStartup = (ready, unauthenticatedLan = true) => {
    spawnDaemon.mockImplementationOnce(() => {
      const child = Object.assign(new EventEmitter(), {
        pid: ready ? process.pid : undefined,
        connected: false,
        unref: () => {},
      });
      queueMicrotask(() => {
        if (ready) child.emit('message', { type: 'openchamber:ready', port: daemonPort, unauthenticatedLan });
        else child.emit('exit', 1);
      });
      return child;
    });
  };

  beforeEach(() => {
    vi.stubEnv('OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN', 'true');
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    spawnDaemon.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('keeps one structured LAN notice in daemon JSON output', async () => {
    daemonStartup(true);
    await serve({ ...lanOptions, json: true });
    expect(JSON.parse(stdout.mock.calls.map(([chunk]) => chunk).join(''))).toMatchObject({
      port: daemonPort,
      messages: [{
        level: 'warning',
        code: 'UI_PASSWORD_MISSING',
        message: expect.stringContaining('reachable on your network with no UI auth'),
      }],
    });
    expect(stderr).not.toHaveBeenCalled();
  });

  it('hands its notices to a caller that prints its own JSON', async () => {
    daemonStartup(true);
    const jsonMessages = [];
    expect(await serve({ ...lanOptions, json: true, jsonMessages })).toBe(daemonPort);
    expect(jsonMessages).toMatchObject([{ level: 'warning', code: 'UI_PASSWORD_MISSING' }]);
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });

  it('omits the LAN notice when the daemon authenticated with the legacy password', async () => {
    vi.stubEnv('OPENCHAMBER_UI_PASSWORD', undefined);
    vi.stubEnv('OPENCODE_UI_PASSWORD', 'test-password');
    daemonStartup(true, false);
    await serve({ ...lanOptions, json: true });
    expect(spawnDaemon.mock.calls[0][2].env.OPENCODE_UI_PASSWORD).toBe('test-password');
    expect(JSON.parse(stdout.mock.calls.map(([chunk]) => chunk).join(''))).toMatchObject({
      port: daemonPort,
      messages: [],
    });
  });

  it('prints only the port in quiet daemon mode', async () => {
    daemonStartup(true);
    await serve({ ...lanOptions, quiet: true });
    expect(stdout.mock.calls).toEqual([[`${daemonPort}\n`]]);
    expect(stderr).not.toHaveBeenCalled();
  });

  it('keeps the password hint for loopback', async () => {
    daemonStartup(true, false);
    await serve({ ...lanOptions, host: '127.0.0.1', json: true });
    expect(JSON.parse(stdout.mock.calls.map(([chunk]) => chunk).join(''))).toMatchObject({
      messages: [{
        code: 'UI_PASSWORD_MISSING',
        message: expect.stringContaining('browser UI is unsecured'),
      }],
    });
  });

  it('still refuses a passwordless LAN start without the opt-in', async () => {
    vi.stubEnv('OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN', '');
    await expect(serve(lanOptions)).rejects.toThrow('refuses to bind');
    expect(spawnDaemon).not.toHaveBeenCalled();
  });

  it('does not print a LAN warning when the daemon exits before listening', async () => {
    daemonStartup(false);
    await expect(serve(lanOptions)).rejects.toThrow('daemon exited before reporting ready');
    const output = [...stdout.mock.calls, ...stderr.mock.calls].map(([chunk]) => chunk).join('');
    expect(output).not.toContain('OPENCHAMBER_UI_PASSWORD is not set');
  });

  it('caps the young generation of a Node daemon unless the user set one, and passes Bun nothing', async () => {
    const launchArgs = async (runtime, nodeOptions) => {
      vi.stubEnv('NODE_OPTIONS', nodeOptions);
      daemonStartup(true);
      await createServeCommand({
        serverPath: 'missing-server.js',
        spawnDaemon,
        checkOpenCodeCLI: async () => undefined,
        getServerRuntimeBinary: () => runtime,
        setForegroundServerActive: () => {},
        setForegroundShutdown: () => {},
      })({ ...lanOptions, json: true });
      return spawnDaemon.mock.calls.at(-1)[1];
    };

    expect((await launchArgs('/usr/bin/node', '')).slice(0, 2)).toEqual(['--max-semi-space-size=16', 'missing-server.js']);
    expect((await launchArgs('/usr/bin/node', '--max-semi-space-size=64'))[0]).toBe('missing-server.js');
    expect((await launchArgs('/home/me/.bun/bin/bun', ''))[0]).toBe('missing-server.js');
  });
});
