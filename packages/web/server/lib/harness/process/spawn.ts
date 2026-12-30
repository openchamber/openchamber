import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WINDOWS_BATCH_EXTENSIONS = new Set(['.cmd', '.bat', '.com']);

export interface HarnessSpawnOptions {
  command: string;
  args?: readonly string[] | undefined;
  cwd: string;
  env?: Record<string, string> | undefined;
  platform?: NodeJS.Platform | undefined;
  envPath?: string | undefined;
  spawnImpl?: typeof spawn | undefined;
}

const isExecutableFile = (candidate: string, platform: NodeJS.Platform): boolean => {
  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return false;
    if (platform === 'win32') {
      const ext = path.extname(candidate).toLowerCase();
      return ext === '' || ext === '.exe' || WINDOWS_BATCH_EXTENSIONS.has(ext);
    }
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export function resolveHarnessExecutable(
  command: string,
  options: { platform?: NodeJS.Platform | undefined; pathValue?: string | undefined } = {},
): string | null {
  const platform = options.platform ?? process.platform;
  if (command.includes('/') || command.includes('\\')) {
    return isExecutableFile(command, platform) ? command : null;
  }
  const pathValue = options.pathValue ?? process.env.PATH ?? '';
  const directories = pathValue.split(path.delimiter).filter(Boolean);
  const extensions = platform === 'win32' && !path.extname(command)
    ? ['.exe', '.cmd', '.bat', '.com', '']
    : [''];
  for (const directory of directories) {
    for (const extension of extensions) {
      const candidate = path.join(directory, command + extension);
      if (isExecutableFile(candidate, platform)) return candidate;
    }
  }
  return null;
}

function quoteWindowsArgument(value: string): string {
  if (!/[\s"&<>|^]/.test(value)) return value;
  return `"${value.replaceAll('"', '\\"')}"`;
}

function buildWindowsBatchInvocation(comSpec: string, executable: string, args: readonly string[]) {
  const commandLine = [quoteWindowsArgument(executable), ...args.map(quoteWindowsArgument)].join(' ');
  return {
    command: comSpec,
    args: ['/d', '/s', '/c', `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}

export function spawnHarnessProcess(options: HarnessSpawnOptions): ChildProcessWithoutNullStreams {
  const platform = options.platform ?? process.platform;
  const args = [...(options.args ?? [])];
  const env = { ...process.env, ...(options.env ?? {}) };
  const resolved = resolveHarnessExecutable(options.command, { platform, pathValue: env.PATH ?? options.envPath });
  const invoked = resolved ?? options.command;
  let command = invoked;
  let spawnArgs = args;
  let windowsVerbatimArguments = false;

  if (platform === 'win32' && WINDOWS_BATCH_EXTENSIONS.has(path.extname(invoked).toLowerCase())) {
    const batch = buildWindowsBatchInvocation(env.ComSpec || 'cmd.exe', invoked, args);
    command = batch.command;
    spawnArgs = batch.args;
    windowsVerbatimArguments = batch.windowsVerbatimArguments;
  }

  const spawnOptions: SpawnOptions = {
    cwd: options.cwd,
    env,
    shell: false,
    windowsHide: true,
    windowsVerbatimArguments,
    detached: platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe'],
  };
  const child = (options.spawnImpl ?? spawn)(command, spawnArgs, spawnOptions);
  if (!child.stdin || !child.stdout || !child.stderr) {
    child.kill('SIGKILL');
    throw new Error(`Harness process for ${options.command} did not expose stdio pipes`);
  }
  // SAFETY: every stdio descriptor was checked above.
  return child as ChildProcessWithoutNullStreams;
}

const waitForExit = (child: ChildProcess, timeoutMs: number): Promise<boolean> => new Promise((resolve) => {
  if (child.exitCode !== null || child.signalCode !== null) {
    resolve(true);
    return;
  }
  const onExit = () => {
    clearTimeout(timer);
    resolve(true);
  };
  const timer = setTimeout(() => {
    child.off('exit', onExit);
    resolve(false);
  }, timeoutMs);
  child.once('exit', onExit);
});

const signalProcessTree = (child: ChildProcess, signal: NodeJS.Signals): void => {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => {});
    } catch {
      child.kill(signal);
    }
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
};

export async function terminateHarnessProcessTree(child: ChildProcess, options: { gracefulMs?: number; forceMs?: number } = {}): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  signalProcessTree(child, 'SIGTERM');
  const exitedGracefully = await waitForExit(child, options.gracefulMs ?? 2_000);
  if (exitedGracefully) return;
  signalProcessTree(child, 'SIGKILL');
  await waitForExit(child, options.forceMs ?? 3_000);
}
