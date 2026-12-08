import { readlink, stat } from 'node:fs/promises';
import { win32 as path } from 'node:path';
import type { ConfigGetOutput } from '@opencode/client';

const windowsPowerShell = ['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'];
const storePowerShellPackage = /^Microsoft\.PowerShell_[\d.]+_[a-z0-9]+__8wekyb3d8bbwe$/i;

export const createStorePowerShellFallback = ({
  isBundledDesktop,
  readConfig,
  platform = process.platform,
  hostEnv = process.env,
  fs = { readlink, stat },
}: {
  isBundledDesktop: () => boolean;
  readConfig: (directory: string, signal: AbortSignal) => Promise<ConfigGetOutput>;
  platform?: NodeJS.Platform;
  hostEnv?: NodeJS.ProcessEnv;
  fs?: Pick<typeof import('node:fs/promises'), 'readlink' | 'stat'>;
}) => async ({ shell, base }: { shell?: string | undefined; base?: string | undefined }) => {
  if (platform !== 'win32' || !shell || !base || !path.isAbsolute(base) || !isBundledDesktop()) return;
  const { LOCALAPPDATA, SystemRoot } = hostEnv;
  if (!LOCALAPPDATA || !path.isAbsolute(LOCALAPPDATA) || !SystemRoot) return;
  if (path.normalize(shell).toLowerCase() !== path.join(SystemRoot, ...windowsPowerShell).toLowerCase()) return;

  const alias = path.join(LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'pwsh.exe');
  const signal = AbortSignal.timeout(1_000);
  const check = async () => {
    const target = await fs.readlink(alias);
    const packageDir = path.dirname(target);
    if (!path.isAbsolute(target) || path.basename(target).toLowerCase() !== 'pwsh.exe'
      || !storePowerShellPackage.test(path.basename(packageDir))
      || path.basename(path.dirname(packageDir)).toLowerCase() !== 'windowsapps'
      || !(await fs.stat(target)).isFile() || signal.aborted) return;
    const config = await readConfig(base, signal);
    if (config.some((entry) => entry.type === 'document' && entry.info.shell !== undefined)) return;
    return alias;
  };
  const timedOut = new Promise<undefined>((resolve) => {
    signal.addEventListener('abort', () => resolve(undefined), { once: true });
  });
  return Promise.race([check().catch(() => undefined), timedOut]);
};
