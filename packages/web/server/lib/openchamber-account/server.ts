import { isEnterpriseMode, watchEnterprisePolicy } from '../enterprise-mode.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { accountDeviceInfo } from './device.js';
import { PRODUCTION_ACCOUNT_API_URL, resolveAccountApiUrl } from './endpoint.js';
import { createOpenChamberAccountRuntime, type AccountChangedEvent } from './runtime.js';

export const startServerAccountRuntime = ({ dataDir, appVersion, broadcast, onSignedOut }: {
  dataDir: string;
  appVersion: string;
  broadcast: (event: AccountChangedEvent) => void;
  onSignedOut?: (accountId: string, deviceId: string) => void;
}) => {
  const runtime = createOpenChamberAccountRuntime({
    dataDir,
    resolveApiUrl: () => resolveAccountApiUrl(process.env),
    productionApiUrl: PRODUCTION_ACCOUNT_API_URL,
    isEnterpriseMode: () => isEnterpriseMode(),
    watchPolicy: (onChange) => watchEnterprisePolicy({ onChange }),
    fetchImpl: fetchWithOutboundProxy,
    device: accountDeviceInfo({ appVersion }),
    serverInstallId: async () => (await import('../package-manager.js')).getOrCreateInstallId('web'),
    broadcast,
    onSignedOut,
  });
  runtime.start();
  return runtime;
};
