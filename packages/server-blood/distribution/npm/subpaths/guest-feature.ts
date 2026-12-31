import { isGuestApproved, requestedGuestCapabilities } from '@openchamber/sdk';
import type { GuestRecord } from './lib/guests/contracts.js';
import { binding } from './native.js';

const approved = binding<(guest: GuestRecord, capability: 'marks' | 'service',
  requested: typeof requestedGuestCapabilities, check: typeof isGuestApproved) => boolean>('spaces.featureApproved');
export const guestFeature = (guest: GuestRecord, capability: 'marks' | 'service') =>
  approved(guest, capability, requestedGuestCapabilities, isGuestApproved);
