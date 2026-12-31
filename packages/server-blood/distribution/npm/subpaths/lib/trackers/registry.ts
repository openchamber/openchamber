import { binding } from '../../native.js';
import { linearTracker } from '../linear/tracker.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import { EXTENSION_PROVIDER_PREFIX, isExtensionProviderId, isProviderId, isReservedProviderId } from '../source-control/provider-id.js';
import type * as API from '../../../contracts/lib/trackers/registry.js';
import type { ExtensionTrackerEntry, RegisteredTrackerImplementation } from '../../../contracts/lib/trackers/registry.js';
export type { ExtensionTrackerEntry, RegisteredTrackerImplementation };

type Slot = { descriptor: ExtensionTrackerEntry['descriptor']; load: ExtensionTrackerEntry['load'];
  loading: Promise<RegisteredTrackerImplementation> | null; uncached: boolean };
const ids = { EXTENSION_PROVIDER_PREFIX, isExtensionProviderId, isProviderId, isReservedProviderId };
const register = binding<(entry: ExtensionTrackerEntry, builtIn: Map<string, Slot> | null, foreign: readonly string[], rules: typeof ids) => Slot>('trackers.register');
export const BUILT_IN_TRACKERS: typeof API.BUILT_IN_TRACKERS = Object.freeze([linearTracker]);
export const createTrackerRegistry: typeof API.createTrackerRegistry = (
  entries = BUILT_IN_TRACKERS, { foreignIds = sourceControlProviderDescriptors.list().map(({ id }) => id) } = {},
) => {
  const builtIn = new Map<string, Slot>();
  const extensions = new Map<string, Slot>();
  for (const entry of entries) {
    const slot = register(entry, builtIn, foreignIds, ids);
    builtIn.set(slot.descriptor.id, slot);
  }
  const find = (id: string) => builtIn.get(id) ?? extensions.get(id) ?? null;
  const descriptors = () => [...builtIn.values(), ...extensions.values()].map(slot => slot.descriptor);
  return Object.freeze({
    has: (id: string) => find(id) !== null,
    descriptor: (id: string) => find(id)?.descriptor ?? null,
    descriptors: () => Object.freeze(descriptors()),
    list: () => Object.freeze(descriptors().map(({ id }) => id)),
    uncached: (id: string) => find(id)?.uncached === true,
    async implementation(id: string) {
      const slot = find(id);
      if (!slot) return null;
      slot.loading ??= Promise.resolve().then(() => slot.load()).catch(error => {
        slot.loading = null;
        throw error;
      });
      return slot.loading;
    },
    attachExtension(entry: ExtensionTrackerEntry) {
      const slot = register(entry, null, foreignIds, ids);
      extensions.set(slot.descriptor.id, slot);
    },
    detachExtension: (id: string) => extensions.delete(id),
  });
};
