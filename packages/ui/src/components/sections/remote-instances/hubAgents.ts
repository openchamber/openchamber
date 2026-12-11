import type { HubAgentsAPI, RemoteClientRecord } from '@/lib/api/remote-client-record';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

export interface HubAgentsActions {
  clientAuth: HubAgentsAPI | undefined;
  onChanged: () => void;
  onError: (message: string | null) => void;
}

export async function allowHubAgents(hubs: readonly RemoteClientRecord[], allowed: boolean, { clientAuth, onChanged, onError }: HubAgentsActions) {
  if (!clientAuth) return;
  const isCurrent = captureRuntimeInstance();
  onError(null);
  try {
    await Promise.all(hubs.map((hub) => clientAuth.setAgentsOff(hub.id, !allowed)));
    if (isCurrent()) onChanged();
  } catch (error) {
    if (isCurrent()) onError(error instanceof Error ? error.message : String(error));
  }
}
