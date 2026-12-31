import { binding } from '../../native.js';
import type { getTunnelDependencyInstallInfo as InstallInfo } from '../../../contracts/lib/tunnels/install-help.js';

const lookup = binding<typeof InstallInfo>('account.installInfo');
export function getTunnelDependencyInstallInfo(provider: string, platform = process.platform) {
  return lookup(provider, platform);
}
