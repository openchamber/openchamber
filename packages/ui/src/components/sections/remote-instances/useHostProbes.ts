import React from 'react';
import { desktopHostProbe, getDesktopHostApiUrl, normalizeHostUrl, probeRelayDesktopHost, type DesktopHost, type HostProbeResult } from '@/lib/desktopHosts';

export function useHostProbes(hosts: readonly DesktopHost[], enabled: boolean): Record<string, HostProbeResult> {
  const [statuses, setStatuses] = React.useState<Record<string, HostProbeResult>>({});

  React.useEffect(() => {
    if (!enabled || hosts.length === 0) return;
    let cancelled = false;
    void Promise.all(hosts.map(async (host) => {
      const relayProbe = () => probeRelayDesktopHost(host.relay!, { clientToken: host.clientToken || null, requestHeaders: host.requestHeaders || null }).catch((): HostProbeResult => ({ status: 'unreachable', latencyMs: 0 }));
      if (host.relay && !host.apiUrl) {
        return [host.id, await relayProbe()] as const;
      }
      const url = normalizeHostUrl(getDesktopHostApiUrl(host));
      if (!url) {
        return [host.id, host.relay ? await relayProbe() : ({ status: 'unreachable', latencyMs: 0 } as HostProbeResult)] as const;
      }
      const direct = await desktopHostProbe(url, {
        clientToken: host.clientToken || null,
        requestHeaders: host.requestHeaders || null,
        expectedServerId: host.relay?.serverId ?? null,
      })
        .catch((): HostProbeResult => ({ status: 'unreachable', latencyMs: 0 }));
      if ((direct.status === 'unreachable' || direct.status === 'wrong-service' || direct.status === 'incompatible') && host.relay) {
        const relayResult = await relayProbe();
        if (relayResult.status === 'ok' || relayResult.status === 'relay-limit') return [host.id, relayResult] as const;
      }
      return [host.id, direct] as const;
    })).then((entries) => {
      if (cancelled) return;
      setStatuses(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [hosts, enabled]);

  return statuses;
}
