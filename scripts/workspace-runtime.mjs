import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolveBunExecutable } from './lib/bun-executable.mjs';

export const useBlood = process.env.OPENCHAMBER_RUNTIME === 'blood'
  || !existsSync(new URL('../packages/web/package.json', import.meta.url));
export const useDesktopBlood = useBlood || Boolean(process.env.OPENCHAMBER_DESKTOP_BLOOD_ROOT);

if (import.meta.main) {
  const [action, ...args] = process.argv.slice(2);
  const bun = resolveBunExecutable();
  const blood = ['electron:dev', 'build:electron', 'dev', 'package'].includes(action) ? useDesktopBlood : useBlood;
  const workspace = (pkg, script) => ['run', '--cwd', `packages/${pkg}`, script];
  // Keep the command names used by source builds and older release jobs.
  // Resolve the workspace only after selecting the runtime, including for
  // callers of the explicit :workspaces entry points.
  const commands = {
    build: blood ? ['run', 'build:all:blood'] : ['run', 'build:all:workspaces'],
    'build:server': blood ? ['run', 'build:blood'] : workspace('web', 'build:server'),
    'build:web': blood ? ['run', 'build:blood:ui', '--refresh'] : workspace('web', 'build'),
    'build:electron': blood ? ['run', 'build:electron:blood'] : workspace('electron', 'build'),
    'type-check': ['run', blood ? 'type-check:blood' : 'type-check:all:workspaces'],
    'type-check:web': blood ? ['run', 'type-check:blood'] : workspace('web', 'type-check'),
    'lint:web': blood ? ['run', 'oxlint', '-c', 'oxlint.config.ts', 'packages/ui/browser'] : workspace('web', 'lint'),
    test: ['run', 'test:workspaces'],
    'test:server': blood ? ['run', 'test:blood'] : workspace('web', 'test'),
    'dev:web:server': blood ? ['run', 'start:blood', '--watch-server'] : workspace('web', 'dev:server:watch'),
    'start:web': blood ? ['run', 'start:blood'] : workspace('web', 'start'),
    'pack:web': blood ? ['run', 'oc-dev', 'pack-web'] : ['pm', 'pack', '--cwd', 'packages/web'],
    'electron:dev': workspace('electron', blood ? 'dev:blood' : 'dev:workspaces'),
  };
  const command = [...(commands[action] ?? ['run', `${action}:${blood ? 'blood' : 'workspaces'}`]), ...args];
  if (process.platform !== 'win32' && bun.startsWith('/') && process.execve) {
    process.execve(bun, [bun, ...command], process.env);
  }
  const { status, signal, error } = spawnSync(bun, command, { stdio: 'inherit' });
  if (error) throw error;
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = status;
}
