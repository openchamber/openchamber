import { GUEST_CAPABILITIES, GUEST_TOOLS_MAX, GUEST_TOOL_MATCH_MAX, GUEST_URL_SCHEMES_MAX, requestedGuestCapabilities, type GuestCapability } from '@openchamber/sdk';
import { z } from 'zod';

import { listInstalledGuests } from './catalog.js';
import { guestGrantScope } from './grant-scope.js';
import { readExtensionStore, setCapabilityGrants, withGuestCheckoutLock, type CapabilityScope } from './persist.js';

type GrantResult =
  | { ok: true; scope: CapabilityScope; previousScope: CapabilityScope | undefined }
  | { ok: false; status: number; body: { error: string; capabilities?: GuestCapability[] } };

export const capabilityGrantSchema = z.object({
  granted: z.array(z.enum(GUEST_CAPABILITIES)).max(GUEST_CAPABILITIES.length),
  urlSchemes: z.array(z.string().max(64)).max(GUEST_URL_SCHEMES_MAX).optional(),
  toolFrames: z.array(z.string().max(GUEST_TOOL_MATCH_MAX)).max(GUEST_TOOLS_MAX).optional(),
});

type ShownGrantScope = { urlSchemes?: string[] | undefined; toolFrames?: string[] | undefined };

const sameShownList = (shown: string[] | undefined, current: string[] | undefined) => {
  const a = [...new Set(shown ?? [])].sort();
  const b = current ?? [];
  return a.length === b.length && a.every((value, index) => value === b[index]);
};

export const recordGuestCapabilityGrants = (persistPath: string, id: string, granted: GuestCapability[], shown: ShownGrantScope = {}) => withGuestCheckoutLock(persistPath, async (): Promise<GrantResult> => {
  const guest = (await listInstalledGuests({ persistPath, underCheckoutLock: true })).find((entry) => entry.id === id);
  if (!guest) return { ok: false, status: 404, body: { error: 'not-found' } };
  if (guest.enterpriseBlocked?.some((capability) => granted.includes(capability))) {
    return { ok: false, status: 403, body: { error: 'enterprise-mode', capabilities: guest.enterpriseBlocked } };
  }
  const requested = requestedGuestCapabilities(guest);
  const matchesRequest = granted.length === requested.length && requested.every((capability) => granted.includes(capability));
  if (granted.length > 0 && !matchesRequest) return { ok: false, status: 400, body: { error: 'invalid-request' } };
  const scope = guestGrantScope(guest);
  if (granted.includes('urlSchemes') && (!shown.urlSchemes || !sameShownList(shown.urlSchemes, scope.urlSchemes))) {
    return { ok: false, status: 409, body: { error: 'stale-approval' } };
  }
  if (granted.includes('toolFrames') && (!shown.toolFrames || !sameShownList(shown.toolFrames, scope.toolFrames))) {
    return { ok: false, status: 409, body: { error: 'stale-approval' } };
  }
  const previousScope = (await readExtensionStore(persistPath)).capabilityScopes?.[guest.id];
  await setCapabilityGrants(guest.id, persistPath, granted, granted.length > 0 ? scope : null, guest.packageRoot);
  return { ok: true, scope, previousScope };
});
