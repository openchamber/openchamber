import type { Request, RequestHandler } from '../shared/http-contracts.js';
import { isString } from '../shared/guards.js';
import { isInsecureHttpOrigin } from './origin-instance.js';
import type { ProviderDescriptor } from './provider-contract.js';

type Query = Pick<Request, 'query'>;
export function requestedInstance(descriptor: ProviderDescriptor) {
  return (req: Query) => {
    const input = req.query?.instance;
    const instance = isString(input) ? input.trim() : '';
    return descriptor.instance.normalize(instance || (descriptor.instances?.legacyFlow?.instance ?? ''));
  };
}
export function insecureHttpGate({ label, requestInstance, implementation }: {
  label: string;
  requestInstance: (req: Query) => string;
  implementation: () => Promise<{ auth: { listInstances(): Promise<readonly string[]> } }>;
}): RequestHandler {
  return async (req, res, next) => {
    let instance;
    try { instance = requestInstance(req); } catch { return next(); }
    if (!isInsecureHttpOrigin(instance) || req.query?.allowInsecureHttp === '1') return next();
    let allowed;
    try {
      const { auth } = await implementation();
      allowed = (await auth.listInstances()).includes(instance);
    } catch (error) {
      return res.status(500).json({ error: error instanceof Error ? error.message : `Failed to read ${label} instances` });
    }
    if (allowed) return next();
    return res.status(403).json({
      error: `${label} over plain HTTP is used only after you allow it when adding the instance`,
      code: 'SOURCE_CONTROL_INSECURE_HTTP_UNCONFIRMED',
    });
  };
}
