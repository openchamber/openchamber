import { binding } from './native.js';
import { hasProperties, isString } from './lib/shared/guards.js';
import { upstreamStatusOf } from './lib/source-control/mutation-classification.js';
import { requestedInstance } from './lib/source-control/request-instance.js';
import { createChangeRequestStatusCache } from './lib/source-control/status-cache.js';
import type { Request, Response, Router } from './lib/shared/http-contracts.js';
import type { ProviderDescriptor } from './lib/source-control/provider-contract.js';
import type { RegisteredProvider } from '../contracts/lib/source-control/provider-registry.js';
import type { ProviderRouteOptions } from '../contracts/lib/source-control/provider-routes.js';

export type Implementation = RegisteredProvider;
export type Session = Awaited<ReturnType<Implementation['auth']['resolveAccount']>>;
export type Cache = ReturnType<typeof createChangeRequestStatusCache<{ fetchedAt?: unknown }>>;
export interface Mount {
  target: Router;
  descriptor: ProviderDescriptor;
  cache: Cache;
  base: string;
  instance: ReturnType<typeof requestedInstance>;
  load(): Promise<Implementation>;
  options: ProviderRouteOptions;
}
type Failure = { status?: unknown; body?: unknown };
interface RouteFields extends Failure {
  message?: unknown; code?: unknown; kind?: unknown; alias?: unknown; provider?: unknown; instance?: unknown; accountId?: unknown;
  sourceControlIdentity?: unknown; sourceControlResponse?: unknown; sourceControlAuthUnknown?: unknown;
  sourceControlPersistedAccount?: unknown; sourceControlAccountUnavailable?: unknown; sourceControlServiceLogin?: unknown;
  statusCode?: number | null; flowId?: unknown; token?: unknown; username?: unknown; sshUrl?: unknown; disabled?: unknown;
}
export const failure = binding<<Cause>(error: Cause, group: string) => Failure | null>('forges.routeFailure');
export const enabled = binding<(caps: ProviderDescriptor['capabilities'], name: string) => boolean>('forges.routeEnabled');
export const fields = <T>(value: T): RouteFields => hasProperties(value) ? value : {};
export const text = <T>(value: T) => isString(value) ? value.trim() : '';
export const unsupported = (res: Response) => res.status(501).json({
  error: 'This source control provider does not support this operation', code: 'SOURCE_CONTROL_CAPABILITY_UNSUPPORTED',
});
export const send = (res: Response, reply: Failure | null) => reply ? res.status(reply.status).json(reply.body) : null;
export function forwarded<Cause>(res: Response, error: Cause) {
  const reply = fields(error).sourceControlResponse;
  return reply ? send(res, fields(reply)) : null;
}
export const statusOf = <K>(kind: K) => kind === 'temporarily-unavailable' ? 503 : kind === 'unreachable' ? 502 : 500;
export function transient(impl: Implementation, cause: unknown) {
  const status = upstreamStatusOf(cause);
  if (Number.isInteger(status)) return status === 429 || Number(status) >= 500;
  return statusOf(impl.classifyFailure(cause)) !== 500;
}
export async function invalidate(impl: Implementation, cache: Cache | undefined, cause: unknown, live = false) {
  const error = fields(cause);
  if (live ? !error.sourceControlServiceLogin || error.code !== 'ACCOUNT_CHANGED'
    : upstreamStatusOf(cause) !== 401 || error.sourceControlAccountUnavailable) return;
  const { instance, accountId } = fields(error.sourceControlIdentity);
  if (!accountId) return;
  cache?.invalidate({ instance, accountId });
  await impl.auth.invalidateAccount({ instance, accountId, persisted: !live && Boolean(error.sourceControlPersistedAccount) });
}
export async function resourceFailure<Cause>(mount: Mount, res: Response, impl: Implementation, error: Cause, mutation = false) {
  try { await invalidate(impl, mount.cache, error); }
  catch (cause) {
    const lock = send(res, failure(cause, 'lock'));
    if (lock) return lock;
    throw cause;
  }
  if (mutation && impl.mutations?.presentError) {
    const { status, body } = impl.mutations.presentError(error);
    return res.status(status).json(body);
  }
  const code = upstreamStatusOf(error);
  const status = Number.isInteger(code) && Number(code) >= 400 && Number(code) < 600 ? code : statusOf(impl.classifyFailure(error));
  return res.status(status).json({ error: fields(error).message || `${mount.descriptor.label} resource request failed` });
}
export const account = (impl: Implementation, instance: string, accountId: string) => impl.auth.resolveAccount({ instance, accountId });
export const rangeOf = (req: Request) => text(req.get('range')) || undefined;
