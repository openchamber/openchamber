import { desktopHostProbe, serverIdAt, type DesktopHost, type HostProbeResult } from './desktopHosts';

const IDENTITY_TIMEOUT_MS = 2_000;

export const probeSavedDesktopHost = async (host: DesktopHost, url: string, clientToken = host.clientToken): Promise<HostProbeResult> => {
  if (host.serverId && !host.relay && (clientToken || host.requestHeaders)) {
    const startedAt = performance.now();
    const answering = await serverIdAt(url, {}, IDENTITY_TIMEOUT_MS);
    if (answering && answering !== host.serverId) return { status: 'auth', latencyMs: performance.now() - startedAt };
  }
  return desktopHostProbe(url, {
    clientToken: clientToken || null,
    requestHeaders: host.requestHeaders || null,
    expectedServerId: host.relay?.serverId ?? null,
  }).catch((): HostProbeResult => ({ status: 'unreachable', latencyMs: 0 }));
};
