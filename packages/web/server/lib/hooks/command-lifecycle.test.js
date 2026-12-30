import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { createHookRunner } from './runner.js';

const definition = (command) => ({
  scope: 'global',
  hook: { id: 'guard', name: 'Guard', event: 'PreToolUse', command, enabled: true, timeoutMs: 1000, matcher: '' },
});
const input = { event: 'PreToolUse', directory: '/repo', workingDirectory: '/repo', data: { tool_name: 'read' } };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('uses the Windows command interpreter and preserves quoting when launched from Git Bash', async () => {
  vi.stubEnv('SHELL', '/usr/bin/bash');
  vi.stubEnv('ComSpec', 'C:\\Windows\\system32\\cmd.exe');
  const spawn = vi.fn(() => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('close', 0));
    return child;
  });
  const runner = createHookRunner({ spawn, platform: 'win32' });
  const command = 'node "path with spaces.js"';
  await runner.run([definition(command)], input);
  const [shell, args, options] = spawn.mock.calls[0];
  expect(shell).toBe('C:\\Windows\\system32\\cmd.exe');
  expect(args).toEqual(['/d /s /c', `"${command}"`]);
  expect(options.windowsVerbatimArguments).toBe(true);
  expect(options.detached).toBe(false);
});

it('stops running hooks with the server, forgets finished ones and refuses new commands', async () => {
  vi.resetModules();
  const { createHookRunner: create } = await import('./runner.js');
  const { stopActiveCommands } = await import('../fs/exec-command.js');
  const children = [];
  const spawn = vi.fn((_shell, args) => {
    const child = new EventEmitter();
    child.kill = vi.fn(() => queueMicrotask(() => child.emit('close', null)));
    children.push(child);
    if (args.at(-1) === 'done') queueMicrotask(() => child.emit('close', 0));
    return child;
  });
  const runner = create({ spawn, platform: 'linux' });
  await runner.run([definition('done')], input);
  const pending = runner.run([definition('waiting')], input);
  await vi.waitFor(() => expect(children).toHaveLength(2));
  await stopActiveCommands();
  expect(children[0].kill).not.toHaveBeenCalled();
  expect(children[1].kill).toHaveBeenCalledWith('SIGKILL');
  expect((await pending).blocked).toBeDefined();
  expect((await runner.run([definition('late')], input)).blocked).toBeDefined();
  expect(spawn).toHaveBeenCalledTimes(2);
});
