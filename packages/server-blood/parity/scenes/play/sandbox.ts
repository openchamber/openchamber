import { spawn } from 'bun';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Server } from '../../stand.ts';
import { orElse } from './attempt.ts';
import { clockEnv, clockMount } from '../../clock.ts';

export const FIXED_DATE = '2026-01-02T03:04:05Z';
export const GIT_WRAPPER = `#!/bin/sh\n[ -n "\${GIT_AUTHOR_DATE:-}" ] || export GIT_AUTHOR_DATE=${FIXED_DATE}\n[ -n "\${GIT_COMMITTER_DATE:-}" ] || export GIT_COMMITTER_DATE=${FIXED_DATE}\nexec /usr/lib/git-core/git "$@"\n`;

export const BASE_ENV = {
  PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp',
  XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
  OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_SKIP_START: 'true', OPENCHAMBER_DOCKER: '1',
  OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
} satisfies Record<string, string>;

export type BwrapOptions = { cwd?: string; shell?: string; args?: string[]; timeoutMs?: number; env?: Record<string, string> };
export type BwrapResult = { code: number; stdout: string; stderr: string };
export type SandboxPaths = { scenesDir: string; here: string; scratch: string; wrapperPath: string; emptyHome: string; fixturesScript: string; snapshotScript: string };
export type Sandbox = { paths: SandboxPaths; runBwrap: (server: Server, options: BwrapOptions) => Promise<BwrapResult>; cleanup: () => void };
export type SandboxOptions = { scratchPrefix?: string; timeoutLabel?: string };

export const hostSceneRoot = (server: Server, sceneId: string) => path.join(server.dir, 's', sceneId);
export const pSceneRoot = (sceneId: string) => `/p/s/${sceneId}`;

export const removeTree = (folder: string): void => {
  orElse(() => rmSync(folder, { recursive: true, force: true }), undefined);
};

export const createSandbox = (scenesDir: string, options: SandboxOptions = {}): Sandbox => {
  const here = path.dirname(scenesDir);
  const scratchPrefix = options.scratchPrefix ?? 'parity-scenes-';
  const timeoutLabel = options.timeoutLabel ?? 'run';
  const scratch = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), scratchPrefix));
  const wrapperPath = path.join(scratch, 'git');
  const emptyHome = path.join(scratch, 'home');
  mkdirSync(emptyHome);
  writeFileSync(wrapperPath, GIT_WRAPPER, { mode: 0o755 });
  const paths: SandboxPaths = {
    scenesDir, here, scratch, wrapperPath, emptyHome,
    fixturesScript: path.join(scenesDir, 'fixtures.sh'),
    snapshotScript: path.join(scenesDir, 'snapshot.sh'),
  };
  const runBwrap = async (server: Server, options: BwrapOptions): Promise<BwrapResult> => {
    const env = { ...BASE_ENV, ...clockEnv(), ...(options.env ?? {}) };
    const cmd = options.shell !== undefined
      ? ['/bin/sh', '-c', options.shell]
      : ['/bin/sh', ...(options.args ?? [])];
    const bwrapArgs = [
      'bwrap', '--die-with-parent', '--tmpfs', '/',
      '--ro-bind', '/usr', '/usr', '--ro-bind', wrapperPath, '/usr/bin/git',
      '--ro-bind', '/etc', '/etc',
      ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]),
      '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', ...clockMount(),
      '--ro-bind', here, here,
      '--bind', server.dir, '/p', '--chdir', options.cwd ?? '/p', '--clearenv',
      ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]),
      ...cmd,
    ];
    const proc = spawn(bwrapArgs, { env: { PATH: process.env.PATH ?? '/usr/bin:/bin' }, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; proc.kill('SIGKILL'); }, options.timeoutMs ?? 60_000);
    try {
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      return { code: timedOut ? 124 : code, stdout, stderr: timedOut ? `${stderr}\n${timeoutLabel}: timeout` : stderr };
    } finally { clearTimeout(timer); }
  };
  const cleanup = () => removeTree(scratch);
  return { paths, runBwrap, cleanup };
};

export const snapshot = async (sandbox: Sandbox, server: Server, sceneId: string, hostSafe = false, calmText: (text: string) => string = (text) => text): Promise<string> => {
  const hostRoot = hostSceneRoot(server, sceneId);
  const gitDir = path.join(hostRoot, 'repo', '.git');
  const canHost = hostSafe && existsSync(gitDir) && lstatSync(gitDir).isDirectory() && !existsSync(path.join(gitDir, 'worktrees'));
  if (canHost) {
    const proc = spawn(['/bin/sh', sandbox.paths.snapshotScript, hostRoot, pSceneRoot(sceneId)], {
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: sandbox.paths.emptyHome, TMPDIR: process.env.TMPDIR || '/tmp', LANG: 'C.UTF-8', LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' },
      stdout: 'pipe', stderr: 'pipe', stdin: 'ignore',
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code === 0) return calmText(stdout);
    return `@@ snapshot-error\n${code}\n${stdout}\n${stderr}`;
  }
  const result = await sandbox.runBwrap(server, { cwd: '/p', args: [sandbox.paths.snapshotScript, pSceneRoot(sceneId)], timeoutMs: 20_000 });
  if (result.code === 0) return calmText(result.stdout);
  return `@@ snapshot-error\n${result.code}\n${result.stdout}\n${result.stderr}`;
};

export const parseSnapshot = (text: string): Map<string, string> => {
  const out = new Map<string, string>();
  const parts = text.split(/\n@@ /);
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (part === undefined) continue;
    const newline = part.indexOf('\n');
    const heading = (newline < 0 ? part : part.slice(0, newline)).trim();
    const content = newline < 0 ? '' : part.slice(newline + 1);
    out.set(heading, content);
  }
  return out;
};
