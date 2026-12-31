import { check, describe, startup } from '../../../tunnel-diagnosis.js';
import { checkTailscaleAvailable, checkTailscaleRunning, resolveTailscaleTarget, startTailscaleTunnel } from '../../tailscale-tunnel.js';
import { getTunnelDependencyInstallInfo } from '../install-help.js';
import { TUNNEL_PROVIDER_TAILSCALE as provider, TUNNEL_MODE_SERVE as serve, TUNNEL_MODE_FUNNEL as funnel,
  TUNNEL_INTENT_PRIVATE_NETWORK, TUNNEL_INTENT_PERSISTENT_PUBLIC, TunnelServiceError } from '../types.js';
import type * as API from '../../../../contracts/lib/tunnels/providers/tailscale.js';
export type * from '../../../../contracts/lib/tunnels/providers/tailscale.js';

const httpsPorts = [443, 8443, 10000];
const mode = (key: string, label: string, intent: string) => ({
  key, label, intent, requires: [], supports: ['sessionTTL'], httpsPorts, stability: 'beta',
});
export const tailscaleTunnelProviderCapabilities: typeof API.tailscaleTunnelProviderCapabilities = {
  provider, defaults: { mode: serve, optionDefaults: {} },
  modes: [mode(serve, 'Serve', TUNNEL_INTENT_PRIVATE_NETWORK), mode(funnel, 'Funnel', TUNNEL_INTENT_PERSISTENT_PUBLIC)],
};
export const createTailscaleTunnelProvider: typeof API.createTailscaleTunnelProvider = () => ({
  id: provider, capabilities: tailscaleTunnelProviderCapabilities,
  checkAvailability: async () => ({ ...checkTailscaleAvailable(), ...getTunnelDependencyInstallInfo(provider) }),
  async diagnose() {
    const target = resolveTailscaleTarget();
    const installed = checkTailscaleAvailable({ target });
    const { message } = getTunnelDependencyInstallInfo(provider);
    const { ready, detail } = installed.available && target ? checkTailscaleRunning({ target }) : { ready: false, detail: message };
    return {
      providerChecks: [
        check('dependency', 'tailscale installed', installed.available, installed.available ? installed.version || installed.path : message),
        check('running', 'Tailscale running and signed in', ready, detail),
      ],
      modes: tailscaleTunnelProviderCapabilities.modes.map(({ key }) =>
        describe(key, [startup(ready, ready ? 'Tailscale checks passed.' : detail)])),
    };
  },
  async start(request, { activePort } = {}) {
    if (!Number.isInteger(activePort)) throw new TunnelServiceError('startup_failed', 'OpenChamber has no local port to share yet');
    const target = resolveTailscaleTarget();
    if (!target) throw new TunnelServiceError('missing_dependency', getTunnelDependencyInstallInfo(provider).message);
    const running = checkTailscaleRunning({ target });
    if (!running.ready) throw new TunnelServiceError('startup_failed', running.detail);
    return startTailscaleTunnel({ port: activePort, mode: request.mode, httpsPort: request.httpsPort ?? httpsPorts[0], target });
  },
  stop(controller) { controller?.stop?.(); },
  resolvePublicUrl: controller => controller?.getPublicUrl?.() ?? null,
  getMetadata: () => null,
});
