import React from 'react';
import { getCredentialConnections, type CredentialConnection } from '@/components/sections/providers/providerAuth';
import { getIntegrationClient, subscribeCredentialChanges } from '@/lib/opencode/integration-catalog';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

const NO_CREDENTIALS: readonly CredentialConnection[] = [];

export const useFolderCredentials = (integrationID: string, directory: string | null): readonly CredentialConnection[] => {
  const [reading, setReading] = React.useState({ directory, credentials: NO_CREDENTIALS });
  React.useEffect(() => {
    if (!directory) return undefined;
    let latest = 0;
    const isCurrentRuntime = captureRuntimeInstance();
    const read = async () => {
      const request = ++latest;
      try {
        const { data } = await getIntegrationClient(directory).integration.get({ integrationID });
        if (request === latest && isCurrentRuntime()) setReading({ directory, credentials: getCredentialConnections(data) });
      } catch (error) {
        console.warn('Failed to read the accounts of a folder:', error);
      }
    };
    void read();
    const unsubscribe = subscribeCredentialChanges(() => { void read(); });
    return () => {
      latest += 1;
      unsubscribe();
    };
  }, [directory, integrationID]);
  return directory && reading.directory === directory ? reading.credentials : NO_CREDENTIALS;
};
