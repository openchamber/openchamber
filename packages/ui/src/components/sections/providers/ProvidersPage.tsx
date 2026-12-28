import { useLocalProviderLogoPlan } from './useLocalProviderLogoPlan';
import React from 'react';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { selectSettingsOnlyProvidersForDirectory, selectProvidersForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useSettingsDirectory } from '@/hooks/useSettingsDirectory';
import { useUIStore } from '@/stores/useUIStore';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useProviderModelVisibility } from '@/hooks/useProviderModelVisibility';
import { listCanonicalProviders, listConnectableProviders } from './connectableProviders';
import { fetchProviderSource, type ProviderSources } from './providerSource';
import { ProviderPageActions } from './ProviderPageActions';
import { ProviderConnectPicker } from './ProviderConnectPicker';
import { ProviderConnectAuth } from './ProviderConnectAuth';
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
import { providerCreationAttempt } from './provider-creation-attempt';
import { isHarnessProviderId } from '@/lib/harness/adapt';
import { ProviderModelsSection } from './ProviderModelsSection';
import { useMachineProviderLogo } from '@/hooks/useMachineProviderLogo';
import { providerLogoUploadSupported } from '@/lib/customProviderLogos';
import { persistCustomProvider } from './custom-provider-persistence';

import { ProviderAuthMethodCards } from './ProviderAuthMethodCards';
import { ProviderAuthMethodsLoading } from './ProviderAuthMethodsLoading';
import type { IntegrationKeyRequest } from './ProviderApiKeyForm';
import {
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
import { connectProviderKey, removeProviderCredentials } from './provider-key-writes';

const ADD_PROVIDER_ID = '__add_provider__';
const CLASSIFICATION_PAGE_ID = '__classification__';

export const ProvidersPage: React.FC = () => {
  const { t } = useI18n();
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
    if (!selectedProviderId || selectedProviderId === ADD_PROVIDER_ID || selectedProviderId === CLASSIFICATION_PAGE_ID || isHarnessProviderId(selectedProviderId)) {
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

  const handleSaveCustomProvider = async (plan: CustomProviderPersistPlan, onConfigWritten: () => void) => {
    const current = captureRuntimeInstance();
    setAuthBusyKey(`custom:${plan.providerID}`);
    setLastCustomPersistId(plan.providerID);
    setCustomAuthFailureHint(null);

    try {
      await persistCustomProvider(plan, {
        directory: settingsDirectory, remote, current,
        resolveScope: () => editingCustomProviderId
          ? (editingCustomScope ?? resolveProviderConfigScope(providerSources[editingCustomProviderId]))
          : 'user',
      }, {
        t, setCustomProviderIcon, applyLogoPlan, onConfigWritten,
        onKeyFailure: () => setCustomAuthFailureHint(t('settings.providers.page.custom.authFailure.keyAfterConfig')),
        onSaved: (finishAttempt) => {
          toast.success(t('settings.providers.page.toast.customProviderSaved', { provider: plan.name }));
          setCandidateProviderId('');
          setEditingCustomProviderId(null);
          setEditingCustomFormInitial(null);
          setEditingCustomScope(null);
          setCustomAuthFailureHint(null);
          setLastCustomPersistId(null);
          finishAttempt();
          markAuthWriteSucceeded(plan.providerID);
        },
      });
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
    directory: settingsDirectory,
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
            <ProviderConnectAuth
              providerId={candidateProviderId}
              directory={settingsDirectory}
              integrations={integrations ?? []}
              connectedProviderIds={connectedProviderIds}
              loading={authLoading}
              connectKey={connectIntegrationKey}
              onKeySaved={() => markAuthWriteSucceeded(candidateProviderId)}
              onSignedIn={() => markAuthWriteSucceeded(candidateProviderId)}
              onOpenProvider={(providerId) => {
                setCandidateProviderId('');
                setSelectedProvider(providerId);
              }}
            />
          )}
      </SettingsPageLayout>
    );
  }

  if (!selectedProvider) return (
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
        requestedProviderId={selectedProviderId}
        onEnableProvider={(providerId) => void handleProviderDisabled(providerId, false)}
      />
    </ClassificationTarget.Provider>
  );

  const providerModels = Array.isArray(selectedProvider.models) ? selectedProvider.models : [];
  const selectedIsHarnessProvider = isHarnessProviderId(selectedProvider.id);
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
    isHarnessProvider: selectedIsHarnessProvider,
    sources: sourcesLoaded ? 'loaded' : sourcesFailedFor === selectedProvider.id ? 'failed' : 'loading',
    canUploadLogo: providerLogoUploadSupported(), locked: enterpriseLocked,
  });
  const showModelsSection = sections.models && shouldShowModelsSection({
    modelCount: providerModels.length, integrationsLoaded,
    hasCredentials,
    isEditableCustomProvider,
    isHarnessProvider: selectedIsHarnessProvider,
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
      {!selectedIsHarnessProvider ? (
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
            onSignedIn={() => markAuthWriteSucceeded(selectedProvider.id)}
          />
        )}

        {usedCredentials.length > 0 && !isVSCodeRuntime() ? (
          <ProviderAccountSwitchToggle key={JSON.stringify([runtimeKey, settingsDirectory, selectedProvider.id])} directory={settingsDirectory} providerId={selectedProvider.id} accountCount={usedCredentials.length} borrows={borrowsAccountsOnLimit(usedIntegrationId)} />
        ) : null}

        {enterpriseLocked ? (
          <p className="typography-meta text-muted-foreground">{machineLock && `${machineLock}: `}{t('settings.providers.enterpriseMode')}</p>
        ) : null}
      </SettingsSection>
      ) : null}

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
        <ProviderModelsSection
          providerId={selectedProvider.id}
          models={providerModels}
          canHideModels={canHideModels}
          visibility={visibility}
        />
      ) : null}
    </SettingsPageLayout>
  );
};
