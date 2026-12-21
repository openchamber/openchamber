import os from 'node:os';

import type { DeviceInfo } from './api-client.js';

const platformName = (platform: NodeJS.Platform) => {
  if (platform === 'darwin') return 'macos';
  if (platform === 'win32') return 'windows';
  return platform;
};

export const accountDeviceInfo = ({ appVersion, env = process.env, hostname = os.hostname(), platform = process.platform }: {
  appVersion: string;
  env?: NodeJS.ProcessEnv;
  hostname?: string;
  platform?: NodeJS.Platform;
}): Omit<DeviceInfo, 'installId'> => ({
  deviceName: hostname.replace(/\.local$/i, '').slice(0, 80) || 'OpenChamber',
  kind: env.OPENCHAMBER_RUNTIME === 'desktop' ? 'desktop' : 'server',
  platform: platformName(platform),
  appVersion: appVersion.slice(0, 40),
});
