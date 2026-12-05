import { requestedGuestCapabilities, type GuestCapability } from '@openchamber/sdk';

import { listInstalledGuests } from './catalog.js';
import { guestGrantScope } from './grant-scope.js';
import { readExtensionStore, setCapabilityGrants, withGuestCheckoutLock, type CapabilityScope } from './persist.js';

type GrantResult =
  | { ok: true; scope: CapabilityScope; previousScope: CapabilityScope | undefined }
  | { ok: false; status: number; body: { error: string; capabilities?: GuestCapability[] } };

export const recordGuestCapabilityGrants = (persistPath: string, id: string, granted: GuestCapability[]) => withGuestCheckoutLock(persistPath, async (): Promise<GrantResult> => {
  const guest = (await listInstalledGuests({ persistPath, underCheckoutLock: true })).find((entry) => entry.id === id);
  if (!guest) return { ok: false, status: 404, body: { error: 'not-found' } };
  if (guest.enterpriseBlocked?.some((capability) => granted.includes(capability))) {
    return { ok: false, status: 403, body: { error: 'enterprise-mode', capabilities: guest.enterpriseBlocked } };
  }
  const requested = requestedGuestCapabilities(guest);
  const matchesRequest = granted.length === requested.length && requested.every((capability) => granted.includes(capability));
  if (granted.length > 0 && !matchesRequest) return { ok: false, status: 400, body: { error: 'invalid-request' } };
  const scope = guestGrantScope(guest);
  const previousScope = (await readExtensionStore(persistPath)).capabilityScopes?.[guest.id];
  await setCapabilityGrants(guest.id, persistPath, granted, granted.length > 0 ? scope : null, guest.packageRoot);
  return { ok: true, scope, previousScope };
});
