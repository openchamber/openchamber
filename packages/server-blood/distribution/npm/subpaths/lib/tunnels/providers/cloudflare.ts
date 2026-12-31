import { binding } from '../../../native.js';
import { check, describe, networkCheck, resolveChecks, startup } from '../../../tunnel-diagnosis.js';
import { checkCloudflareApiReachability, checkCloudflaredAvailable, inspectManagedLocalCloudflareConfig, normalizeCloudflareTunnelHostname,
  startCloudflareManagedLocalTunnel, startCloudflareManagedRemoteTunnel, startCloudflareQuickTunnel } from '../../cloudflare-tunnel.js';
import { isString } from '../../shared/guards.js';
import { getTunnelDependencyInstallInfo } from '../install-help.js';
import { TUNNEL_PROVIDER_CLOUDFLARE as provider, TUNNEL_MODE_QUICK as quick, TUNNEL_MODE_MANAGED_LOCAL as local,
  TUNNEL_MODE_MANAGED_REMOTE as remote, TUNNEL_INTENT_PERSISTENT_PUBLIC as persistent, TUNNEL_INTENT_EPHEMERAL_PUBLIC, TunnelServiceError } from '../types.js';
import type { TunnelDoctorRequest } from '../contracts.js';
import type * as API from '../../../../contracts/lib/tunnels/providers/cloudflare.js';
export type * from '../../../../contracts/lib/tunnels/providers/cloudflare.js';

const profile = binding<(request: Partial<TunnelDoctorRequest>, host: string | null, token: string, whitespace: RegExp) =>
  { hostname: boolean; hostDetail: string; token: boolean; tokenDetail: string }>('account.tunnelProfile');
export const cloudflareTunnelProviderCapabilities: typeof API.cloudflareTunnelProviderCapabilities = {
  provider, defaults: { mode: quick, optionDefaults: {} },
  modes: [
    { key: quick, label: 'Quick Tunnel', intent: TUNNEL_INTENT_EPHEMERAL_PUBLIC, requires: [], supports: ['sessionTTL'], stability: 'ga' },
    { key: remote, label: 'Managed Remote Tunnel', intent: persistent, requires: ['token', 'hostname'], supports: ['customDomain', 'sessionTTL'], stability: 'ga' },
    { key: local, label: 'Managed Local Tunnel', intent: persistent, requires: [], supports: ['configFile', 'customDomain', 'sessionTTL'], stability: 'ga' },
  ],
};
export const createCloudflareTunnelProvider: typeof API.createCloudflareTunnelProvider = () => ({
  id: provider, capabilities: cloudflareTunnelProviderCapabilities,
  checkAvailability: async () => ({ ...await checkCloudflaredAvailable(), ...getTunnelDependencyInstallInfo(provider) }),
  async diagnose(request = {}) {
    const installed = await checkCloudflaredAvailable();
    const network = await checkCloudflareApiReachability();
    const info = getTunnelDependencyInstallInfo(provider);
    const providerChecks = [
      check('dependency', 'cloudflared installed', installed.available, installed.available ? installed.version || installed.path || 'cloudflared available' : info.message),
      networkCheck('Cloudflare', 'Could not reach api.trycloudflare.com', network),
    ];
    const ok = installed.available && network.reachable;
    const ready = () => startup(ok, ok ? 'Provider dependency and network checks passed.' : resolveChecks);
    const inspection = inspectManagedLocalCloudflareConfig(request);
    const credentials = profile(request, normalizeCloudflareTunnelHostname(request.hostname), isString(request.token) ? request.token.trim() : '', /\s/);
    const modes = [
      describe(quick, [ready(), check('quick_mode_prerequisites', 'Quick tunnel prerequisites', network.reachable,
        network.reachable ? 'Cloudflare edge is reachable for quick tunnels.' : 'Cloudflare edge is not reachable for quick tunnels.')], true),
      describe(remote, [ready(), check('managed_remote_hostname', 'Managed remote hostname', credentials.hostname, credentials.hostDetail),
        check('managed_remote_token', 'Managed remote token', credentials.token, credentials.tokenDetail)], true),
      describe(local, [ready(), check('managed_local_config', 'Managed local config', inspection.ok,
        inspection.ok ? `${inspection.effectiveConfigPath} (${inspection.resolvedHostname})` : inspection.error)], true),
    ];
    const filter = isString(request.mode) && request.mode.trim().toLowerCase();
    return { providerChecks, modes: filter ? modes.filter(row => row.mode === filter) : modes };
  },
  async start(request, context = {}) {
    if (request.mode === remote) return startCloudflareManagedRemoteTunnel({ token: request.token, hostname: request.hostname });
    if (request.mode === local) return startCloudflareManagedLocalTunnel({ configPath: request.configPath, hostname: request.hostname });
    if (!context.originUrl) throw new TunnelServiceError('validation_error', 'originUrl is required for quick tunnel mode');
    return startCloudflareQuickTunnel({ originUrl: context.originUrl, port: context.activePort });
  },
  stop(controller) { controller?.stop?.(); },
  resolvePublicUrl: controller => controller?.getPublicUrl?.() ?? null,
  getMetadata: controller => ({
    configPath: controller?.getEffectiveConfigPath?.() ?? null,
    resolvedHostname: controller?.getResolvedHostname?.() ?? null,
  }),
});
