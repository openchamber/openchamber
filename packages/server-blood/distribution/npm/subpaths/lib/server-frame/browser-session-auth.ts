import { binding } from '../../native.js';
import type { createBrowserSessionAuth as Create } from '../../../contracts/lib/server-frame/browser-session-auth.js';

const tunnel = binding<(scope: string) => boolean>('frame.tunnel');
export const createBrowserSessionAuth: typeof Create = ({ tunnelAuthController: remote, uiAuthController: local }) =>
  async (req, res, handler) => {
    if (!tunnel(remote.classifyRequestScope(req))) {
      await local.requireSessionAuth(req, res, async () => { await handler(); });
      return;
    }
    let allowed = false;
    remote.requireTunnelSession(req, res, () => { allowed = true; });
    if (allowed) await handler();
  };
