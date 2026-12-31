import { binding } from '../../native.js';
import { hasProperties } from '../shared/guards.js';
import { extensionProviderId } from '../source-control/provider-id.js';
import { buildExtensionTrackerDescriptor } from './extension-descriptor.js';
import { createExtensionTracker, isTrackerGuest } from './extension-tracker.js';
import type * as API from '../../../contracts/lib/trackers/extension-trackers.js';
import type { StoredTracker } from './extension-accounts.js';
import type { TrackerGuest } from './extension-tracker.js';
import type { TrackerDescriptor } from './tracker-contract.js';
export type { ExtensionTrackersOptions } from '../../../contracts/lib/trackers/extension-trackers.js';

type Guests = Awaited<ReturnType<API.ExtensionTrackersOptions['listGuests']>>;
type Keys = { descriptorKey: string; key: string };
type Registered = Keys & { descriptor: TrackerDescriptor; adapter: ReturnType<typeof createExtensionTracker>; guestId: string };
const eligible = binding<(guests: Guests, valid: typeof isTrackerGuest, id: typeof extensionProviderId) => Map<string, TrackerGuest>>('trackers.eligible');
const sitesOf = binding<(stored: StoredTracker | null) => string[]>('trackers.knownSites');
const keysOf = binding<(guest: TrackerGuest, sites: string[]) => Keys>('trackers.guestKeys');
const reason = <E>(error: E) => hasProperties(error) ? error.message ?? error : error;

export const createExtensionTrackers: typeof API.createExtensionTrackers = ({
  listGuests, currentGuest, registry, accounts, handles, oauth, sessionStatus, proxyServiceRequest: proxy, persistPath, emitChanged,
  now = Date.now, warn = (...args) => console.warn(...args),
}) => {
  const registered = new Map<string, Registered>();
  let queue = Promise.resolve();
  function detach(id: string) {
    const previous = registered.get(id);
    if (!previous) return false;
    registered.delete(id);
    registry.detachExtension(id);
    sessionStatus.forget(id);
    handles.revokeGuest(previous.guestId);
    previous.adapter.dispose();
    return true;
  }
  async function refresh(id: string, guest: TrackerGuest) {
    let instances: string[] = [];
    try { instances = sitesOf(await accounts.read(id)); }
    catch (error) { warn(`[trackers] ${id}: the account store could not be read:`, reason(error)); }
    const keys = keysOf(guest, instances);
    const previous = registered.get(id);
    if (previous?.key === keys.key) return false;
    const { tracker: contribution, id: guestId, name, packageRoot, service, capabilityGrants } = guest;
    let descriptor;
    try {
      descriptor = previous?.descriptorKey === keys.descriptorKey ? previous.descriptor
        : buildExtensionTrackerDescriptor({ guestId, contribution, instances });
    } catch (error) {
      warn(`[trackers] ${guestId} cannot serve a tracker:`, reason(error));
      return detach(id);
    }
    if (previous) sessionStatus.forget(id);
    const adapter = createExtensionTracker({
      descriptor, guest: { id: guestId, name, packageRoot, service, capabilityGrants }, contribution, currentGuest, reconcile,
      accounts, handles, oauth, persistPath, proxy, healthChanged: emitChanged, now, warn,
    });
    registry.attachExtension({ descriptor, load: async () => adapter, uncached: !!contribution.auth.login });
    registered.set(id, { ...keys, descriptor, adapter, guestId });
    return true;
  }
  async function run() {
    let guests;
    try { guests = eligible(await listGuests(), isTrackerGuest, extensionProviderId); }
    catch (error) {
      warn('[trackers] the extension catalog could not be read:', reason(error));
      return;
    }
    let changed = false;
    for (const [id, guest] of guests) if (await refresh(id, guest)) changed = true;
    for (const id of [...registered.keys()]) if (!guests.has(id) && detach(id)) changed = true;
    if (changed) emitChanged();
  }
  function reconcile() {
    queue = queue.then(run, run);
    return queue;
  }
  return Object.freeze({
    reconcile,
    async deactivated({ guestId, removed = false }: { guestId: string; removed?: boolean }) {
      const id = extensionProviderId(guestId);
      if (id) {
        oauth.dropProvider(id);
        accounts.cancelConnect(id);
      }
      await reconcile();
      if (removed && id) await accounts.remove(id);
    },
  });
};
