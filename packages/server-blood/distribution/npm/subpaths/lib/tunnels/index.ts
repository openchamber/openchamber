import { binding } from '../../native.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { getTunnelDependencyInstallInfo } from './install-help.js';
import { normalizeTunnelStartRequest, TunnelServiceError, validateTunnelStartRequest } from './types.js';
import type { createTunnelService as Service } from '../../../contracts/lib/tunnels/index.js';
import type { TunnelStartRequest } from '../../../contracts/lib/tunnels/types.js';

const restart = binding<(request: TunnelStartRequest, mode: string | null, provider: string | null, port?: number) => boolean>('account.restartTunnel');

export const createTunnelService: typeof Service = ({ registry, getController, setController, getActivePort, onQuickTunnelWarning }) => {
  const serialize = createKeyedSerializer();
  const resolveActiveMode = () => getController()?.mode ?? null;
  const resolveActiveProvider = () => getController()?.provider ?? null;
  function requireProvider(id: string) {
    const adapter = registry.get(id);
    if (!adapter) throw new TunnelServiceError('provider_unsupported', `Unsupported tunnel provider: ${id}`);
    return adapter;
  }
  function stop() {
    const active = getController();
    if (!active) return false;
    const adapter = active.provider ? registry.get(active.provider) : null;
    if (adapter?.stop) adapter.stop(active);
    else active.stop?.();
    setController(null);
    return true;
  }
  return {
    stop, resolveActiveMode, resolveActiveProvider,
    checkAvailability: async id => requireProvider(id).checkAvailability(),
    getPublicUrl() {
      const active = getController();
      if (!active) return null;
      const adapter = registry.get(active.provider);
      return adapter ? adapter.resolvePublicUrl(active) : active.getPublicUrl?.() ?? null;
    },
    getProviderMetadata() {
      const active = getController();
      return active ? registry.get(active.provider)?.getMetadata?.(active) ?? null : null;
    },
    start: (input, overrides = {}) => serialize('start', async () => {
      const request = normalizeTunnelStartRequest(input);
      const { provider, mode } = request;
      const adapter = requireProvider(provider);
      validateTunnelStartRequest(request, adapter.capabilities);
      const active = getController();
      let publicUrl = adapter.resolvePublicUrl(active);
      const replace = restart(request, resolveActiveMode(), resolveActiveProvider(), active?.httpsPort);
      if (publicUrl && replace) {
        stop();
        publicUrl = null;
      }
      if (!publicUrl) {
        const status = await adapter.checkAvailability();
        if (!status.available) {
          const reason = status.message?.trim() ? status.message : provider === 'cloudflare'
            ? getTunnelDependencyInstallInfo(provider).message : `Required dependency for provider '${provider}' is missing`;
          throw new TunnelServiceError('missing_dependency', reason);
        }
        const activePort = getActivePort();
        const originUrl = activePort === null ? undefined : `http://127.0.0.1:${activePort}`;
        let next;
        try {
          next = await adapter.start(request, { activePort, originUrl, ...overrides });
        } catch (error) {
          if (error instanceof TunnelServiceError) throw error;
          throw new TunnelServiceError('startup_failed', error instanceof Error && error.message.trim() ? error.message : 'Failed to start tunnel');
        }
        next.provider = provider;
        setController(next);
        publicUrl = adapter.resolvePublicUrl(next);
        if (!publicUrl) {
          stop();
          throw new TunnelServiceError('startup_failed', 'Tunnel started but no public URL was assigned');
        }
        if (mode === 'quick') onQuickTunnelWarning?.();
      }
      return { publicUrl, request, activeMode: mode, provider, providerMetadata: adapter.getMetadata?.(getController()) ?? null };
    }),
  };
};
