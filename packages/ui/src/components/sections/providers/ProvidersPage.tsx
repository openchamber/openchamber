import { useLocalProviderLogoPlan } from './useLocalProviderLogoPlan';
import { rankByQuery } from '@/lib/search/fuzzySearch';
import React from 'react';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { selectSettingsOnlyProvidersForDirectory, selectProvidersForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useSettingsDirectory } from '@/hooks/useSettingsDirectory';
import { useUIStore } from '@/stores/useUIStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui';
import { Icon } from "@/components/icon/Icon";
import type { IconName } from "@/components/icon/icons";
import { cn } from '@/lib/utils';
import { useDeviceInfo } from '@/lib/device';
import type { ModelMetadata } from '@/types';
import { useI18n } from '@/lib/i18n';
import { formatCompactNumber } from '@/lib/numberFormat';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { updateDesktopSettings } from '@/lib/persistence';
import { useProviderModelVisibility } from '@/hooks/useProviderModelVisibility';
import { listCanonicalProviders, listConnectableProviders } from './connectableProviders';
import { fetchProviderSource, type ProviderSources } from './providerSource';
import { ProviderPageActions } from './ProviderPageActions';
import { ProviderConnectPicker } from './ProviderConnectPicker';
import {
  providerHasCredentials,
  providerHoldsStoredLogin,
  shouldShowApiKeyAuth,
  providerPageSections,
  shouldShowModelsSection,
  usesMachineCredentials,
  findIntegrationForProvider,
  getCredentialConnections,
  getKeyMethod,
  getSignInMethods,
  getProviderConnections,
  borrowsAccountsOnLimit,
  getKeyIntegrationId,
  getSignInIntegrationId,
  getUnusedAccountIds, serverMovesStrandedKeys,
  getAccountSwitching,
  readProviderApiKeySetting,
  type CredentialConnection,
} from './providerAuth';
import { useProviderAccountRenewal } from './useProviderAccountRenewal';
import { ProviderGrid } from './ProviderGrid';
import { canDisableProviders, useDisabledProviders } from './providerPolicy';
import { useProviderIntegrations } from './useProviderIntegrations';
import { useEnterpriseMode } from '@/stores/useEnterprisePolicyStore';
import { MachineCredentialLock } from '@/hooks/useMachineSettingsSupport';
import { ClassificationProvidersPage } from '@/components/sections/classification/ClassificationProvidersPage';
import { ClassificationTarget, useClassificationTarget } from '@/components/sections/classification/classification-target';
import { SettingsBackButton } from '@/components/sections/shared/SettingsCards';
import { ProviderAccounts } from './ProviderAccounts';
import { ProviderAccountSwitchToggle } from './ProviderAccountSwitchToggle';
import { isVSCodeRuntime } from '@/lib/desktop';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { CustomProviderForm, type CatalogProviders } from './CustomProviderForm';
import { ProviderLogoImageControl } from './ProviderLogoImageControl';
import { MachineProviderLogoControl } from './MachineProviderLogoControl';
import { MachineProviderDiscovery } from './MachineProviderDiscovery';
import { MachineProviderLabels } from './MachineProviderLabels';
import { writeMachineProviderIcon } from '@/lib/customProviderIcons';
import { providerCreationAttempt } from './provider-creation-attempt';
import { useMachineProviderLogo } from '@/hooks/useMachineProviderLogo';
import { providerLogoUploadSupported, uploadProviderLogo } from '@/lib/customProviderLogos';

import { ProviderAuthMethodCards } from './ProviderAuthMethodCards';
import { ProviderAuthMethodsLoading } from './ProviderAuthMethodsLoading';
import type { IntegrationKeyRequest } from './ProviderApiKeyForm';
import {
  buildIntegrationKeyRequest,
  buildProviderUpsertRequest,
  CUSTOM_PROVIDER_ID,
  isConfigDefinedCustomProvider,
  isCustomOpenAICompatibleProvider,
  providerToEditFormState,
  resolveProviderConfigScope,
  type CustomProviderFormState,
  type CustomProviderPersistPlan,
  type ProviderConfigScope,
  type StoredProviderSource,
} from './custom-provider-form';
import { connectProviderKey, removeProviderCredentials, storeCustomProviderKey } from './provider-key-writes';

const formatTokens = (value?: number | null) => {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return null;
  }
  if (value === 0) {
    return '0';
  }
  const formatted = formatCompactNumber(value);
  return formatted.endsWith('.0') ? formatted.slice(0, -2) : formatted;
};

const ADD_PROVIDER_ID = '__add_provider__';
const CLASSIFICATION_PAGE_ID = '__classification__';

