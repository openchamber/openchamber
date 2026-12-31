import { hostname as localName } from 'node:os';
import { binding } from '../../native.js';
import type { accountDeviceInfo as DeviceInfo } from '../../../contracts/lib/openchamber-account/device.js';

const describe = binding<(name: string, platform: string, runtime: string | undefined, version: string) =>
  ReturnType<typeof DeviceInfo>>('core.accountDevice');

export const accountDeviceInfo: typeof DeviceInfo = ({
  appVersion, env = process.env, hostname = localName(), platform = process.platform,
}) => describe(hostname, platform, env.OPENCHAMBER_RUNTIME, appVersion);
