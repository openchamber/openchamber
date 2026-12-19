import { computed, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { useClassificationTarget } from "@/components/sections/classification/classification-target";
import { useClassifierSourceName } from "@/components/sections/classification/classifierSources";
import { listCanonicalProviders, listConnectableProviders } from "@/components/sections/providers/connectableProviders";
import {
  CUSTOM_PROVIDER_ID,
  isConfigDefinedCustomProvider,
  isCustomOpenAICompatibleProvider,
  providerToEditFormState,
  resolveProviderConfigScope,
} from "@/components/sections/providers/custom-provider-form";
import type { CustomProviderPersistPlan, ProviderConfigScope, StoredProviderSource } from "@/components/sections/providers/custom-provider-form";
import { persistCustomProvider } from "@/components/sections/providers/custom-provider-persistence";
import {
  borrowsAccountsOnLimit,
  findIntegrationForProvider,
  getAccountSwitching,
  getCredentialConnections,
  getKeyIntegrationId,
  getKeyMethod,
  getProviderCardStatus,
  getProviderConnections,
  getSignInIntegrationId,
  getSignInMethods,
  getUnusedAccountIds,
  providerHasCredentials,
  providerHoldsStoredLogin,
  providerPageSections,
  readProviderApiKeySetting,
  serverMovesStrandedKeys,
  shouldShowApiKeyAuth,
  shouldShowModelsSection,
  usesMachineCredentials,
} from "@/components/sections/providers/providerAuth";
import type { CredentialConnection } from "@/components/sections/providers/providerAuth";
import { listBlockedProviders, useDisabledProviders, useProviderPolicyConfig } from "@/components/sections/providers/providerPolicy";
import { fetchProviderSource } from "@/components/sections/providers/providerSource";
import type { ProviderSources } from "@/components/sections/providers/providerSource";
import { connectProviderKey, removeProviderCredentials } from "@/components/sections/providers/provider-key-writes";
import { providerCreationAttempt } from "@/components/sections/providers/provider-creation-attempt";
import { useLocalProviderLogoPlan } from "@/components/sections/providers/useLocalProviderLogoPlan";
import { useProviderAccountRenewal } from "@/components/sections/providers/useProviderAccountRenewal";
import { useProviderIntegrations } from "@/components/sections/providers/useProviderIntegrations";
import { useMachineProviderLogo } from "@/hooks/useMachineProviderLogo";
import { useProviderModelVisibility } from "@/hooks/useProviderModelVisibility";
import { providerLogoUploadSupported } from "@/lib/customProviderLogos";
import { isVSCodeRuntime } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n/useI18n";
import { nodeIdOfLocation } from "@/lib/locations/directoryKey";
import { formatCompactNumber } from "@/lib/numberFormat";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { selectProvidersForDirectory, selectSettingsOnlyProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useEnterpriseMode, useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";
import type { ModelMetadata } from "@/types";

import { t } from "../../lib/i18n";
import { select, track } from "../../state/bind";
import { providerAccountSwitch } from "./provider-account-switch";
import { settingsTargetHost } from "./settings-target";
import { useHook } from "../../state/hooks/use-hook";
import { ProvidersPage } from "../../ui/providers-page";
import { MachineCredentialLock } from "../../ui/settings-machine-target";
import type { ProviderModelDetails, ProviderPageDetails } from "../../ui/providers-page";

type Runtime = { key: Accessor<string> };
type PersistOutcome = "saved" | "stale";
type PersistResult = { value: PersistOutcome };
type SourceRead = { sources: ProviderSources; stored: StoredProviderSource | null };

const useClassifierSourceNames = () => ({
  "zen-promo": useClassifierSourceName("zen-promo"),
  "zen-key": useClassifierSourceName("zen-key"),
  openrouter: useClassifierSourceName("openrouter"),
  vercel: useClassifierSourceName("vercel"),
  gemini: useClassifierSourceName("gemini"),
  typesafe: useClassifierSourceName("typesafe"),
  custom: useClassifierSourceName("custom"),
});

const formatTokens = (value?: number | null) => {
  if (value === undefined || value === null || Number.isNaN(value)) return undefined;
  if (value === 0) return "0";
  const formatted = formatCompactNumber(value);
  return formatted.endsWith(".0") ? formatted.slice(0, -2) : formatted;
};

function projectProviderIds(providers: Accessor<readonly { id: string }[]>, directory: Accessor<string | null>): Accessor<ReadonlySet<string>> {
  const ids = signal<ReadonlySet<string>>(new Set());
  effect(() => {
    const list = providers();
    const dir = directory();
    let cancelled = false;
    const query = dir ? `?directory=${encodeURIComponent(dir)}` : "?machineOnly=1";
    void untracked(() => Promise.all(list.map(async (provider) => {
      try {
        const response = await runtimeFetch(`/api/provider/${encodeURIComponent(provider.id)}/source${query}`, { method: "GET", headers: { Accept: "application/json" } });
        if (!response.ok) return null;
        const read = await fetchedSources(response);
        return read?.project?.exists === true ? provider.id : null;
      } catch {
        return null;
      }
    })).then((found) => {
      if (!cancelled) ids.set(new Set(found.filter((id): id is string => id !== null)));
    }));
    return () => { cancelled = true; };
  });
  return ids;
}

async function fetchedSources(response: Response): Promise<{ project?: { exists?: boolean } } | null> {
  const payload: { sources?: { project?: { exists?: boolean } }; data?: { sources?: { project?: { exists?: boolean } } } } | null = await response.json().catch(() => null);
  return payload?.sources ?? payload?.data?.sources ?? null;
}

export function ProvidersPageHost(props: { testID?: string; runtime: Runtime; isMobile: boolean }) {
  const targetHost = settingsTargetHost("opencode");
  const target = targetHost.target;
  const directory = computed(() => target().routeDirectory);
  const nodeId = () => nodeIdOfLocation(directory());
  const remote = () => Boolean(nodeId());
  const runtimeKey = props.runtime.key;
  const machineLock = MachineCredentialLock();
  const chatProviders = select(useConfigStore, (state) => selectProvidersForDirectory(state, directory()));
  const settingsOnly = select(useConfigStore, (state) => selectSettingsOnlyProvidersForDirectory(state, directory()));
  const reloadRevision = select(useConfigStore, (state) => state.catalogReloadRevision);
  const classifier = useHook(() => useClassificationTarget(nodeId(), directory()));
  const routing = computed(() => track(classifier().store));
  const classificationStatus = computed(() => {
    const route = routing();
    if (!route.available) return null;
    return route.jevAvailable ? "ready" as const : route.classifier?.selected === "off" ? "off" as const : "not-set-up" as const;
  });
  const integrations = useHook(() => useProviderIntegrations(directory(), runtimeKey()));
  const disabled = useHook(() => useDisabledProviders(directory(), runtimeKey()));
  const visibility = useHook(() => useProviderModelVisibility(directory()));
  const policyConfig = useHook(() => useProviderPolicyConfig(directory(), runtimeKey(), reloadRevision()));
  const hubLocked = useHook(() => useEnterpriseMode());
  const organization = select(useEnterprisePolicyStore, (state) => state.organization);
  const policyUnreadable = select(useEnterprisePolicyStore, (state) => state.policyError !== null);
  const customProviderIcons = select(useUIStore, (state) => state.customProviderIcons);
  const customProviderLogos = select(useUIStore, (state) => state.customProviderLogos);
  const connectRequested = select(useUIStore, (state) => state.settingsProvidersConnectRequested);
  const classificationRequested = select(useUIStore, (state) => state.settingsProvidersClassificationRequested);
  const openRequested = select(useUIStore, (state) => state.settingsProvidersOpenRequested);
  const selectedId = signal("");
  const sources = signal<Record<string, SourceRead>>({});
  const sourcesFailedFor = signal<string | null>(null);
  const sourcesRevision = signal(0);
  const refreshSources = () => sourcesRevision.update((value) => value + 1);

  effect(() => {
    const dir = directory();
    runtimeKey();
    reloadRevision();
    const store = classifier().store;
    untracked(() => {
      void store.getState().load();
      void useConfigStore.getState().loadProviders({ directory: dir, source: "settings:providers" });
    });
  });

  const catalog = () => integrations().catalog;
  const integrationList = () => catalog()?.integrations ?? null;
  const providers = computed(() => {
    const list = integrationList();
    const manageable = settingsOnly().filter((provider) => provider.models.length > 0 || providerHoldsStoredLogin(list, provider));
    return manageable.length > 0 ? [...chatProviders(), ...manageable] : chatProviders();
  });
  const connectedIds = computed(() => new Set(providers().map((provider) => provider.id)));
  const usedAccountCount = (id: string) => {
    const provider = providers().find((entry) => entry.id === id);
    return getCredentialConnections(findIntegrationForProvider(integrationList() ?? [], provider?.integrationID ?? id)).length;
  };
  const projectIds = projectProviderIds(providers, directory);

  effect(() => {
    const id = selectedId();
    const dir = directory();
    sourcesRevision();
    if (!id) return;
    let cancelled = false;
    void untracked(async () => {
      try {
        const read = await fetchProviderSource(id, dir, t("settings.providers.page.toast.providerSourcesLoadFailed"));
        if (cancelled) return;
        if (read) sources.update((current) => ({ ...current, [id]: { sources: read.sources, stored: read.stored } }));
        sourcesFailedFor.set(read ? null : id);
      } catch {
        if (!cancelled) sourcesFailedFor.set(id);
      }
    });
    return () => { cancelled = true; sourcesFailedFor.set(null); };
  });

  const refreshAll = () => {
    refreshSources();
    integrations().refreshIntegrations();
  };
  const renewal = useHook(() => useProviderAccountRenewal({ providerId: selectedId(), refreshIntegrations: integrations().refreshIntegrations, refreshProviderSources: refreshSources }));
  const machineLogo = useHook(() => useMachineProviderLogo(selectedId(), remote() ? directory() : null, runtimeKey()));
  const logoPlan = useHook(() => useLocalProviderLogoPlan());
  const i18n = useHook(() => useI18n());
  const enterpriseLocked = () => hubLocked() || machineLock() !== null;
  const sourceNames = useHook(() => useClassifierSourceNames());
  const accountSwitch = providerAccountSwitch(computed(() => {
    const id = selectedId();
    return id && providers().some((provider) => provider.id === id) && usedAccountCount(id) > 0 && !isVSCodeRuntime()
      ? { providerId: id, directory: directory(), runtime: runtimeKey() }
      : null;
  }));

  const details = computed((): ReadonlyMap<string, ProviderPageDetails> => {
    const id = selectedId();
    const provider = providers().find((entry) => entry.id === id);
    if (!provider) return new Map();
    const list = integrationList() ?? [];
    const read = sources()[id];
    const selectedSources = read?.sources;
    const isEditable = remote() ? selectedSources?.editableLabels === true : isConfigDefinedCustomProvider(provider, selectedSources);
    const connections = getProviderConnections(list, id) ?? [];
    const hasCredentials = providerHasCredentials({
      connections: getProviderConnections(list, id),
      optionsApiKey: readProviderApiKeySetting(provider),
      machineCredentials: usesMachineCredentials(provider),
    });
    const sections = providerPageSections({
      canBeConfigDefined: isCustomOpenAICompatibleProvider(provider),
      isEditableCustomProvider: isEditable,
      sources: selectedSources ? "loaded" : sourcesFailedFor() === id ? "failed" : "loading",
      canUploadLogo: providerLogoUploadSupported(),
      locked: enterpriseLocked(),
    });
    const usedIntegrationId = provider.integrationID ?? id;
    const usedCredentials = getCredentialConnections(findIntegrationForProvider(list, usedIntegrationId));
    const activeId = usedCredentials[0]?.id ?? null;
    const keyIntegrationId = getKeyIntegrationId(provider);
    const keyIntegration = findIntegrationForProvider(list, keyIntegrationId);
    const unusedIds = getUnusedAccountIds(connections, usedCredentials, keyIntegrationId !== id && serverMovesStrandedKeys());
    const environmentConnections = connections.filter((connection) => connection.type === "env");
    const storedCredentials = connections.filter((connection): connection is CredentialConnection => connection.type === "credential");
    const inUseWithoutCredential = activeId !== null ? null
      : usesMachineCredentials(provider) ? "external" as const
        : environmentConnections.length > 0 || readProviderApiKeySetting(provider) !== null ? "key" as const : null;
    const renew = renewal();
    const accounts = {
      activeId,
      unusedIds,
      busyId: renew.accountBusyId,
      renewingId: renew.renewingAccountId,
      renewStates: renew.accountRenewStates,
      ...getAccountSwitching(connections, unusedIds),
      onActivate: (account: CredentialConnection) => void renew.handleActivateAccount(account),
      onRename: (account: CredentialConnection, label: string) => void renew.handleRenameAccount(account, label),
      onRemove: (account: CredentialConnection) => void renew.handleRemoveAccount(account),
      onRenew: enterpriseLocked() ? undefined : (account: CredentialConnection) => void renew.handleRenewAccount(account),
      onReplacedAccount: enterpriseLocked() ? undefined : (old: CredentialConnection) => renew.handleReplacedAccount(old, activeId),
    };
    const modelDetails = new Map<string, ProviderModelDetails>();
    for (const model of provider.models) {
      // SAFETY: getModelMetadata returns the catalog entry React's ProvidersPage reads as ModelMetadata, the same cast.
      const metadata = useConfigStore.getState().getModelMetadata(id, model.id) as ModelMetadata | undefined;
      modelDetails.set(model.id, {
        context: formatTokens(metadata?.limit?.context),
        output: formatTokens(metadata?.limit?.output),
        tools: metadata?.tool_call === true,
        reasoning: metadata?.reasoning === true,
        attachment: metadata?.attachment === true,
      });
    }
    const configuredIn = [
      selectedSources?.user.exists ? "settings.providers.page.connectionDetails.source.userConfig" as const : null,
      selectedSources?.project.exists ? "settings.providers.page.connectionDetails.source.projectConfig" as const : null,
      selectedSources?.custom?.exists ? "settings.providers.page.connectionDetails.source.customConfig" as const : null,
    ].filter((entry) => entry !== null);
    const detail: ProviderPageDetails = {
      sources: selectedSources ?? null,
      configuredIn,
      editable: !isEditable ? undefined : remote() ? { kind: "machine" } : {
        kind: "local",
        initial: providerToEditFormState(provider, read?.stored ?? null, customProviderIcons()[id]),
        scope: resolveProviderConfigScope(selectedSources),
        allowExistingAuth: hasCredentials || !selectedSources,
      },
      auth: {
        integrationId: keyIntegrationId,
        showApiKey: shouldShowApiKeyAuth(keyIntegration),
        keyMethod: getKeyMethod(keyIntegration),
        signInIntegrationId: getSignInIntegrationId(id),
        signInMethods: getSignInMethods(findIntegrationForProvider(list, getSignInIntegrationId(id))),
        credentials: storedCredentials,
        accounts,
        inUseWithoutCredential,
      },
      environmentConnections,
      activeAccount: accounts,
      accountSwitching: { count: usedCredentials.length, borrows: borrowsAccountsOnLimit(usedIntegrationId), ...accountSwitch() },
      showModels: sections.models && shouldShowModelsSection({ modelCount: provider.models.length, integrationsLoaded: integrationList() !== null, hasCredentials, isEditableCustomProvider: isEditable }),
      showEmptyModels: sections.models,
      canHideModels: visibility().ready && !settingsOnly().includes(provider),
      modelDetails,
      localLogo: {
        stored: Boolean(customProviderLogos()[id]),
        busy: logoPlan().logoBusyId === id,
        onPick: (file) => void logoPlan().applyLogoPlan(id, { kind: "upload", file }),
        onRemove: () => void logoPlan().applyLogoPlan(id, { kind: "remove" }),
      },
      machineLogo: machineLogo(),
      showLogo: sections.logo,
    };
    return new Map([[id, detail]]);
  });

  const candidateAuth = computed(() => {
    const list = integrationList() ?? [];
    const current = catalog();
    const map = new Map<string, NonNullable<ProviderPageDetails["auth"]>>();
    if (!current) return map;
    for (const provider of listConnectableProviders(current, connectedIds())) {
      const integration = findIntegrationForProvider(list, provider.id);
      map.set(provider.id, {
        integrationId: provider.id,
        showApiKey: shouldShowApiKeyAuth(integration),
        keyMethod: getKeyMethod(integration),
        signInIntegrationId: getSignInIntegrationId(provider.id),
        signInMethods: getSignInMethods(findIntegrationForProvider(list, getSignInIntegrationId(provider.id))),
        credentials: [],
      });
    }
    return map;
  });

  const request = computed(() => {
    const open = openRequested();
    if (open) return { kind: "provider" as const, id: open };
    if (classificationRequested()) return { kind: "classification" as const };
    return connectRequested() ? { kind: "connect" as const, id: "" } : undefined;
  });
  const handled = () => {
    const ui = useUIStore.getState();
    if (ui.settingsProvidersConnectRequested) ui.setSettingsProvidersConnectRequested(false);
    if (ui.settingsProvidersClassificationRequested) ui.setSettingsProvidersClassificationRequested(false);
    if (ui.settingsProvidersOpenRequested) ui.setSettingsProvidersOpenRequested(null);
  };
  const reloadFresh = (dir = directory()) => void useConfigStore.getState().loadProviders({ directory: dir, source: "settings:providers", fresh: true });

  const persistCustom = async (plan: CustomProviderPersistPlan, scope: ProviderConfigScope, onKeyFailure: () => void): Promise<PersistOutcome> => {
    const outcome: PersistResult = { value: "stale" };
    const { markCredentialSaved } = integrations();
    await persistCustomProvider(plan, {
      directory: directory(),
      remote: remote(),
      current: captureRuntimeInstance(),
      resolveScope: () => scope,
    }, {
      t: i18n().t,
      setCustomProviderIcon: useUIStore.getState().setCustomProviderIcon,
      applyLogoPlan: logoPlan().applyLogoPlan,
      onKeyFailure,
      onSaved: (finishAttempt) => {
        outcome.value = "saved";
        finishAttempt();
        markCredentialSaved(plan.providerID);
        refreshAll();
      },
    });
    return outcome.value;
  };

  const gridDetails = computed(() => {
    const current = catalog();
    const policies = policyConfig();
    return {
      directory: directory(),
      runtimeKey: runtimeKey(),
      blocked: listBlockedProviders(policies, current, providers(), disabled().disabledProviders),
      projectProviderIds: projectIds(),
      statuses: new Map(providers().map((provider) => [provider.id, getProviderCardStatus({
        integrations: current?.integrations ?? null,
        providerId: provider.id,
        optionsApiKey: readProviderApiKeySetting(provider),
        machineCredentials: usesMachineCredentials(provider),
        noModels: provider.models.length === 0,
      })])),
      restricted: policies?.policies.some((policy) => policy.effect === "deny") ?? null,
    };
  });
  const loadFailed = () => integrations().integrationsLoadFailed;
  const catalogProviders = computed(() => {
    const current = catalog();
    return current ? listCanonicalProviders(current) : loadFailed() ? "failed" as const : "loading" as const;
  });
  const connectableProviders = computed(() => {
    const current = catalog();
    return current ? listConnectableProviders(current, connectedIds()) : null;
  });

  return (
    <ProvidersPage
      testID={props.testID}
      classificationStatus={classificationStatus()}
      projectSelector={targetHost.projectSelector()}
      directory={directory()}
      runtimeKey={runtimeKey()}
      reloadRevision={reloadRevision()}
      remote={remote()}
      mobile={props.isMobile}
      vscode={isVSCodeRuntime()}
      machineLock={machineLock()}
      enterprise={{ locked: hubLocked(), organization: organization(), policyUnreadable: policyUnreadable() }}
      gridDetails={gridDetails()}
      providers={providers()}
      catalog={catalog()}
      catalogProviders={catalogProviders()}
      connectableProviders={connectableProviders()}
      integrationsLoadFailed={loadFailed()}
      classification={{ routing: routing(), sourceNames: sourceNames(), directory: classifier().directory }}
      disabledProviders={disabled().disabledProviders}
      details={details()}
      candidateAuth={candidateAuth()}
      visibility={visibility()}
      request={request()}
      onRequestHandled={handled}
      onSelectProvider={(id) => selectedId.set(id === CUSTOM_PROVIDER_ID ? "" : id)}
      updateDisabledProvider={async (id, disable) => {
        const dir = directory();
        const ok = await disabled().updateDisabledProvider(id, disable);
        if (ok) reloadFresh(dir);
        return ok;
      }}
      connectKey={(request) => connectProviderKey(directory(), request)}
      onAuthSaved={(id) => {
        integrations().markCredentialSaved(id);
        selectedId.set(id);
        refreshAll();
      }}
      onRemoveSettled={(id, removed, dir) => {
        if (removed && dir && nodeIdOfLocation(dir)) providerCreationAttempt(dir, id).finish();
        refreshAll();
        reloadFresh(dir);
      }}
      onMachineLabelsSaved={() => {
        refreshSources();
        reloadFresh();
      }}
      persistCustom={persistCustom}
      disconnectCustom={async (id) => {
        await removeProviderCredentials(directory(), integrationList(), id);
        refreshAll();
      }}
    />
  );
}

