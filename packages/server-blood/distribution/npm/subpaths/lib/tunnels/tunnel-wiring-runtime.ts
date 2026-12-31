import { printTunnelWarning } from '../cloudflare-tunnel.js';
import { createTunnelService } from './index.js';
import { createTunnelRoutesRuntime } from './routes.js';
import type { createTunnelWiringRuntime as Create } from '../../../contracts/lib/tunnels/tunnel-wiring-runtime.js';
export type * from '../../../contracts/lib/tunnels/tunnel-wiring-runtime.js';

export const createTunnelWiringRuntime: typeof Create = dependencies => {
  const options = { ...dependencies };
  return {
    initialize(app, initialPort, hasUiPassword) {
      let port = initialPort;
      const getActivePort = () => port;
      const tunnelService = createTunnelService({
        registry: options.tunnelProviderRegistry, getController: options.getActiveTunnelController,
        setController: options.setActiveTunnelController, getActivePort, onQuickTunnelWarning: printTunnelWarning,
      });
      const routes = createTunnelRoutesRuntime({ ...options, tunnelService, hasUiPassword, getActivePort });
      routes.registerRoutes(app);
      return {
        tunnelService, getActivePort, setActivePort(value) { port = value; },
        startTunnelWithNormalizedRequest: (...args) => routes.startTunnelWithNormalizedRequest(...args),
      };
    },
  };
};
