import { execFile, spawnSync } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { runOpenCodeCliUpgrade } from '../../host-shared/lib/opencode/cli-upgrade.js';
import { readOpenCodeCliVersion } from '../../host-shared/lib/opencode/compatibility.js';
import { prepareManagedOpenCodeEnv } from '../../host-shared/lib/opencode/managed-opencode-env.js';
import { installOpenCodeV2, type OpenCodeV2InstallOptions } from '../../host-shared/lib/opencode/v2-install.js';
import { checkOpenCodeVersionOutput } from './opencodeVersion';

const execute = promisify(execFile);

export const openCodeCommandEnv = () => prepareManagedOpenCodeEnv({ ...process.env });

export function resolveWindowsLaunchSpec(binary: string, args: string[]) {
  if (process.platform !== 'win32') {
    return { binary, args };
  }
  const trimmed = (binary || '').trim();
  const ext = path.extname(trimmed).toLowerCase();
  const isBatchShim = ext === '.cmd' || ext === '.bat';
  const isBareName = !ext && !trimmed.includes('\\') && !trimmed.includes('/');
  if (!isBatchShim && !isBareName) {
    return { binary: trimmed, args };
  }
  return {
    binary: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', 'call', trimmed, ...args],
  };
}

export function checkOpenCodeBinary(binary: string) {
  const launch = resolveWindowsLaunchSpec(binary, ['--version']);
  const result = spawnSync(launch.binary, launch.args, {
    env: openCodeCommandEnv(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15000,
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  return checkOpenCodeVersionOutput(`${result.stdout || ''}\n${result.stderr || ''}`);
}

export async function runOpenCodeServiceCommand(binary: string, args: string[], signal: AbortSignal): Promise<string | null> {
  const launch = resolveWindowsLaunchSpec(binary, ['service', ...args]);
  try {
    const { stdout } = await execute(launch.binary, launch.args, {
      env: openCodeCommandEnv(), signal, timeout: 10000, encoding: 'utf8', windowsHide: true,
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

export const readInstalledOpenCodeVersion = (binary: string) =>
  readOpenCodeCliVersion(resolveWindowsLaunchSpec(binary, []), { env: openCodeCommandEnv() });

export const upgradeOpenCode = (binary: string, cwd: string) =>
  runOpenCodeCliUpgrade(resolveWindowsLaunchSpec(binary, []), { cwd, env: openCodeCommandEnv() });

export const installOpenCode = (options: Omit<OpenCodeV2InstallOptions, 'env'> = {}) =>
  installOpenCodeV2({ ...options, env: openCodeCommandEnv() });
