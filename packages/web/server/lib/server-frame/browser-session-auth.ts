import type { Request, Response } from '../shared/http-contracts.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';

export const createBrowserSessionAuth = ({ tunnelAuthController, uiAuthController }: {
  tunnelAuthController: Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'requireTunnelSession'>;
  uiAuthController: Pick<ReturnType<typeof createUiAuth>, 'requireSessionAuth'>;
}) => async (req: Request, res: Response, handler: () => Promise<void | Response>) => {
  const requestScope = tunnelAuthController.classifyRequestScope(req);
  if (requestScope === 'tunnel' || requestScope === 'unknown-public') {
    let hasTunnelSession = false;
    tunnelAuthController.requireTunnelSession(req, res, () => { hasTunnelSession = true; });
    if (hasTunnelSession) await handler();
    return;
  }
  await uiAuthController.requireSessionAuth(req, res, async () => {
    await handler();
  });
};
