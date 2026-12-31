import * as disk from 'node:fs/promises';
import { win32 as path } from 'node:path';
import type * as API from '../../../contracts/lib/environment/store-powershell.js';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const createStorePowerShellFallback: typeof API.createStorePowerShellFallback = ({
  isBundledDesktop, readConfig, platform = process.platform, hostEnv = process.env, fs = disk,
}) => async ({ shell, base }) => {
  if (platform !== 'win32' || !shell || !base || !path.isAbsolute(base) || !isBundledDesktop()) return;
  const { LOCALAPPDATA: local, SystemRoot: system } = hostEnv;
  if (!local || !path.isAbsolute(local) || !system) return;
  if (!same(path.normalize(shell), path.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'))) return;
  const alias = path.join(local, 'Microsoft', 'WindowsApps', 'pwsh.exe');
  const signal = AbortSignal.timeout(1000);
  async function installed(dir: string) {
    const target = await fs.readlink(alias);
    const folder = path.dirname(target);
    if (!path.isAbsolute(target) || !same(path.basename(target), 'pwsh.exe') || !same(path.basename(path.dirname(folder)), 'WindowsApps')) return;
    if (!/^Microsoft\.PowerShell_[\d.]+_[a-z0-9]+__8wekyb3d8bbwe$/i.test(path.basename(folder))) return;
    if (!(await fs.stat(target)).isFile() || signal.aborted) return;
    const chosen = (await readConfig(dir, signal)).some(entry => entry.type === 'document' && entry.info.shell !== undefined);
    return chosen ? undefined : alias;
  }
  const expired = new Promise<undefined>(resolve => { signal.addEventListener('abort', () => resolve(undefined), { once: true }); });
  return Promise.race([installed(base).catch(() => undefined), expired]);
};
