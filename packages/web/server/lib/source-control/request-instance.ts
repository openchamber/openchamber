import { isString } from '../shared/guards.js';
import { isInsecureHttpOrigin } from './origin-instance.js';
import type { Request, RequestHandler } from '../shared/http-contracts.js';
import type { ProviderDescriptor } from './provider-contract.js';
import type { RegisteredProvider } from './provider-registry.js';

export const requestedInstance = (descriptor: ProviderDescriptor) => (req: Pick<Request, 'query'>) => descriptor.instance.normalize(
  (isString(req.query?.instance) ? req.query.instance.trim() : '') || (descriptor.instances?.legacyFlow?.instance ?? ''),
);

interface InsecureHttpGateOptions {
  label: string;
  requestInstance: (req: Pick<Request, 'query'>) => string;
  implementation: () => Promise<Pick<RegisteredProvider, 'auth'>>;
}

const instanceListed = async (implementation: InsecureHttpGateOptions['implementation'], instance: string) => {
  const impl = await implementation();
  return (await impl.auth.listInstances()).includes(instance);
};

export const insecureHttpGate = ({ label, requestInstance, implementation }: InsecureHttpGateOptions): RequestHandler => async (req, res, next) => {
  let instance;
  try { instance = requestInstance(req); } catch { return next(); }
  if (!isInsecureHttpOrigin(instance) || req.query?.allowInsecureHttp === '1') return next();
  let listed;
  try { listed = await instanceListed(implementation, instance); } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : `Failed to read ${label} instances` });
  }
  if (listed) return next();
  return res.status(403).json({
    error: `${label} over plain HTTP is used only after you allow it when adding the instance`,
    code: 'SOURCE_CONTROL_INSECURE_HTTP_UNCONFIRMED',
  });
};
