import type { Request, RequestHandler } from '../shared/http-contracts.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
export declare const isInboundWebhookRequest: (req: Request) => boolean;
export declare const isRouteGatedApiRequest: (req: Request) => boolean;
export declare const createApiAuthGate: ({ tunnelAuthController, uiAuthController }: {
    tunnelAuthController: ReturnType<typeof createTunnelAuth>;
    uiAuthController: ReturnType<typeof createUiAuth>;
}) => RequestHandler;
