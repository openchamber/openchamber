import type { AccountMachine } from '@/lib/account/machines';

import type { MobileTransportCandidate } from './mobileConnections';
import { normalizeConnectionUrl } from './mobileConnectionRequests';

const candidateRank = (candidate: MobileTransportCandidate): number => {
  if (candidate.kind === 'relay') return 2;
  return candidate.url.startsWith('https://') ? 0 : 1;
};

const routeCandidate = (route: AccountMachine['routes'][number]): MobileTransportCandidate[] => {
  if (route.kind === 'relay') {
    return [{ kind: 'relay', relay: { relayUrl: route.relayUrl, serverId: route.serverId, hostEncPubJwk: route.hostEncPubJwk } }];
  }
  if (!/^https?:\/\//i.test(route.url)) return [];
  return [{ kind: 'direct', url: normalizeConnectionUrl(route.url) }];
};

export const accountMachineCandidates = (machine: AccountMachine): MobileTransportCandidate[] =>
  machine.routes
    .flatMap(routeCandidate)
    .sort((left, right) => candidateRank(left) - candidateRank(right));