export const ProvidersPage: React.FC = () => {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const settingsDirectory = useSettingsDirectory();
  const nodeId = nodeIdOfLocation(settingsDirectory);
  const remote = Boolean(nodeId);
  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const classifierTarget = useClassificationTarget(nodeId, settingsDirectory);
  const chatProviders = useConfigStore((state) => selectProvidersForDirectory(state, settingsDirectory));
  const settingsOnlyProviders = useConfigStore((state) => selectSettingsOnlyProvidersForDirectory(state, settingsDirectory));
  const connectRequested = useUIStore((state) => state.settingsProvidersConnectRequested);
  const setConnectRequested = useUIStore((state) => state.setSettingsProvidersConnectRequested);
  const classificationRequested = useUIStore((state) => state.settingsProvidersClassificationRequested);
  const setClassificationRequested = useUIStore((state) => state.setSettingsProvidersClassificationRequested);
  const openRequested = useUIStore((state) => state.settingsProvidersOpenRequested);
  const setOpenRequested = useUIStore((state) => state.setSettingsProvidersOpenRequested);
  const [selectedProviderId, setSelectedProvider] = React.useState(() => (
    connectRequested ? ADD_PROVIDER_ID : classificationRequested ? CLASSIFICATION_PAGE_ID : openRequested ?? ''
  ));
  React.useEffect(() => {
    if (!connectRequested) return;
    setSelectedProvider(ADD_PROVIDER_ID);
    setConnectRequested(false);
  }, [connectRequested, setConnectRequested]);
  React.useEffect(() => {
    if (!classificationRequested) return;
    setSelectedProvider(CLASSIFICATION_PAGE_ID);
    setClassificationRequested(false);
  }, [classificationRequested, setClassificationRequested]);
  React.useEffect(() => {
    if (!openRequested) return;
    setSelectedProvider(openRequested);
    setOpenRequested(null);
  }, [openRequested, setOpenRequested]);
  const getModelMetadata = useConfigStore((state) => state.getModelMetadata);
  const visibility = useProviderModelVisibility(settingsDirectory);
  const customProviderIcons = useUIStore((state) => state.customProviderIcons);
  const setCustomProviderIcon = useUIStore((state) => state.setCustomProviderIcon);
  const customProviderLogos = useUIStore((state) => state.customProviderLogos);

  const loadProviders = useConfigStore((state) => state.loadProviders);
  const catalogReloadRevision = useConfigStore((state) => state.catalogReloadRevision);
  React.useEffect(() => {
    void classifierTarget.store.getState().load();
    void loadProviders({ directory: settingsDirectory, source: 'settings:providers' });
  }, [catalogReloadRevision, classifierTarget, loadProviders, runtimeKey, settingsDirectory]);

  const { catalog, integrationsLoadFailed, refreshIntegrations, markCredentialSaved } = useProviderIntegrations(settingsDirectory, runtimeKey);
  const connectIntegrationKey = (request: IntegrationKeyRequest) => connectProviderKey(settingsDirectory, request);
  const integrations = catalog?.integrations ?? null;
  const storedLoginIds = settingsOnlyProviders
    .filter((provider) => providerHoldsStoredLogin(integrations, provider))
    .map((provider) => provider.id)
    .join('\n');
  const providers = React.useMemo(() => {
    const loginIds = new Set(storedLoginIds.split('\n'));
    const manageable = settingsOnlyProviders.filter(
      (provider) => provider.models.length > 0 || loginIds.has(provider.id),
    );
    return manageable.length > 0 ? [...chatProviders, ...manageable] : chatProviders;
  }, [chatProviders, settingsOnlyProviders, storedLoginIds]);
  const { disabledProviders, updateDisabledProvider } = useDisabledProviders(settingsDirectory, runtimeKey);
  const handleProviderDisabled = React.useCallback(async (providerId: string, disabled: boolean) => {
    const isCurrentRuntime = captureRuntimeInstance();
    try {
      if (!await updateDisabledProvider(providerId, disabled)) return;
      if (disabled) setSelectedProvider('');
      toast.success(disabled
        ? t('settings.providers.disabled.toast.disabled', { provider: providerId })
        : t('settings.providers.disabled.toast.enabled', { provider: providerId }));
      void loadProviders({ directory: settingsDirectory, source: 'settings:providers', fresh: true });
    } catch (error) {
      if (isCurrentRuntime()) toast.error(error instanceof Error ? error.message : String(error));
    }
  }, [loadProviders, setSelectedProvider, settingsDirectory, t, updateDisabledProvider]);
  const authLoading = catalog === null && !integrationsLoadFailed;
  const [authBusyKey, setAuthBusyKey] = React.useState<string | null>(null);
  const [modelQuery, setModelQuery] = React.useState('');
  const [candidateProviderId, setCandidateProviderId] = React.useState('');
  const [providerSources, setProviderSources] = React.useState<Record<string, ProviderSources>>({});
  const [storedProviderConfigs, setStoredProviderConfigs] = React.useState<Record<string, StoredProviderSource | null>>({});
  const [sourcesFailedFor, setSourcesFailedFor] = React.useState<string | null>(null);
  const [providerSourcesRevision, setProviderSourcesRevision] = React.useState(0);
  const hubLocked = useEnterpriseMode();
  const machineLock = React.useContext(MachineCredentialLock);
  const enterpriseLocked = hubLocked || Boolean(machineLock);
  const toggleLockReason = remote && enterpriseLocked ? t('settings.providers.enterpriseMode')
    : disabledProviders.status !== 'ready' ? t('common.unavailable') : undefined;
  const [editingCustomProviderId, setEditingCustomProviderId] = React.useState<string | null>(null);
  const [editingCustomFormInitial, setEditingCustomFormInitial] = React.useState<CustomProviderFormState | null>(null);
  const [editingCustomScope, setEditingCustomScope] = React.useState<ProviderConfigScope | null>(null);
  const [customAuthFailureHint, setCustomAuthFailureHint] = React.useState<string | null>(null);
  const [lastCustomPersistId, setLastCustomPersistId] = React.useState<string | null>(null);
  const isAddMode = selectedProviderId === ADD_PROVIDER_ID;
  const isCustomCreateMode = isAddMode && candidateProviderId === CUSTOM_PROVIDER_ID;
  const isCustomEditMode = Boolean(
    editingCustomProviderId
    && selectedProviderId
    && editingCustomProviderId === selectedProviderId
    && !isAddMode,
  );

  const connectedProviderIds = React.useMemo(
    () => new Set(providers.map((provider) => provider.id)),
    [providers]
  );

  const catalogProviders = React.useMemo<CatalogProviders>(
    () => (catalog ? listCanonicalProviders(catalog) : integrationsLoadFailed ? 'failed' : 'loading'),
    [catalog, integrationsLoadFailed],
  );

  const unconnectedProviders = React.useMemo(
    () => (catalog ? listConnectableProviders(catalog, connectedProviderIds) : null),
    [catalog, connectedProviderIds]
  );

  React.useEffect(() => {
    if (selectedProviderId !== ADD_PROVIDER_ID || !unconnectedProviders || unconnectedProviders.length === 0) {
      return;
    }

    if (
      candidateProviderId
      && candidateProviderId !== CUSTOM_PROVIDER_ID
      && !unconnectedProviders.some((provider) => provider.id === candidateProviderId)
    ) {
      setCandidateProviderId('');
    }
  }, [selectedProviderId, candidateProviderId, unconnectedProviders]);

  React.useEffect(() => {
    if (selectedProviderId === ADD_PROVIDER_ID) {
      setEditingCustomProviderId(null);
      setEditingCustomFormInitial(null);
      setEditingCustomScope(null);
      setCustomAuthFailureHint(null);
      return;
    }

    if (editingCustomProviderId && editingCustomProviderId !== selectedProviderId) {
      setEditingCustomProviderId(null);
      setEditingCustomFormInitial(null);
      setEditingCustomScope(null);
      setCustomAuthFailureHint(null);
    }
  }, [selectedProviderId, editingCustomProviderId]);

  React.useEffect(() => {
    if (!selectedProviderId || selectedProviderId === ADD_PROVIDER_ID || selectedProviderId === CLASSIFICATION_PAGE_ID) {
      return;
    }

    let cancelled = false;
    const loadSources = async () => {
      try {
        const source = await fetchProviderSource(selectedProviderId, settingsDirectory, t('settings.providers.page.toast.providerSourcesLoadFailed'));
        if (!cancelled && source) {
          setProviderSources((prev) => ({ ...prev, [selectedProviderId]: source.sources }));
          setStoredProviderConfigs((prev) => ({ ...prev, [selectedProviderId]: source.stored }));
        }
        if (!cancelled) setSourcesFailedFor(source ? null : selectedProviderId);
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to load provider sources:', error);
          setSourcesFailedFor(selectedProviderId);
        }
      }
    };

    loadSources();
    return () => {
      cancelled = true;
      setSourcesFailedFor(null);
    };
  }, [selectedProviderId, providerSourcesRevision, settingsDirectory, t]);

  const refreshProviderSources = React.useCallback(() => {
    setProviderSourcesRevision((revision) => revision + 1);
  }, []);

  const markAuthWriteSucceeded = React.useCallback((providerId: string) => {
    markCredentialSaved(providerId);
    setCandidateProviderId('');
    setSelectedProvider(providerId);
    refreshProviderSources();
    refreshIntegrations();
  }, [markCredentialSaved, refreshIntegrations, refreshProviderSources, setSelectedProvider]);

  const selectedProvider = providers.find((provider) => provider.id === selectedProviderId);
  const machineLogo = useMachineProviderLogo(selectedProvider?.id ?? '', remote ? settingsDirectory : null, runtimeKey);
  const selectedSources = selectedProviderId ? providerSources[selectedProviderId] : undefined;

  const { logoBusyId, applyLogoPlan } = useLocalProviderLogoPlan();

  const handleSaveCustomProvider = async (plan: CustomProviderPersistPlan) => {
    const current = captureRuntimeInstance();
    const busyKey = `custom:${plan.providerID}`;
    setAuthBusyKey(busyKey);
    setLastCustomPersistId(plan.providerID);
    setCustomAuthFailureHint(null);

    try {
      const keyRequest = buildIntegrationKeyRequest(plan);
      const upsertBody = buildProviderUpsertRequest(plan, {
        scope: editingCustomProviderId
          ? (editingCustomScope ?? resolveProviderConfigScope(providerSources[editingCustomProviderId]))
          : 'user',
      });
      const attempt = remote && settingsDirectory ? providerCreationAttempt(settingsDirectory, plan.providerID) : null;
      const response = await runtimeFetch(remote ? '/api/provider/create/machine' : '/api/provider', {
        directory: settingsDirectory,
        query: settingsDirectory ? { directory: settingsDirectory } : { machineOnly: '1' },
        method: remote ? 'POST' : 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(remote ? { ...upsertBody, attempt: attempt?.begin(), key: keyRequest?.key } : upsertBody),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 410 || payload?.attemptRetired === true) attempt?.finish();
        throw new Error(payload?.error || t('settings.providers.page.toast.customProviderSaveFailed'));
      }
      if (!current()) return;
      if (keyRequest && !remote) {
        try {
          await storeCustomProviderKey(settingsDirectory, keyRequest);
        } catch (error) {
          setCustomAuthFailureHint(t('settings.providers.page.custom.authFailure.keyAfterConfig'));
          throw error;
        }
      }

      if (!current()) return;
      if (remote && settingsDirectory) {
        if (plan.icon) await writeMachineProviderIcon(settingsDirectory, plan.providerID, plan.icon).catch(() => {
          if (current()) toast.error(t('settings.common.status.saveFailedReason', { reason: t('settings.providers.page.custom.field.icon.label') }));
        });
        if (current() && plan.logo.kind === 'upload') await uploadProviderLogo(plan.providerID, plan.logo.file, settingsDirectory).catch((error) => {
          if (current()) toast.error(t('settings.providers.page.logo.toast.uploadFailed', { reason: error instanceof Error ? error.message : String(error) }));
        });
        if (!current()) return;
      } else {
        const nextCustomProviderIcons = { ...useUIStore.getState().customProviderIcons };
        if (plan.icon) nextCustomProviderIcons[plan.providerID] = plan.icon;
        else delete nextCustomProviderIcons[plan.providerID];
        await updateDesktopSettings({ customProviderIcons: nextCustomProviderIcons });
        setCustomProviderIcon(plan.providerID, plan.icon);
        await applyLogoPlan(plan.providerID, plan.logo);
      }

      toast.success(t('settings.providers.page.toast.customProviderSaved', { provider: plan.name }));
      setCandidateProviderId('');
      setEditingCustomProviderId(null);
      setEditingCustomFormInitial(null);
      setEditingCustomScope(null);
      setCustomAuthFailureHint(null);
      setLastCustomPersistId(null);
      attempt?.finish();
      markAuthWriteSucceeded(plan.providerID);
    } catch (error) {
      console.error('Failed to save custom provider:', error);
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t('settings.providers.page.toast.customProviderSaveFailed'),
      );
    } finally {
      setAuthBusyKey(null);
    }
  };

  const handleOAuthConnected = (providerId: string) => {
    markAuthWriteSucceeded(providerId);
  };

  const handleDisconnectProvider = async (providerId: string) => {
    const busyKey = `disconnect:${providerId}`;
    setAuthBusyKey(busyKey);

    try {
      await removeProviderCredentials(settingsDirectory, integrations, providerId);

      toast.success(t('settings.providers.page.toast.providerDisconnected'));
      refreshProviderSources();
      refreshIntegrations();
    } catch (error) {
      console.error('Failed to disconnect provider:', error);
      toast.error(t('settings.providers.page.toast.providerDisconnectFailed'));
    } finally {
      setAuthBusyKey(null);
    }
  };

  const handleDisconnectCustomProvider = async (providerId: string) => {
    if (!providerId) {
      return;
    }
    await handleDisconnectProvider(providerId);
    setEditingCustomProviderId(null);
    setEditingCustomFormInitial(null);
    setEditingCustomScope(null);
    setCustomAuthFailureHint(null);
    setLastCustomPersistId(null);
    setCandidateProviderId('');
  };

  const handleRemoveSettled = (removed: boolean) => {
    if (removed) {
      if (remote && settingsDirectory) providerCreationAttempt(settingsDirectory, selectedProviderId).finish();
      setSelectedProvider('');
    }
    refreshProviderSources();
    refreshIntegrations();
    void loadProviders({ directory: settingsDirectory, source: 'settings:providers', fresh: true });
  };

  const {
    accountBusyId,
    renewingAccountId,
    accountRenewStates,
    handleActivateAccount,
    handleRenameAccount,
    handleRemoveAccount,
    handleRenewAccount,
    handleReplacedAccount,
  } = useProviderAccountRenewal({
    providerId: selectedProviderId,
    refreshIntegrations,
    refreshProviderSources,
  });

  const backToGrid = () => {
    setCandidateProviderId('');
    setSelectedProvider('');
  };
  const backButton = <SettingsBackButton label={t('settings.providers.page.back')} onClick={backToGrid} />;


  const openProviderForKey = (providerId: string) => {
    if (providers.some((provider) => provider.id === providerId)) {
      setSelectedProvider(providerId);
      return;
    }
    setCandidateProviderId(providerId);
    setSelectedProvider(ADD_PROVIDER_ID);
  };

  if (selectedProviderId === CLASSIFICATION_PAGE_ID) {
    return <ClassificationTarget.Provider value={classifierTarget}><ClassificationProvidersPage key={JSON.stringify([runtimeKey, settingsDirectory])} titleLeading={backButton} onOpenProvider={openProviderForKey} /></ClassificationTarget.Provider>;
  }

  if (isAddMode && !enterpriseLocked && !candidateProviderId) {
    return (
      <SettingsPageLayout
        title={t('settings.providers.page.connect.title')}
        titleLeading={backButton}
        showSaveStatus={false}
      >
        <ProviderConnectPicker
          providers={unconnectedProviders}
          loadFailed={integrationsLoadFailed}
          onSelect={setCandidateProviderId}
          onSelectCustom={remote && !canDisableProviders(disabledProviders) ? null : () => setCandidateProviderId(CUSTOM_PROVIDER_ID)}
        />
      </SettingsPageLayout>
    );
  }

  if (isAddMode && !enterpriseLocked) {
    const candidateBackButton = (
      <SettingsBackButton label={t('settings.providers.page.back')} onClick={() => setCandidateProviderId('')} />
    );
    const candidateName = unconnectedProviders?.find((provider) => provider.id === candidateProviderId)?.name ?? candidateProviderId;
    return (
      <SettingsPageLayout
        title={isCustomCreateMode ? t('settings.providers.page.connect.title') : candidateName}
        titleLeading={isCustomCreateMode ? candidateBackButton : (
          <span className="flex items-center gap-2">
            {candidateBackButton}
            <ProviderLogo providerId={candidateProviderId} className="h-5 w-5 shrink-0" />
          </span>
        )}
        showSaveStatus={false}
      >
          {isCustomCreateMode ? (
             <CustomProviderForm
              directory={settingsDirectory}
              mode="create"
              existingProviderIDs={connectedProviderIds}
              onOpenSavedProvider={setSelectedProvider}
              catalogProviders={catalogProviders}
              busy={authBusyKey?.startsWith('custom:') ?? false}
              authFailureHint={customAuthFailureHint}
              onCancel={() => {
                setCandidateProviderId('');
                setCustomAuthFailureHint(null);
                setLastCustomPersistId(null);
              }}
              onDisconnect={
                customAuthFailureHint && lastCustomPersistId
                  ? () => void handleDisconnectCustomProvider(lastCustomPersistId)
                  : undefined
              }
              onSubmit={handleSaveCustomProvider}
            />
          ) : (
            <SettingsSection
              title={t('settings.providers.page.auth.title')}
              settingsItem="providers.auth"
              contentClassName="space-y-4"
            >
              {authLoading ? (
                <p className="typography-meta text-muted-foreground">{t('settings.providers.page.auth.loadingMethods')}</p>
              ) : (
                <>
                  {(() => {
                    const candidateIntegration = findIntegrationForProvider(integrations ?? [], candidateProviderId);
                    return (
                      <ProviderAuthMethodCards
                        key={candidateProviderId}
                        integrationId={candidateProviderId}
                        showApiKey={shouldShowApiKeyAuth(candidateIntegration)}
                        keyMethod={getKeyMethod(candidateIntegration)}
                        signInIntegrationId={getSignInIntegrationId(candidateProviderId)}
                        signInMethods={getSignInMethods(
                          findIntegrationForProvider(integrations ?? [], getSignInIntegrationId(candidateProviderId)),
                        )}
                        credentials={[]}
                        canAdd
                        directory={settingsDirectory}
                        connectKey={connectIntegrationKey}
                        onKeySaved={() => markAuthWriteSucceeded(candidateProviderId)}
                        onSignedIn={() => handleOAuthConnected(candidateProviderId)}
                      />
                    );
                  })()}
                </>
              )}
            </SettingsSection>
          )}
      </SettingsPageLayout>
    );
  }

  if (!selectedProvider) {
    return (
      <ClassificationTarget.Provider value={classifierTarget}>
      <ProviderGrid
        providers={providers}
        catalog={catalog}
        directory={settingsDirectory}
        runtimeKey={runtimeKey}
        reloadRevision={catalogReloadRevision}
        onSelect={setSelectedProvider}
        onConnect={() => setSelectedProvider(ADD_PROVIDER_ID)}
        onOpenClassification={() => setSelectedProvider(CLASSIFICATION_PAGE_ID)}
        disabledProviders={disabledProviders}
        toggleLockReason={toggleLockReason}
        onEnableProvider={(providerId) => void handleProviderDisabled(providerId, false)}
      />
      </ClassificationTarget.Provider>
    );
  }

  const providerModels = Array.isArray(selectedProvider.models) ? selectedProvider.models : [];
  const canHideModels = visibility.ready && !settingsOnlyProviders.includes(selectedProvider);
  const signInMethods = getSignInMethods(
    findIntegrationForProvider(integrations ?? [], getSignInIntegrationId(selectedProvider.id)),
  );
  const keyIntegrationId = getKeyIntegrationId(selectedProvider);
  const keyIntegration = findIntegrationForProvider(integrations ?? [], keyIntegrationId);
  const showApiKeyAuth = shouldShowApiKeyAuth(keyIntegration);
  const integrationsLoaded = integrations !== null;
  const sourcesLoaded = Boolean(selectedSources);
  const isEditableCustomProvider = remote ? selectedSources?.editableLabels === true : isConfigDefinedCustomProvider(selectedProvider, selectedSources);
  const hasCredentials = providerHasCredentials({
    connections: getProviderConnections(integrations ?? [], selectedProvider.id),
    optionsApiKey: readProviderApiKeySetting(selectedProvider),
    machineCredentials: usesMachineCredentials(selectedProvider),
  });
  const sections = providerPageSections({
    canBeConfigDefined: isCustomOpenAICompatibleProvider(selectedProvider), isEditableCustomProvider,
    sources: sourcesLoaded ? 'loaded' : sourcesFailedFor === selectedProvider.id ? 'failed' : 'loading',
    canUploadLogo: providerLogoUploadSupported(), locked: enterpriseLocked,
  });
  const showModelsSection = sections.models && shouldShowModelsSection({
    modelCount: providerModels.length, integrationsLoaded,
    hasCredentials,
    isEditableCustomProvider,
  });
  const providerConnections = getProviderConnections(integrations ?? [], selectedProvider.id) ?? [];
  const usedIntegrationId = selectedProvider.integrationID ?? selectedProvider.id;
  const usedCredentials = getCredentialConnections(findIntegrationForProvider(integrations ?? [], usedIntegrationId));
  const activeAccountId = usedCredentials[0]?.id ?? null;
  const unusedAccountIds = getUnusedAccountIds(
    providerConnections, usedCredentials, keyIntegrationId !== selectedProvider.id && serverMovesStrandedKeys(),
  );
  const storedCredentials = providerConnections.filter(
    (connection): connection is CredentialConnection => connection.type === 'credential',
  );
  const environmentConnections = providerConnections.filter((connection) => connection.type === 'env');
  const inUseWithoutCredential = activeAccountId !== null
    ? null
    : usesMachineCredentials(selectedProvider)
      ? 'external'
      : environmentConnections.length > 0 || readProviderApiKeySetting(selectedProvider) !== null
        ? 'key'
        : null;
  const configSources = [
    selectedSources?.user.exists ? t('settings.providers.page.connectionDetails.source.userConfig') : null,
    selectedSources?.project.exists ? t('settings.providers.page.connectionDetails.source.projectConfig') : null,
    selectedSources?.custom?.exists ? t('settings.providers.page.connectionDetails.source.customConfig') : null,
  ].filter((source): source is string => source !== null);
  const providerTitleLeading = (
    <span className="flex items-center gap-2">
      {backButton}
      {remote && machineLogo.preview ? <img src={machineLogo.preview} alt="" className="size-5 shrink-0 object-contain" /> : <ProviderLogo ignoreCustomIcon={remote} providerId={selectedProvider.id} className="h-5 w-5 shrink-0" />}
    </span>
  );
  const providerDescription = (
    <span className="typography-settings-description text-muted-foreground">
      <span className="font-mono">{selectedProvider.id}</span>
      {configSources.length > 0
        ? <> · {t('settings.providers.page.configuredIn', { sources: configSources.join(', ') })}</>
        : null}
    </span>
  );

  const modelCountAccessory = (
    <span className="typography-micro text-muted-foreground font-normal">({providerModels.length})</span>
  );

  const filteredModels = rankByQuery(providerModels, modelQuery, (model) => [
    typeof model?.name === 'string' ? model.name : '',
    typeof model?.id === 'string' ? model.id : '',
  ]);

  if (isCustomEditMode && remote && settingsDirectory && isEditableCustomProvider && !enterpriseLocked && canDisableProviders(disabledProviders)) {
    return <SettingsPageLayout title={selectedProvider.name || selectedProvider.id} titleLeading={providerTitleLeading} showSaveStatus={false}>
      <MachineProviderLabels key={JSON.stringify([runtimeKey, settingsDirectory, selectedProvider.id])} directory={settingsDirectory} providerId={selectedProvider.id}
        onCancel={() => setEditingCustomProviderId(null)} onSaved={() => {
          setEditingCustomProviderId(null);
          refreshProviderSources();
          void loadProviders({ directory: settingsDirectory, source: 'settings:providers', fresh: true });
        }} />
    </SettingsPageLayout>;
  }
  if (isCustomEditMode && isEditableCustomProvider && editingCustomFormInitial) {
    return (
      <SettingsPageLayout
        title={selectedProvider.name || selectedProvider.id}
        titleLeading={providerTitleLeading}
        description={providerDescription}
        showSaveStatus={false}
      >
         <CustomProviderForm
          directory={settingsDirectory}
          mode="edit"
          existingProviderIDs={connectedProviderIds}
          catalogProviders={catalogProviders}
          initialValues={editingCustomFormInitial}
          allowExistingAuth={hasCredentials || !sourcesLoaded}
          busy={authBusyKey?.startsWith('custom:') ?? false}
          authFailureHint={customAuthFailureHint}
          onCancel={() => {
            setEditingCustomProviderId(null);
            setEditingCustomFormInitial(null);
            setEditingCustomScope(null);
            setCustomAuthFailureHint(null);
            setLastCustomPersistId(null);
          }}
          onDisconnect={() => void handleDisconnectCustomProvider(selectedProvider.id)}
          onSubmit={handleSaveCustomProvider}
        />
      </SettingsPageLayout>
    );
  }

  return (
    <SettingsPageLayout
      title={selectedProvider.name || selectedProvider.id}
      titleLeading={providerTitleLeading}
      description={providerDescription}
      showSaveStatus={false}
    >
      <SettingsSection
        title={t('settings.providers.accounts.title')}
        info={t('settings.providers.accounts.info')}
        headerAction={(
          <ProviderPageActions
            providerId={selectedProvider.id}
            providerName={selectedProvider.name || selectedProvider.id}
            removableFrom={selectedSources && configSources.length > 0 && !enterpriseLocked && (!remote || canDisableProviders(disabledProviders)) ? selectedSources : null}
            directory={settingsDirectory}
            onEdit={isEditableCustomProvider && !enterpriseLocked && (!remote || canDisableProviders(disabledProviders)) ? () => {
              setCustomAuthFailureHint(null);
              if (remote) {
                setEditingCustomProviderId(selectedProvider.id);
                return;
              }
              setEditingCustomFormInitial(providerToEditFormState(
                selectedProvider,
                storedProviderConfigs[selectedProvider.id] ?? null,
                customProviderIcons[selectedProvider.id],
              ));
              setEditingCustomScope(resolveProviderConfigScope(selectedSources));
              setEditingCustomProviderId(selectedProvider.id);
            } : null}
            onDisable={canDisableProviders(disabledProviders) ? () => void handleProviderDisabled(selectedProvider.id, true) : null}
            toggleLockReason={toggleLockReason}
            onRemoveSettled={handleRemoveSettled}
          />
        )}
        settingsItem="providers.auth"
        contentClassName="space-y-4"
      >
        {environmentConnections.length > 0 ? (
          <ProviderAccounts
            connections={environmentConnections}
            activeId={activeAccountId}
            unusedIds={unusedAccountIds}
            busyId={accountBusyId}
            canSwitch={false}
            showActive={false}
            onActivate={(account) => void handleActivateAccount(account)}
            onRename={(account, label) => void handleRenameAccount(account, label)}
            onRemove={(account) => void handleRemoveAccount(account)}
          />
        ) : null}

        {authLoading ? (
          <ProviderAuthMethodsLoading integrationId={selectedProvider.id} canAdd={!enterpriseLocked} />
        ) : (
          <ProviderAuthMethodCards
            key={selectedProvider.id}
            integrationId={keyIntegrationId}
            showApiKey={showApiKeyAuth}
            keyMethod={getKeyMethod(keyIntegration)}
            signInIntegrationId={getSignInIntegrationId(selectedProvider.id)}
            signInMethods={signInMethods}
            credentials={storedCredentials}
            accounts={{
              activeId: activeAccountId,
              unusedIds: unusedAccountIds,
              busyId: accountBusyId,
              renewingId: renewingAccountId,
              renewStates: accountRenewStates,
              ...getAccountSwitching(providerConnections, unusedAccountIds),
              onActivate: (account) => void handleActivateAccount(account),
              onRename: (account, label) => void handleRenameAccount(account, label),
              onRemove: (account) => void handleRemoveAccount(account),
              onRenew: !enterpriseLocked ? (account) => void handleRenewAccount(account) : undefined,
              onReplacedAccount: !enterpriseLocked
                ? (oldAccount) => handleReplacedAccount(oldAccount, activeAccountId)
                : undefined,
            }}
            inUseWithoutCredential={inUseWithoutCredential}
            canAdd={!enterpriseLocked}
            directory={settingsDirectory}
            connectKey={connectIntegrationKey}
            onKeySaved={() => markAuthWriteSucceeded(selectedProvider.id)}
            onSignedIn={() => handleOAuthConnected(selectedProvider.id)}
          />
        )}

        {usedCredentials.length > 0 && !isVSCodeRuntime() ? (
          <ProviderAccountSwitchToggle key={JSON.stringify([runtimeKey, settingsDirectory, selectedProvider.id])} directory={settingsDirectory} providerId={selectedProvider.id} accountCount={usedCredentials.length} borrows={borrowsAccountsOnLimit(usedIntegrationId)} />
        ) : null}

        {enterpriseLocked ? (
          <p className="typography-meta text-muted-foreground">{machineLock && `${machineLock}: `}{t('settings.providers.enterpriseMode')}</p>
        ) : null}
      </SettingsSection>

      {remote && settingsDirectory && isEditableCustomProvider && !enterpriseLocked && canDisableProviders(disabledProviders) && (
        <MachineProviderDiscovery key={JSON.stringify([runtimeKey, settingsDirectory, selectedProvider.id])} directory={settingsDirectory} providerId={selectedProvider.id} />
      )}
      {sections.logo ? (
        <SettingsSection
          title={t('settings.providers.page.logo.title')}
          info={t('settings.providers.page.logo.info')}
          settingsItem="providers.logo"
        >
          {remote ? <MachineProviderLogoControl {...machineLogo} /> : <ProviderLogoImageControl
            preview={customProviderLogos[selectedProvider.id]
              ? <ProviderLogo providerId={selectedProvider.id} alt="" className="size-5" />
              : null}
            busy={logoBusyId === selectedProvider.id}
            onPick={(file) => void applyLogoPlan(selectedProvider.id, { kind: 'upload', file })}
            onRemove={() => void applyLogoPlan(selectedProvider.id, { kind: 'remove' })}
          />}
        </SettingsSection>
      ) : null}

      {sections.models && providerModels.length === 0 ? (
        <SettingsSection
          title={t('settings.providers.page.models.title')}
          titleAccessory={modelCountAccessory}
          settingsItem="providers.models"
        >
          <p className="typography-meta text-muted-foreground">{t('settings.providers.page.models.none')}</p>
        </SettingsSection>
      ) : null}

      {showModelsSection ? (
      <SettingsSection
        title={t('settings.providers.page.models.title')}
        titleAccessory={modelCountAccessory}
        headerAction={canHideModels ? (
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="xs"
              className="!font-normal"
              onClick={() => {
                const allIds = providerModels
                  .map((model) => (typeof model?.id === 'string' ? model.id : ''))
                  .filter((id) => id.length > 0);
                void visibility.set(selectedProvider.id, allIds, 'replace');
              }}
              disabled={visibility.saving}
            >
              {t('settings.providers.page.actions.hideAll')}
            </Button>
            <Button
              variant="outline"
              size="xs"
              className="!font-normal"
              onClick={() => void visibility.set(selectedProvider.id, [], 'replace')}
              disabled={visibility.saving}
            >
              {t('settings.providers.page.actions.showAll')}
            </Button>
          </div>
        ) : undefined}
        settingsItem="providers.models"
      >
            {visibility.saveFailed ? <p role="alert" className="typography-meta text-muted-foreground">{t('settings.common.status.saveFailed')}</p> : null}
            <div className="relative mb-2">
              <Icon name="search" className="absolute inset-s-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={modelQuery}
                onChange={(event) => setModelQuery(event.target.value)}
                placeholder={t('settings.providers.page.models.filterPlaceholder')}
                className="h-7 ps-8 w-full"
              />
            </div>

            {filteredModels.length === 0 ? (
              <p className="typography-meta text-muted-foreground py-4 text-center">{t('settings.providers.page.models.noModelsMatchFilter')}</p>
            ) : (
              <div className="divide-y divide-[var(--surface-subtle)]">
                {filteredModels.map((model) => {
                  const modelId = typeof model?.id === 'string' ? model.id : '';
                  const modelName = typeof model?.name === 'string' ? model.name : modelId;
                  const metadata = modelId ? getModelMetadata(selectedProvider.id, modelId) as ModelMetadata | undefined : undefined;
                  const isHidden = canHideModels && visibility.hiddenModels.some(
                    (item) => item.providerID === selectedProvider.id && item.modelID === modelId
                  );

                  const contextTokens = formatTokens(metadata?.limit?.context);
                  const outputTokens = formatTokens(metadata?.limit?.output);
                  const tokenSummary = [
                    contextTokens ? `${contextTokens} ${t('settings.providers.page.models.tokenBadge.context')}` : null,
                    outputTokens ? `${outputTokens} ${t('settings.providers.page.models.tokenBadge.output')}` : null,
                  ].filter(Boolean).join(' · ');

                  const capabilityIcons: Array<{ key: string; icon: IconName; label: string }> = [];
                  if (metadata?.tool_call) capabilityIcons.push({ key: 'tools', icon: "tools", label: t('settings.providers.page.models.capability.toolCalling') });
                  if (metadata?.reasoning) capabilityIcons.push({ key: 'reasoning', icon: "brain-ai-3", label: t('settings.providers.page.models.capability.reasoning') });
                  if (metadata?.attachment) capabilityIcons.push({ key: 'image', icon: "file-image", label: t('settings.providers.page.models.capability.imageInput') });

                  return (
                    <div key={modelId} className="py-1.5">
                      <div
                        className={cn(
                          "flex items-center gap-3",
                          isHidden && 'opacity-50',
                        )}
                      >
                      <span className="typography-meta font-medium text-foreground truncate flex-1 min-w-0">
                        {modelName}
                      </span>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {isMobile ? (
                          (tokenSummary || capabilityIcons.length > 0) ? (
                            <SettingsInfoHint className="h-6 w-6">
                              <div className="space-y-1.5">
                                {tokenSummary ? <div className="font-medium">{tokenSummary}</div> : null}
                                {capabilityIcons.map(({ key, icon: iconName, label }) => (
                                  <div key={key} className="flex items-center gap-1.5">
                                    <Icon name={iconName} className="h-3.5 w-3.5" />
                                    {label}
                                  </div>
                                ))}
                              </div>
                            </SettingsInfoHint>
                          ) : null
                        ) : (
                          <>
                        {tokenSummary ? (
                          <span className="typography-micro text-muted-foreground flex-shrink-0 oc-tile-inset px-1.5 py-0.5 rounded">
                            {tokenSummary}
                          </span>
                        ) : null}
                        {capabilityIcons.length > 0 && (
                          <div className="flex items-center gap-1 flex-shrink-0">
                            {capabilityIcons.map(({ key, icon: iconName, label }) => (
                              <span
                                key={key}
                                className="flex h-5 w-5 rounded items-center justify-center text-muted-foreground oc-tile-inset"
                                title={label}
                                aria-label={label}
                              >
                                <Icon name={iconName} className="h-3 w-3" />
                              </span>
                            ))}
                          </div>
                        )}
                          </>
                        )}
                        {canHideModels ? (
                        <button
                          type="button"
                          onClick={() => void visibility.set(selectedProvider.id, [modelId], isHidden ? 'show' : 'hide')}
                          disabled={visibility.saving}
                          className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-[var(--interactive-hover)]/50"
                          title={isHidden ? t('settings.providers.page.models.actions.showModelInSelectors') : t('settings.providers.page.models.actions.hideModelFromSelectors')}
                          aria-label={isHidden ? t('settings.providers.page.models.actions.showModel') : t('settings.providers.page.models.actions.hideModel')}
                        >
                          {isHidden ? <Icon name="eye-off" className="h-3.5 w-3.5" /> : <Icon name="eye" className="h-3.5 w-3.5" />}
                        </button>
                        ) : null}
                      </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
      </SettingsSection>
      ) : null}
    </SettingsPageLayout>
  );
};
