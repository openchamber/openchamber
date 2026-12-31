import { isGuestApproved, requestedGuestCapabilities, serviceProvides } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { buildExtensionDescriptor } from './extension-descriptor.js';
import { extensionProviderId } from './provider-id.js';
import type { ExtensionProvidersOptions, SourceControlProviderGuest } from '../../../contracts/lib/source-control/extension-providers.js';
export type { ExtensionProvidersOptions, SourceControlProviderGuest };
type Api = typeof import('../../../contracts/lib/source-control/extension-providers.js');
const sdk = {
  extensionProviderId, isGuestApproved, requestedGuestCapabilities, serviceProvides,
  build(args: Parameters<typeof buildExtensionDescriptor>[0]) {
    try { return buildExtensionDescriptor(args); }
    catch (error) {
      console.warn(`[source-control] ${args.guestId} cannot serve a Git host:`, error instanceof Error ? error.message : error);
      return null;
    }
  },
};
type Guest = Parameters<Api['isSourceControlProviderGuest']>[0];
const eligible = binding<(guest: Guest, services: typeof sdk) => boolean>('forges.extGuest');
export const isSourceControlProviderGuest = (guest: Guest): guest is SourceControlProviderGuest => eligible(guest, sdk);
type Registered = { [id: string]: { descriptorKey: string; key: string; descriptor: ReturnType<typeof buildExtensionDescriptor> } };
const refresh = binding<(guests: Awaited<ReturnType<ExtensionProvidersOptions['listGuests']>>, services: typeof sdk,
  registered: Registered, options: ExtensionProvidersOptions) => void>('forges.extRefresh');
export const createExtensionProviders: Api['createExtensionProviders'] = options => {
  const { listGuests, dropSection } = options;
  const registered: Registered = {};
  let queue = Promise.resolve();
  const run = async () => refresh(await listGuests(), sdk, registered, options);
  const reconcile = () => {
    queue = queue.then(run, run);
    return queue;
  };
  return Object.freeze({
    reconcile,
    async deactivated({ guestId, removed = false }: { guestId: string; removed?: boolean }) {
      await reconcile();
      const id = extensionProviderId(guestId);
      if (removed && id) await dropSection(id);
    },
  });
};
