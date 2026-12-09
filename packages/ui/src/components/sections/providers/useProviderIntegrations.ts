import React from 'react';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { loadIntegrationCatalog, peekIntegrationCatalog, subscribeCredentialChanges, type IntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { subscribeToConfigCatalogInvalidation } from '@/sync/sync-refs';
import { subscribeStreamGap } from '@/sync/stream-gap';
import { subscribeServerRestart } from '@/sync/server-connect';
import { toast } from '@/components/ui';

export function useProviderIntegrations(directory: string | null, runtimeKey: string) {
  const { t } = useI18n();
  const [read, setRead] = React.useState<{
    directory: string | null;
    runtimeKey: string;
    catalog: IntegrationCatalog | null;
    failed: boolean;
  }>(() => ({ directory, runtimeKey, catalog: peekIntegrationCatalog(directory), failed: false }));
  const currentRead = read.directory === directory && read.runtimeKey === runtimeKey ? read : null;
  const [reloadRevision, setReloadRevision] = React.useState(0);

  React.useEffect(() => {
    let revision = 0;
    let settled = false;
    const isCurrentRuntime = captureRuntimeInstance();

    const loadIntegrations = async (background: boolean) => {
      const requested = ++revision;
      try {
        const catalog = await loadIntegrationCatalog(directory);
        if (requested !== revision || !isCurrentRuntime()) return;
        settled = true;
        setRead({ directory, runtimeKey, catalog, failed: false });
      } catch (error) {
        if (requested !== revision || !isCurrentRuntime()) return;
        settled = true;
        console.error('Failed to load provider integrations:', error);
        if (background) return;
        setRead((previous) => ({
          directory,
          runtimeKey,
          catalog: previous.directory === directory && previous.runtimeKey === runtimeKey ? previous.catalog : null,
          failed: true,
        }));
        toast.error(t('settings.providers.page.toast.authMethodsLoadFailed'));
      }
    };

    const refresh = () => { void loadIntegrations(settled); };
    const unsubscribeConfig = subscribeToConfigCatalogInvalidation(directory ?? opencodeClient.getDirectory(), refresh);
    const unsubscribeCredentials = subscribeCredentialChanges(refresh, directory);
    const refreshForRuntime = (eventRuntimeKey: string) => {
      if (eventRuntimeKey === runtimeKey && getRuntimeKey() === runtimeKey) refresh();
    };
    const unsubscribeGap = subscribeStreamGap(refreshForRuntime);
    const unsubscribeRestart = subscribeServerRestart(refreshForRuntime);
    void loadIntegrations(false);
    return () => {
      revision += 1;
      unsubscribeConfig();
      unsubscribeCredentials();
      unsubscribeGap();
      unsubscribeRestart();
    };
  }, [directory, runtimeKey, reloadRevision, t]);

  const refreshIntegrations = React.useCallback(() => {
    setReloadRevision((revision) => revision + 1);
  }, []);

  const markCredentialSaved = React.useCallback((providerId: string) => {
    setRead((previous) => {
      if (previous.directory !== directory || previous.runtimeKey !== runtimeKey || !previous.catalog) return previous;
      return {
        ...previous,
        catalog: {
          ...previous.catalog,
          integrations: previous.catalog.integrations.map((integration) => (
            integration.id === providerId && integration.connections.length === 0
              ? { ...integration, connections: [{ type: 'credential', id: `pending:${providerId}`, label: providerId, method: 'key' }] }
              : integration
          )),
        },
      };
    });
  }, [directory, runtimeKey]);

  return {
    catalog: currentRead?.catalog ?? null,
    integrationsLoadFailed: currentRead?.failed ?? false,
    refreshIntegrations,
    markCredentialSaved,
  };
}
