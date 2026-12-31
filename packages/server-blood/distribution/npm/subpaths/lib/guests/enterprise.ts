import { requestedGuestCapabilities, type GuestCapability } from '@openchamber/sdk';
import { binding } from '../../native.js';
import { readEnterprisePolicy } from '../enterprise-mode.js';
import type { enterpriseBlockedCapabilities as Blocked } from '../../../contracts/lib/guests/enterprise.js';

const blocked = binding<(source: string | undefined, policy: ReturnType<typeof readEnterprisePolicy>,
  capabilities: GuestCapability[], url?: string) => GuestCapability[]>('spaces.enterprise');
export function enterpriseBlockedCapabilities(guest: Parameters<typeof Blocked>[0],
  { source, gitUrl }: Parameters<typeof Blocked>[1] = {}, policy = readEnterprisePolicy()) {
  return policy.enterpriseMode ? blocked(source, policy, requestedGuestCapabilities(guest), gitUrl) : [];
}
