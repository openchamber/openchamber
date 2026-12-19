import React from 'react';
import { opencodeClient } from '@/lib/opencode/client';
import { getRuntimeKey } from '@/lib/runtime-switch';

const gatewayPlugins = new Set(['bifrost', 'kong', 'litellm', 'portkey']);

export function useProviderDiscovery(directory: string | null, providerID: string) {
  const runtime = getRuntimeKey();
  const [target, setTarget] = React.useState<{ directory: string | null; runtime: string } | null>(null);
  React.useEffect(() => {
    let current = true;
    setTarget(null);
    void opencodeClient.getScopedSdkClient(directory).server.info().then(({ version }) => {
      const release = /^v?2\.(\d+)\./.exec(version);
      if (current && release && Number(release[1]) >= 6) setTarget({ directory, runtime });
    }, (error) => console.warn('Could not check provider discovery support', error));
    return () => { current = false; };
  }, [directory, runtime]);
  return target?.runtime === runtime && target.directory === directory && !gatewayPlugins.has(providerID.trim());
}
