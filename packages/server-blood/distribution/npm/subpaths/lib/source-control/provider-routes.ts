import express from 'express';
import { binding } from '../../native.js';
import { account, fields, invalidate, type Cache, type Implementation, type Session } from '../../forge-http.js';
import { mountAuth } from '../../forge-auth-http.js';
import { mountReads } from '../../forge-read-http.js';
import { mountMutations } from '../../forge-mutation-http.js';
import { isString } from '../shared/guards.js';
import { createOAuthFlowRegistry } from './oauth-flow-registry.js';
import { createChangeRequestStatusCache } from './status-cache.js';
import { requestedInstance } from './request-instance.js';
import { upstreamStatusOf } from './mutation-classification.js';
import { readContextError } from './binding-input.js';
import type { ExpressFactory, Router } from '../shared/http-contracts.js';
import type { ProviderDescriptor, ProviderReadContext, ReadContextRequest } from './provider-contract.js';
export type { ProviderRouteOptions } from '../../../contracts/lib/source-control/provider-routes.js';

type Register = typeof import('../../../contracts/lib/source-control/provider-routes.js').registerProviderRoutes;
type RouterFactory = Pick<ExpressFactory, 'Router'>;
declare module 'express' {
  export function Router(...options: Parameters<RouterFactory['Router']>): ReturnType<RouterFactory['Router']>;
}
const routers: RouterFactory = express;
type Bound = { session: Session; directory: string; remote: string };
type ReadFlags = { linked?: true; revision?: string };
const revisionOf = binding<(descriptor: ProviderDescriptor | null, revision?: string) => string | undefined>('forges.readRevision');
const unavailable = () => readContextError('SOURCE_CONTROL_PROVIDER_UNAVAILABLE', 'Source control provider is unavailable', 404);
export const registerProviderRoutes: Register = (app, options) => {
  const { providers, validateReadContext, oauthFlowRegistry: flows = createOAuthFlowRegistry() } = options;
  const caches = new Map<string, Cache>();
  const extensions = new Map<string, Router>();
  const load = async (id: string) => {
    const impl = await providers.implementation(id);
    if (!impl) throw unavailable();
    return impl;
  };
  providers.events.subscribe({
    invalidated: ({ provider, instance, accountId }) => caches.get(provider)?.invalidate({ instance, accountId }),
  });
  const register = (descriptor: ProviderDescriptor, target: Router) => {
    const { id } = descriptor;
    const cache = caches.get(id) ?? createChangeRequestStatusCache<{ fetchedAt?: unknown }>({ ttlMs: 90000 });
    caches.set(id, cache);
    const mount = { target, descriptor, base: `/api/source-control/${id}`, cache, options,
      load: () => load(id), instance: requestedInstance(descriptor) };
    const retired = mountAuth(mount, flows);
    mountReads(mount, () => mountMutations(mount));
    retired();
  };
  for (const entry of providers.list()) register(entry, app);
  const invalidationCache = <Cause>(error: Cause) => {
    const { provider } = fields(fields(error).sourceControlIdentity);
    return isString(provider) ? caches.get(provider) : undefined;
  };
  const bound = async <Input, Result>(context: ProviderReadContext | undefined,
    select: (resources: Implementation['resources']) => ((input: Bound & Input) => Promise<Result>) | undefined, extra: Input) => {
    if (!context) throw unavailable();
    const impl = await load(context.provider);
    const method = select(impl.resources);
    if (!(method instanceof Function)) throw readContextError('SOURCE_CONTROL_CAPABILITY_UNSUPPORTED',
      'This source control provider does not support this operation', 501);
    const session = await account(impl, context.instance, context.accountId);
    try { return await method({ session, directory: context.directory, remote: context.primaryRemote, ...extra }); }
    catch (error) {
      const code = upstreamStatusOf(error);
      await invalidate(impl, invalidationCache(error), error);
      if (Number.isInteger(code) && Number(code) >= 400 && Number(code) < 600) fields(error).statusCode = Number(code);
      throw error;
    }
  };
  const source = (provider: ReadContextRequest['provider']) => {
    if (!isString(provider) || !providers.describe(provider)) {
      throw readContextError('INVALID_SOURCE_CONTROL_READ_CONTEXT', 'Change request source provider is invalid', 400);
    }
  };
  const trusted = (context?: ReadContextRequest) => {
    source(context?.provider);
    if (!validateReadContext) throw new TypeError('validateReadContext is not a function');
    return validateReadContext(context ?? {});
  };
  const flags = (context: ProviderReadContext | undefined, raw?: string) => {
    const revision = revisionOf(context ? providers.describe(context.provider) : null, raw);
    const result: ReadFlags = {};
    if (context?.linked) result.linked = true;
    if (revision) result.revision = revision;
    return result;
  };
  return Object.freeze<ReturnType<Register>>({
    mountExtension(descriptor) {
      const router = routers.Router();
      caches.delete(descriptor.id);
      register(descriptor, router);
      extensions.set(descriptor.id, router);
    },
    unmountExtension(id) { extensions.delete(id); caches.delete(id); },
    extensionDispatcher(req, res, next) {
      const id = /^\/api\/source-control\/(ext-[a-z0-9-]+)(?:\/|$)/.exec(req.path)?.[1];
      const router = id && extensions.get(id);
      return router ? router(req, res, next) : next();
    },
    invalidateBranchStatus({ directory, branch }) {
      for (const cache of caches.values()) cache.invalidate({ directory, branch });
    },
    async readLiveSummaries({ provider, instance, accountId, refs, issueRefs, discussionRefs = [], details = false }) {
      source(provider);
      const impl = await load(provider);
      const descriptor = providers.describe(provider);
      if (!descriptor) throw new TypeError("Cannot read properties of null (reading 'capabilities')");
      if (!impl.resources?.liveSummaries) return { connected: false };
      let session;
      try { session = await impl.auth.resolveAccount({ instance: descriptor.instance.normalize(instance), accountId: accountId ?? '', orCurrent: true }); }
      catch (error) {
        if (fields(error).sourceControlAccountUnavailable) return { connected: false };
        throw error;
      }
      try {
        const result = await impl.resources.liveSummaries({ session, refs, issueRefs,
          discussionRefs: descriptor.capabilities.discussions === true ? discussionRefs : [], details });
        return { connected: true, ...result };
      } catch (error) {
        await invalidate(impl, invalidationCache(error), error, true);
        throw error;
      }
    },
    async readChangeRequestPatch({ context, number, sourceRepo, revision }) {
      return bound(context, r => r.readChangeRequestPatch, { number, sourceRepo, ...flags(context, revision) });
    },
    async readChangeRequestFile({ context, number, sourceRepo, path, previousPath, status, revision, binary }) {
      return bound(context, r => r.readChangeRequestFile, { number, sourceRepo, path, previousPath, status, binary: binary || undefined, ...flags(context, revision) });
    },
    async readChangeRequestHead(input) {
      const context = await trusted(input?.context);
      return bound(context, r => r.readChangeRequestHead, { number: input.number, context });
    },
    async resolveChangeRequestSource(input) {
      const context = await trusted(input?.context);
      const { project, number, expectedHeadSha, requestedRemoteName } = input;
      return bound(context, r => r.resolveChangeRequestSource, { project, number, expectedHeadSha, requestedRemoteName, context });
    },
  });
};
