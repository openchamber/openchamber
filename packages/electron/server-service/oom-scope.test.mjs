import { expect, test } from 'bun:test';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';

import { spawnServiceProcess } from './desktop.mjs';
import { wrapInOwnScope } from './oom-scope.mjs';

const SCOPE_PROBE = ['--user', '--scope', '--quiet', '--collect', '--property=OOMPolicy=continue', '--', 'true'];

// Behaves like `systemd-run --scope`: records its arguments, then runs the command in place. `expands` is
// systemd 258+, where references are expanded unless told otherwise; `old` is 253, which has no such option.
const FAKE_SYSTEMD_RUN = `#!/bin/sh
echo "$*" >> "$FAKE_SYSTEMD_RUN_CALLS"
case "$FAKE_SYSTEMD_RUN_MODE" in
  fails) exit 1 ;;
  hangs) exec sleep 30 ;;
esac
expand=0
if [ "$FAKE_SYSTEMD_RUN_MODE" = expands ]; then expand=1; fi
while [ "$1" != "--" ]; do
  if [ "$1" = "--expand-environment=no" ]; then
    if [ "$FAKE_SYSTEMD_RUN_MODE" = old ]; then exit 1; fi
    expand=0
  fi
  shift
done
shift
if [ "$expand" = 1 ]; then eval "set -- $(printf ' "%s"' "$@")"; fi
exec "$@"
`;

const fakeSystemdRun = (mode = 'expands') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-oom-scope-'));
  const calls = path.join(dir, 'calls.log');
  if (mode !== 'missing') fs.writeFileSync(path.join(dir, 'systemd-run'), FAKE_SYSTEMD_RUN, { mode: 0o755 });
  return {
    env: {
      ...process.env,
      PATH: mode === 'missing' ? dir : `${dir}:${process.env.PATH}`,
      FAKE_SYSTEMD_RUN_CALLS: calls,
      FAKE_SYSTEMD_RUN_MODE: mode,
    },
    calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : []),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
};

const unitOf = (pid) => path.basename(fs.readFileSync(`/proc/${pid}/cgroup`, 'utf8').trim().split('::')[1] ?? '');

const unlessWindows = test.skipIf(process.platform === 'win32');

unlessWindows('wraps the server in a scope with OOMPolicy=continue', async () => {
  const fake = fakeSystemdRun();
  try {
    const launch = { command: '/opt/OpenChamber/openchamber', args: ['--title=OpenChamber Server', '/opt/OpenChamber/service.mjs'], env: fake.env };
    const wrapped = await wrapInOwnScope(launch, 'linux');

    expect(wrapped.command).toBe('systemd-run');
    expect(wrapped.args).toEqual(expect.arrayContaining(['--user', '--scope', '--property=OOMPolicy=continue']));
    expect(wrapped.args.slice(wrapped.args.indexOf('--') + 1)).toEqual([launch.command, ...launch.args]);
  } finally {
    fake.cleanup();
  }
});

unlessWindows('starts the server directly when no scope can be created', async () => {
  for (const mode of ['fails', 'missing']) {
    const fake = fakeSystemdRun(mode);
    try {
      const launch = { command: '/opt/OpenChamber/openchamber', args: ['/opt/OpenChamber/service.mjs'], env: fake.env };
      expect(await wrapInOwnScope(launch, 'linux')).toEqual({ command: launch.command, args: launch.args });
    } finally {
      fake.cleanup();
    }
  }
});

unlessWindows('looks for systemd again at the next start after it was unavailable', async () => {
  const fake = fakeSystemdRun();
  try {
    const launch = { command: '/opt/OpenChamber/openchamber', args: ['/opt/OpenChamber/service.mjs'], env: fake.env };
    const unavailable = { ...launch, env: { ...fake.env, FAKE_SYSTEMD_RUN_MODE: 'fails' } };

    expect(await wrapInOwnScope(unavailable, 'linux')).toEqual({ command: launch.command, args: launch.args });
    expect((await wrapInOwnScope(launch, 'linux')).command).toBe('systemd-run');
  } finally {
    fake.cleanup();
  }
});

