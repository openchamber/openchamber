import { resolveBasePath, withBasePath } from '../shared/base-path.js';
import type { Application } from '../shared/http-contracts.js';
import { isString } from '../shared/object-guards.js';
import type { TunnelRoutesDependencies } from './routes.js';
import type { createTunnelAuth } from './tunnel-auth.js';

type TunnelAuthController = ReturnType<typeof createTunnelAuth>;

export interface ConnectRouteDependencies {
  tunnelAuthController: TunnelAuthController;
  readSettingsFromDiskMigrated: TunnelRoutesDependencies['readSettingsFromDiskMigrated'];
  normalizeTunnelSessionTtlMs: TunnelRoutesDependencies['normalizeTunnelSessionTtlMs'];
}

export const registerConnectRoute = (app: Application, dependencies: ConnectRouteDependencies) => {
  const { tunnelAuthController, readSettingsFromDiskMigrated, normalizeTunnelSessionTtlMs } = dependencies;
  const basePath = resolveBasePath(process.env);

  app.get('/connect', async (req, res) => {
    try {
      const token = isString(req.query?.t) ? req.query.t : '';
      const settings = await readSettingsFromDiskMigrated();
      const tunnelSessionTtlMs = normalizeTunnelSessionTtlMs(settings?.tunnelSessionTtlMs);

      const exchange = tunnelAuthController.exchangeBootstrapToken({
        req,
        res,
        token,
        sessionTtlMs: tunnelSessionTtlMs,
      });

      res.setHeader('Cache-Control', 'no-store');

      if (!exchange.ok) {
        if (exchange.reason === 'rate-limited') {
          res.setHeader('Retry-After', String(exchange.retryAfter || 60));
          return res.status(429).type('text/plain').send('Too many attempts. Please try again later.');
        }
        return res.status(401).type('text/plain').send('Connection link is invalid or expired.');
      }

      return res.redirect(302, withBasePath(basePath, '/'));
    } catch {
      return res.status(500).type('text/plain').send('Failed to process connect request.');
    }
  });
};
