import { binding } from '../../native.js';
import type { HealthRouteDependencies } from '../../../contracts/lib/server-frame/health-route.js';

export const summarizeStartError = binding<(message: string | null) => string | null>('http.startError');
type Snapshot = ReturnType<HealthRouteDependencies['getHealthSnapshot']>;
const publicSnapshot = binding<(snapshot: Snapshot) => Snapshot>('http.health');

export function registerHealthRoute({
  app, getHealthSnapshot, resolveServerId, openchamberVersion, runtimeName,
  compatibility = {}, getCompatibility = () => compatibility, isLocalPeer,
}: HealthRouteDependencies) {
  app.get('/health', async (request, response) => {
    const serverId = await resolveServerId();
    const status = {
      status: 'ok', timestamp: new Date().toISOString(), openchamberVersion, runtime: runtimeName,
      compatibility: await getCompatibility(), ...(serverId ? { serverId } : {}),
    };
    const snapshot = getHealthSnapshot();
    return response.json({ ...status, ...(isLocalPeer(request) ? snapshot : publicSnapshot(snapshot)) });
  });
}