unlessWindows('passes a literal ${HOME} through on systemd that expands it and on one without the option', async () => {
  for (const mode of ['expands', 'old']) {
    const fake = fakeSystemdRun(mode);
    try {
      const launch = { command: 'printf', args: ['%s', '/opt/${HOME}/service.mjs'], env: fake.env };
      const wrapped = await wrapInOwnScope(launch, 'linux');
      expect(wrapped.command).toBe('systemd-run');
      expect(execFileSync(wrapped.command, wrapped.args, { env: fake.env, encoding: 'utf8' })).toBe('/opt/${HOME}/service.mjs');
    } finally {
      fake.cleanup();
    }
  }
});

unlessWindows('keeps the event loop running while systemd hangs, then starts the server directly', async () => {
  const fake = fakeSystemdRun('hangs');
  try {
    const launch = { command: '/opt/OpenChamber/openchamber', args: ['/opt/OpenChamber/service.mjs'], env: fake.env };
    const starting = wrapInOwnScope(launch, 'linux', 1_000);
    const otherWork = once(spawn('true'), 'exit').then(() => 'other work ran');
    expect(await Promise.race([starting, otherWork])).toBe('other work ran');
    expect(await starting).toEqual({ command: launch.command, args: launch.args });
    expect(fake.calls()).toHaveLength(1);
  } finally {
    fake.cleanup();
  }
});

test('leaves macOS and Windows alone', async () => {
  const fake = fakeSystemdRun();
  try {
    const launch = { command: 'OpenChamber', args: ['service.mjs'], env: fake.env };
    for (const platform of ['darwin', 'win32']) {
      expect(await wrapInOwnScope(launch, platform)).toEqual({ command: launch.command, args: launch.args });
    }
    expect(fake.calls()).toEqual([]);
  } finally {
    fake.cleanup();
  }
});

const hasUserManager = process.platform === 'linux'
  && spawnSync('systemd-run', SCOPE_PROBE, { stdio: 'ignore', timeout: 5_000 }).status === 0;

test.skipIf(!hasUserManager)('starts the real server process from a path with a literal ${HOME} in a scope of its own with OOMPolicy=continue', { timeout: 30_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-oom-scope-'));
  const appDir = path.join(dir, '${HOME}');
  fs.mkdirSync(appDir);
  const entryPath = path.join(appDir, 'entry.mjs');
  const reports = net.createServer().listen(0, '127.0.0.1');
  await once(reports, 'listening');
  fs.writeFileSync(entryPath, [
    "import net from 'node:net';",
    `net.connect(${reports.address().port}, '127.0.0.1').end(String(process.pid));`,
    'setTimeout(() => process.exit(0), 30_000);',
    '',
  ].join('\n'));
  const nodePath = execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8' }).trim();
  const execPath = path.join(appDir, 'node');
  fs.symlinkSync(nodePath, execPath);
  const child = await spawnServiceProcess({ execPath, entryPath, env: process.env, logsDir: dir });
  child.ref();
  const exited = once(child, 'exit');
  try {
    const [report] = await Promise.race([
      once(reports, 'connection'),
      exited.then(() => { throw new Error('the server exited before it reported its pid'); }),
    ]);
    // The pid main holds is the server's, which the quit path relies on to stop its process group.
    expect(Number(await text(report))).toBe(child.pid);

    const unit = unitOf(child.pid);
    expect(unit).toMatch(/\.scope$/);
    expect(unit).not.toBe(unitOf(process.pid));
    const policy = spawnSync('systemctl', ['--user', 'show', unit, '--property=OOMPolicy', '--value'], { encoding: 'utf8' });
    expect(policy.stdout.trim()).toBe('continue');
  } finally {
    child.kill('SIGTERM');
    await exited;
    reports.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
