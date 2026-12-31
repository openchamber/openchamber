import type { Request, Response } from '../shared/http-contracts.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
export declare const createBrowserSessionAuth: ({ tunnelAuthController, uiAuthController }: {
    tunnelAuthController: Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'requireTunnelSession'>;
    uiAuthController: Pick<ReturnType<typeof createUiAuth>, 'requireSessionAuth'>;
}) => (req: Request, res: Response, handler: () => Promise<void | Response>) => Promise<void>;
