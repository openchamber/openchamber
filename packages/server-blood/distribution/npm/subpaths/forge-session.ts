import type { ProviderSession } from './lib/source-control/provider-contract.js';

type Operations = Record<string, (...args: never[]) => Promise<object | void>>;
export function forgeSession<Service extends Operations>(provider: string, create: (session: ProviderSession, canonicalReads: boolean) => Service) {
  const active = new WeakMap<ProviderSession, Service>();
  return (session: ProviderSession, canonicalReads = true) => {
    const cached = active.get(session);
    if (cached) return cached;
    const service = create(session, canonicalReads);
    const sourceControlIdentity = { provider, instance: session.instance, accountId: session.accountId };
    const methods: Operations = service;
    for (const [name, run] of Object.entries(methods)) {
      if (!(run instanceof Function)) continue;
      methods[name] = async (...args) => {
        try { return await run(...args); }
        catch (error) {
          if (Object(error) !== error) throw new TypeError('Cannot attach source control account to resource failure');
          throw Object.assign(Object(error), { sourceControlIdentity, sourceControlPersistedAccount: session.persisted });
        }
      };
    }
    active.set(session, service);
    return service;
  };
}
