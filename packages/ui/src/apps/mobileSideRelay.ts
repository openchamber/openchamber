import { accountRelayWake } from '@/lib/account/relayWake';
import { SideRelayError, type SavedRelayRoute } from '@/lib/relay/side-relay';

import { RELAY_CONNECT_TIMEOUT_MS } from './mobileConnectionRequests';
import { findActiveConnection, probeRelaySession, pushServerIdOf, relayCandidateOf, releaseHeldRelayTunnel } from './mobileConnections';

const DEVICE_REFUSED_STATUSES = new Set([200, 401, 403]);

export const mobileSideRelay = async (): Promise<SavedRelayRoute | null> => {
  const connection = findActiveConnection();
  if (!connection) return null;
  const relay = relayCandidateOf(connection);
  if (!relay || pushServerIdOf(connection) !== relay.serverId) return { openRelay: null };
  return {
    openRelay: async (token) => {
      await accountRelayWake(connection.instanceId)?.();
      const { outcome, tunnel, sessionStatus } = await probeRelaySession(relay, token, undefined, RELAY_CONNECT_TIMEOUT_MS, { keepTunnel: true });
      if (!tunnel) {
        const refused = (outcome === 'auth-failed' || outcome === 'needs-login') && sessionStatus !== undefined && DEVICE_REFUSED_STATUSES.has(sessionStatus);
        throw new SideRelayError(`The relay is not usable: ${outcome}`, refused ? 'pair-again' : 'unsent');
      }
      return { client: tunnel.client, close: () => releaseHeldRelayTunnel(tunnel) };
    },
  };
};
