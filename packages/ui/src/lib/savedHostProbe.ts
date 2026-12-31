import { askSavedServerId } from './runtime-server-identity';
import { desktopHostProbe, serverIdAt, type DesktopHost, type HostProbeResult } from './desktopHosts';

const IDENTITY_TIMEOUT_MS = 2_000;

export const probeSavedDesktopHost = async (host: DesktopHost, url: string, clientToken = host.clientToken): Promise<HostProbeResult> => {
  if (host.serverId && !host.relay && (clientToken || host.requestHeaders)) {
    const answer = await askSavedServerId(url, host.requestHeaders);
    if (answer.kind === 'unnamed' || answer.kind === 'refused' || (answer.kind === 'named' && answer.serverId !== host.serverId)) return { status: 'auth', latencyMs: 0 };
  }
  // The shell checks the name again before it sends the login, and reaches servers that refuse this page's origin.
  const probe = await desktopHostProbe(url, {
    clientToken: clientToken || null,
    requestHeaders: host.requestHeaders || null,
    expectedServerId: host.relay?.serverId ?? host.serverId ?? null,
  }).catch((): HostProbeResult => ({ status: 'unreachable', latencyMs: 0 }));
  return host.serverId && !host.relay && probe.status === 'wrong-service' ? { ...probe, status: 'auth' } : probe;
};

export const editSavedDesktopHost = async (host: DesktopHost, edit: Pick<DesktopHost, 'label' | 'url' | 'clientToken' | 'requestHeaders'>): Promise<DesktopHost> => {
  const mayBeAnotherServer = host.serverId && !host.relay && edit.clientToken && edit.clientToken !== host.clientToken;
  const answering = mayBeAnotherServer ? await serverIdAt(edit.url, {}, IDENTITY_TIMEOUT_MS) : undefined;
  return { ...host, ...edit, apiUrl: edit.url, serverId: answering ?? host.serverId };
};
