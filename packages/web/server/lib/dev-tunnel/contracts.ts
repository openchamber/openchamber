import type { Server } from 'node:http';
import type { DevServerDiscoveryResult } from '../dev-servers/routes.js';
import type { RequestOriginChecker, createRequestSecurityRuntime } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { DevTunnelLogger } from './client-contracts.js';

export * from './client-contracts.js';

export interface DevTunnelRuntimeOptions {
  server: Pick<Server, 'on' | 'off'>;
  discoverDevServers: () => Promise<DevServerDiscoveryResult | null | undefined>;
  uiAuthController?: Pick<ReturnType<typeof createUiAuth>, 'enabled' | 'resolveAuthContext'> | null;
  isRequestOriginAllowed: RequestOriginChecker;
  rejectWebSocketUpgrade: ReturnType<typeof createRequestSecurityRuntime>['rejectWebSocketUpgrade'];
  logger?: DevTunnelLogger;
}
