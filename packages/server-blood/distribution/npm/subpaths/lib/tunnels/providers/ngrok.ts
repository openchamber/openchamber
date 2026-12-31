import { check, describe, networkCheck, resolveChecks, startup } from '../../../tunnel-diagnosis.js';
import { checkNgrokApiReachability, checkNgrokAuthtokenConfigured, checkNgrokAvailable, startNgrokQuickTunnel } from '../../ngrok-tunnel.js';
import { getTunnelDependencyInstallInfo } from '../install-help.js';
import { TUNNEL_PROVIDER_NGROK as provider, TUNNEL_MODE_QUICK as quick, TUNNEL_INTENT_EPHEMERAL_PUBLIC, TunnelServiceError } from '../types.js';
import type * as API from '../../../../contracts/lib/tunnels/providers/ngrok.js';

export const ngrokTunnelProviderCapabilities: typeof API.ngrokTunnelProviderCapabilities = {
  provider, defaults: { mode: quick, optionDefaults: {} },
  modes: [{ key: quick, label: 'Quick Tunnel', intent: TUNNEL_INTENT_EPHEMERAL_PUBLIC, requires: [], supports: ['sessionTTL'], stability: 'beta' }],
};
export const createNgrokTunnelProvider: typeof API.createNgrokTunnelProvider = () => ({
  id: provider, capabilities: ngrokTunnelProviderCapabilities,
  checkAvailability: async () => ({ ...await checkNgrokAvailable(), ...getTunnelDependencyInstallInfo(provider) }),
  async diagnose() {
    const installed = await checkNgrokAvailable();
    const auth = await checkNgrokAuthtokenConfigured(installed.path);
    const network = await checkNgrokApiReachability();
    const ok = installed.available && auth.configured && network.reachable;
    return {
      providerChecks: [
        check('dependency', 'ngrok installed', installed.available,
          installed.available ? installed.version || installed.path || 'ngrok available' : getTunnelDependencyInstallInfo(provider).message),
        check('authtoken', 'ngrok authtoken configured', auth.configured,
          auth.configured ? auth.detail : auth.detail || 'Run: ngrok config add-authtoken <your-ngrok-token>'),
        networkCheck('ngrok', 'Could not reach api.ngrok.com', network),
      ],
      modes: [describe(quick, [startup(ok, ok ? 'Provider dependency, auth, and network checks passed.' : resolveChecks)])],
    };
  },
  async start({ mode }, context = {}) {
    if (mode !== quick) throw new TunnelServiceError('mode_unsupported', `Ngrok only supports '${quick}' mode right now`);
    return startNgrokQuickTunnel({ port: context.activePort });
  },
  stop(controller) { controller?.stop?.(); },
  resolvePublicUrl: controller => controller?.getPublicUrl?.() ?? null,
  getMetadata: () => null,
});
