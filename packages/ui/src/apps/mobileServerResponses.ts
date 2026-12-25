import { forgetRelayResponses } from '@/lib/relay/response-store';
import { relayCandidateOf, type MobileSavedConnection } from './mobileConnections';

export const forgetServerResponses = async (removed: MobileSavedConnection, connections: readonly MobileSavedConnection[]): Promise<void> => {
  const serverId = relayCandidateOf(removed)?.serverId;
  const isStillSaved = connections.some((connection) => connection.id !== removed.id && relayCandidateOf(connection)?.serverId === serverId);
  if (serverId && !isStillSaved) await forgetRelayResponses([serverId]);
};
