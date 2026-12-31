import { z } from 'zod';
import { GUEST_CAPABILITIES, GUEST_URL_SCHEMES_MAX, requestedGuestCapabilities, type GuestCapability } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { listInstalledGuests } from './catalog.js';
import { guestGrantScope } from './grant-scope.js';
import { readExtensionStore, setCapabilityGrants, withGuestCheckoutLock } from './persist.js';
import type * as API from '../../../contracts/lib/guests/capability-approval.js';

export const capabilityGrantSchema = z.object({
  granted: z.array(z.enum(GUEST_CAPABILITIES)).max(GUEST_CAPABILITIES.length),
  urlSchemes: z.array(z.string().max(64)).max(GUEST_URL_SCHEMES_MAX).optional(),
});
const statusOf = binding<(granted: GuestCapability[], blocked: GuestCapability[] | undefined,
  requested: GuestCapability[], shown: string[] | undefined, current: string[]) => 200 | 400 | 403 | 409>('spaces.grantStatus');
type Result = Awaited<ReturnType<typeof API.recordGuestCapabilityGrants>>;
export const recordGuestCapabilityGrants: typeof API.recordGuestCapabilityGrants = (persistPath, id, granted, shown = {}) =>
  withGuestCheckoutLock<Result>(persistPath, async () => {
    const guests = await listInstalledGuests({ persistPath, underCheckoutLock: true });
    const guest = guests.find(entry => entry.id === id);
    if (!guest) return { ok: false, status: 404, body: { error: 'not-found' } };
    const scope = guestGrantScope(guest);
    const schemes = shown.urlSchemes && [...new Set(shown.urlSchemes)].sort();
    const status = statusOf(granted, guest.enterpriseBlocked, requestedGuestCapabilities(guest), schemes, scope.urlSchemes ?? []);
    if (status === 403) return { ok: false, status, body: { error: 'enterprise-mode', capabilities: guest.enterpriseBlocked } };
    if (status !== 200) return { ok: false, status, body: { error: status === 409 ? 'stale-approval' : 'invalid-request' } };
    const previousScope = (await readExtensionStore(persistPath)).capabilityScopes?.[id];
    await setCapabilityGrants(id, persistPath, granted, granted.length ? scope : null, guest.packageRoot);
    return { ok: true, scope, previousScope };
  });
