import { hasProperties, isInteger, isString } from '../shared/object-guards.js';
import type { registerExtensionWaitsRoutes as Register } from '../../../contracts/lib/extension-waits/routes.js';
import type { Response } from '../shared/http-contracts.js';

function failure(res: Response, cause: unknown, fallback: string) {
  const status = hasProperties(cause) && isInteger(cause.status) ? cause.status : 500;
  const error = hasProperties(cause) ? cause.message ?? fallback : fallback;
  res.status(status).json({ error });
}
export const registerExtensionWaitsRoutes: typeof Register = (app, runtime) => {
  app.get('/api/extension-waits', async (_, res) => {
    try { await runtime.load(); res.json(runtime.snapshot()); }
    catch (error) { failure(res, error, 'Failed to load waits'); }
  });
  app.delete('/api/extension-waits/sessions/:sessionID', async (req, res) => {
    try {
      const { waitId } = req.query;
      res.json(await runtime.stopWaits(req.params.sessionID, isString(waitId) ? waitId : undefined));
    } catch (error) { failure(res, error, 'Failed to stop waiting'); }
  });
};
