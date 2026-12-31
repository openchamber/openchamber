import { isEnterpriseMode } from './lib/enterprise-mode.js';

export function requireExternalTunnel() {
  if (isEnterpriseMode()) {
    const reason = 'External tunnels are not available in enterprise mode. Pair devices on your network or through your own relay instead.';
    throw Object.assign(new Error(reason), { code: 'enterprise_mode', statusCode: 403 });
  }
}
