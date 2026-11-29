import React from 'react';
import { loadIntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { getCredentialConnections } from '@/components/sections/providers/providerAuth';
import { isVexonProviderId } from '@/components/sections/providers/vexon-providers';

interface VexonCredentialIds {
  ids: string[];
  refresh: () => Promise<void>;
}

export const useVexonCredentialIds = (directory: string | null): VexonCredentialIds => {
  const [ids, setIds] = React.useState<string[]>([]);

  const refresh = React.useCallback(async () => {
    try {
      const catalog = await loadIntegrationCatalog(directory);
      const found = catalog.integrations
        .filter((integration) => isVexonProviderId(integration.id))
        .flatMap((integration) => getCredentialConnections(integration).map((credential) => credential.id));
      setIds([...new Set(found)]);
    } catch (error) {
      console.warn('[providers] could not read the Vexon credentials:', error);
      setIds([]);
    }
  }, [directory]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  return { ids, refresh };
};
