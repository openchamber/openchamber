import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { assertAuthenticatedNetworkExposure } from './cli-network.js';

const entrypoint = fileURLToPath(new URL('../../../../scripts/docker-entrypoint.sh', import.meta.url));

it.skipIf(process.platform === 'win32').each([
  ['no source', {}, 'unset', 'unset'],
  ['canonical and legacy', { OPENCHAMBER_UI_PASSWORD: 'canonical', UI_PASSWORD: 'legacy' }, 'canonical', 'unset'],
  ['legacy only', { UI_PASSWORD: 'legacy' }, 'legacy', 'unset'],
  ['blank legacy', { UI_PASSWORD: '' }, '', 'unset'],
  ['file only', { OPENCHAMBER_UI_PASSWORD_FILE: 'fixture' }, 'unset', 'fixture'],
])('passes %s to the Docker CLI without a password argument', (_source, options, password, filePath) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'docker-entrypoint-'));
  try {
    const marker = path.join(dir, '.openchamber-container-server');
    writeFileSync(marker, 'stale health target\n');
    writeFileSync(path.join(dir, 'fixture'), 'example-file-password\n');
    for (const command of ['mkdir', 'chmod', 'ssh-keygen', 'cat']) {
      writeFileSync(path.join(dir, command), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    }
    // The entrypoint uses a fixed container home; never remove a host file.
    writeFileSync(path.join(dir, 'rm'), `#!/bin/sh
set -eu
test "$#" -eq 2 && test "$1" = -f && test "$2" = /home/openchamber/.openchamber-container-server || exit 1
test -f ./.openchamber-container-server
/bin/rm -- ./.openchamber-container-server
printf 'cleanup %s %s\\n' "$1" "$2" >&2
`, { mode: 0o700 });
    symlinkSync(process.execPath, path.join(dir, 'node'));
    writeFileSync(path.join(dir, 'bun'), `#!/bin/sh
if [ -e ./.openchamber-container-server ]; then
  echo 'stale health marker at CLI startup' >&2
  exit 1
fi
printf 'cli argc=%s argv=%s password=<%s> file=<%s>\\n' "$#" "$*" "\${OPENCHAMBER_UI_PASSWORD-unset}" "\${OPENCHAMBER_UI_PASSWORD_FILE-unset}" >&2
if [ "$2" = --json ]; then
  printf '%s\\n' '{"port":31991,"messages":[]}'
fi
`, { mode: 0o700 });

    const result = spawnSync('/bin/sh', [entrypoint], {
      cwd: dir,
      env: { PATH: dir, ...options },
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(marker)).toBe(false);
    expect(result.stderr.split('\n').filter((line) => /^(cleanup|cli) /.test(line))).toEqual([
      'cleanup -f /home/openchamber/.openchamber-container-server',
      `cli argc=2 argv=packages/web/build/bin/cli.js --json password=<${password}> file=<${filePath}>`,
      `cli argc=4 argv=packages/web/build/bin/cli.js logs --port 31991 password=<${password}> file=<${filePath}>`,
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it.skipIf(process.platform === 'win32').each([
  ['SIGTERM', ['SIGTERM'], 'following'],
  ['SIGINT', ['SIGINT'], 'following'],
  ['a second signal', ['SIGTERM', 'SIGTERM'], 'following'],
  ['a signal during startup', ['SIGTERM'], 'booting'],
])('lets the current server finish its shutdown on %s', async (_case, signals, sendAt) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'docker-entrypoint-'));
  try {
    mkdirSync(path.join(dir, 'run'));
    for (const command of ['mkdir', 'chmod', 'ssh-keygen', 'cat', 'rm']) {
      writeFileSync(path.join(dir, command), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    }
    symlinkSync('/bin/sleep', path.join(dir, 'sleep'));
    symlinkSync(process.execPath, path.join(dir, 'node'));
    // The PID in the startup answer is stale, as after `openchamber restart`.
    writeFileSync(path.join(dir, 'server'), `#!/bin/sh
trap 'echo stopping >> events; sleep 0.5; echo stopped >> events; exit 0' TERM
echo $$ > run/openchamber-31991.pid
while :; do sleep 0.05; done
`, { mode: 0o700 });
    writeFileSync(path.join(dir, 'bun'), `#!/bin/sh
if [ "$2" = logs ]; then
  echo following
  exec sleep 30
fi
echo booting >&2
sleep 0.5
./server > /dev/null 2>&1 &
while [ -d run ] && [ ! -s run/openchamber-31991.pid ]; do sleep 0.05; done
echo '{"port":31991,"pid":999999999,"messages":[]}'
`, { mode: 0o700 });

    const container = spawn('/bin/sh', [entrypoint], {
      cwd: dir,
      env: { PATH: dir, OPENCHAMBER_DATA_DIR: dir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = once(container, 'exit');
    const reached = new Promise((resolve) => {
      for (const stream of [container.stdout, container.stderr]) {
        stream.on('data', (chunk) => { if (String(chunk).includes(sendAt)) resolve(); });
      }
    });
    await reached;
    for (const [index, signal] of signals.entries()) {
      if (index > 0) await vi.waitFor(() => expect(readFileSync(path.join(dir, 'events'), 'utf8')).toBe('stopping\n'));
      container.kill(signal);
    }
    expect(await exited).toEqual([0, null]);
    expect(readFileSync(path.join(dir, 'events'), 'utf8')).toBe('stopping\nstopped\n');
  } finally {
    try {
      process.kill(Number(readFileSync(path.join(dir, 'run/openchamber-31991.pid'), 'utf8')), 'SIGKILL');
    } catch {
      void 0;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

it.each(['', ' \t\n', '\u00a0'])('refuses a blank environment password (%j) even with the LAN override', (password) => {
  vi.stubEnv('OPENCHAMBER_INJECTED_ENV', undefined);
  vi.stubEnv('OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN', 'true');
  vi.stubEnv('OPENCHAMBER_UI_PASSWORD', password);
  try {
    expect(() => assertAuthenticatedNetworkExposure({ host: '0.0.0.0' })).toThrow(/OPENCHAMBER_UI_PASSWORD is blank/);
    vi.stubEnv('OPENCHAMBER_UI_PASSWORD', undefined);
    expect(() => assertAuthenticatedNetworkExposure({ host: '0.0.0.0' })).not.toThrow();
  } finally {
    vi.unstubAllEnvs();
  }
});
