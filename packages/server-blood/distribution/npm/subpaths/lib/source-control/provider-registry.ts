import { binding } from '../../native.js';
import { sourceControlProviderDescriptors } from './provider-descriptors.js';
import { isInsecureHttpOrigin } from './origin-instance.js';
import type { AccountEventPayloads, ProviderServices, RegisteredProvider } from '../../../contracts/lib/source-control/provider-registry.js';
import type { createExtensionProvider } from './extension-provider.js';
export type * from '../../../contracts/lib/source-control/provider-registry.js';
type Api = typeof import('../../../contracts/lib/source-control/provider-registry.js');
type Registry = ReturnType<Api['createSourceControlProviders']>;
type Options = Parameters<Api['createSourceControlProviders']>[0];
type Registration = Parameters<Registry['registerExtension']>[0];
type Entry = Registration & { services: NonNullable<Options['extensionServices']>;
  loading: Promise<ReturnType<typeof createExtensionProvider>> | null };
type Extensions = Map<string, Entry>;
type Listener = Parameters<Registry['events']['subscribe']>[0];
const attach = binding<(extensions: Extensions, descriptors: Registry['descriptors'], services: Options['extensionServices'],
  registration: Registration) => void>('forges.registerExtension');
const detach = binding<(extensions: Extensions, descriptors: Registry['descriptors'], id: string) => Entry | null>('forges.detachExtension');
const services = binding<(shared: Omit<ProviderServices, 'descriptor'> & Pick<Options, 'hostServices'>,
  descriptor: ProviderServices['descriptor']) => ProviderServices>('forges.providerServices');
const confirmed = binding<(entries: ReturnType<Registry['list']>, extensions: Extensions,
  loaders: Loaders) => ReturnType<Registry['list']>>('forges.confirmedProviders');
const transport = binding<(provider: RegisteredProvider | null, input: Parameters<Registry['readTransportCredential']>[0]) =>
  ReturnType<Registry['readTransportCredential']> | null>('forges.readTransport');
const builtIns = Object.freeze({
  github: () => import('../github/provider.js'),
  gitlab: () => import('../gitlab/provider.js'),
  gitea: () => import('../gitea/provider.js'),
  gerrit: () => import('../gerrit/provider.js'),
  forgejo: () => import('../forgejo/provider.js'),
});
type Loaders = NonNullable<Options['loaders']> | typeof builtIns;
type Loader = NonNullable<NonNullable<Options['loaders']>[string]>;
type Loading = Map<string, Promise<RegisteredProvider>>;
const loadProvider = binding<(id: string, extensions: Extensions, descriptors: Registry['descriptors'], loaders: Loaders,
  loading: Loading, extension: (entry: Entry) => NonNullable<Entry['loading']>,
  builtin: (id: string, descriptor: ProviderServices['descriptor'], load: Loader) => Promise<RegisteredProvider>) =>
  ReturnType<Registry['implementation']>>('forges.loadProvider');
export const createAccountEvents: Api['createAccountEvents'] = () => {
  const listeners: Listener[] = [];
  const emit = <K extends keyof AccountEventPayloads>(key: K) => async (value: AccountEventPayloads[K]) => {
    for (const listener of listeners.slice()) await listener[key]?.(value);
  };
  return Object.freeze<Registry['events']>({
    connected: emit('connected'), invalidated: emit('invalidated'), removed: emit('removed'),
    subscribe(listener) {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },
  });
};
export const createSourceControlProviders: Api['createSourceControlProviders'] = ({
  authStore, readSettings = async () => ({}), configRoot, fetch, hostServices = {},
  descriptors = sourceControlProviderDescriptors, loaders: supplied, extensionServices = null,
}) => {
  const loaders = supplied ?? builtIns;
  const events = createAccountEvents();
  const shared = { authStore, events, readSettings, configRoot, fetch, hostServices };
  const extensions: Extensions = new Map();
  const loading = new Map<string, Promise<RegisteredProvider>>();
  const extension = (entry: Entry) => {
    const pending = import('./extension-provider.js').then(module => module.createExtensionProvider({
      ...entry.services, descriptor: entry.descriptor, guest: entry.guest, store: authStore.section(entry.descriptor.id), events,
    }));
    pending.catch(() => { entry.loading = null; });
    return pending;
  };
  const builtin = (id: string, descriptor: ProviderServices['descriptor'], load: Loader) => {
    const pending = load().then(module => module.createProvider(services(shared, descriptor)));
    pending.catch(() => loading.delete(id));
    return pending;
  };
  const implementation: Registry['implementation'] = id => loadProvider(id, extensions, descriptors, loaders, loading, extension, builtin);
  return Object.freeze<Registry>({
    descriptors, events,
    registerExtension: registration => attach(extensions, descriptors, extensionServices, registration),
    unregisterExtension(id) {
      const previous = detach(extensions, descriptors, id);
      if (!previous) return false;
      previous.loading?.then(provider => provider.dispose(), () => undefined);
      return true;
    },
    has: id => descriptors.has(id), list: () => descriptors.list(), describe: id => descriptors.get(id), implementation,
    async confirmedHttpOrigins() {
      const entries = confirmed(descriptors.list(), extensions, loaders);
      const origins = await Promise.all(entries.map(async descriptor => {
        try {
          const known = await authStore.section(descriptor.id).listInstances();
          return known.filter(origin => {
            try { return isInsecureHttpOrigin(origin) && descriptor.instance.normalize(origin) === origin; }
            catch { return false; }
          });
        } catch { return []; }
      }));
      return [...new Set(origins.flat())];
    },
    readTransportCredential: async request => transport(await implementation(request.provider), request),
  });
};
