import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import { extensionProviderId } from '../source-control/provider-id.js';
import { createExtensionQuotaProvider, isQuotaGuest } from './extension-quota.js';
import type { ExtensionQuotaProvidersDependencies as Options } from '../../../contracts/lib/quota/extension-quotas.js';
import type { ExtensionQuotaProviderDependencies as Adapter, QuotaGuest } from '../../../contracts/lib/quota/extension-quota.js';

type Guests = Map<string | null, QuotaGuest>;
type Registry = Awaited<ReturnType<Options['loadRegistry']>>;
type Create = (guest: Adapter['guest'], contribution: Adapter['contribution']) => ReturnType<typeof createExtensionQuotaProvider>;
const candidates = binding<(list: Awaited<ReturnType<Options['listGuests']>>, filter: typeof isQuotaGuest, id: typeof extensionProviderId) => Guests>('quota.candidates');
const apply = binding<(state: Map<string | null, string>, guests: Guests, registry: Registry, create: Create) => boolean>('quota.reconcile');
export function createExtensionQuotaProviders({
  listGuests, currentGuest, loadRegistry, persistPath, proxyServiceRequest: proxy, readCredentials,
  emitChanged, warn = (...args) => console.warn(...args),
}: Options) {
  const state = new Map<string | null, string>();
  let queue = Promise.resolve();
  const run = async () => {
    let list;
    try { list = await listGuests(); }
    catch (error) {
      warn('[quota] the extension catalog could not be read:',
        hasProperties(error) ? error.message ?? error : error);
      return;
    }
    const guests = candidates(list, isQuotaGuest, extensionProviderId);
    if (!guests.size && !state.size) return;
    const changed = apply(state, guests, await loadRegistry(), (guest, contribution) => createExtensionQuotaProvider({
      guest, contribution, currentGuest, reconcile, persistPath, proxy, readCredentials, warn,
    }));
    if (changed) emitChanged();
  };
  const reconcile = (): Promise<void> => { queue = queue.then(run, run); return queue; };
  return Object.freeze({ reconcile, deactivated: () => reconcile() });
}
