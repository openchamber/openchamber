import { isInteger, isString } from '../shared/object-guards.js';
import type { Application, Response } from '../shared/http-contracts.js';
import type { createExtensionWaitsRuntime } from './runtime.js';

const isFailureObject = (value: unknown): value is object => value !== null
  && (typeof value === 'object' || typeof value === 'function');
const failureMessage = (cause: unknown) => (isFailureObject(cause) && 'message' in cause ? cause.message : undefined);
const failureStatus = (cause: unknown) => (isFailureObject(cause) && 'status' in cause ? cause.status : undefined);

export function registerExtensionWaitsRoutes(app: Application, runtime: ReturnType<typeof createExtensionWaitsRuntime>) {
  const respondError = (res: Response, cause: unknown, fallback: string) => {
    const status = failureStatus(cause);
    res.status(isInteger(status) ? status : 500).json({ error: failureMessage(cause) ?? fallback });
  };

  app.get('/api/extension-waits', async (_req, res) => {
    try {
      await runtime.load();
      res.json(runtime.snapshot());
    } catch (error) {
      respondError(res, error, 'Failed to load waits');
    }
  });

  app.delete('/api/extension-waits/sessions/:sessionID', async (req, res) => {
    try {
      const waitId = isString(req.query.waitId) ? req.query.waitId : undefined;
      res.json(await runtime.stopWaits(req.params.sessionID, waitId));
    } catch (error) {
      respondError(res, error, 'Failed to stop waiting');
    }
  });
}
