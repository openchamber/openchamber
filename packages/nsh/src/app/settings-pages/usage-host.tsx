import { cleanup, computed, signal, untracked } from "nsh";
import { shallow } from "zustand/shallow";

import { useUsageMachine } from "@/components/sections/usage/useUsageMachine";
import { useHasPairedMachines, useMachines } from "@/hooks/useMachines";
import { retryMachine } from "@/lib/locations/nodes-api";
import { updateDesktopSettings } from "@/lib/persistence";
import { resolveUsageTone } from "@/lib/quota";
import { isVSCodeRuntime } from "@/lib/desktop";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSettingsTarget } from "@/lib/settings/machine-target";
import { quotaScopeOf, useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaProviders, useQuotaStore } from "@/stores/useQuotaStore";
import type { QuotaScope } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { afterPageShows } from "../../host/open-reads";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { UsagePage } from "../../ui/usage-page";
import { UsageSidebar } from "../../ui/usage-sidebar";
import { claudeSignInLookup } from "./claude-sign-in";
import { usageDisplay } from "./usage-display";

function useUsageModel(refreshes: boolean) {
  const machine = useUsageMachine();
  const providers = useQuotaProviders(machine.machine);
  const dropdownProviderIds = useQuotaDropdownProviderIds(machine.machine);
  useQuotaAutoRefresh(refreshes && machine.online, true, machine.machine);
  return { machine, providers, dropdownProviderIds };
}

function usageModel() {
  const refreshes = signal(false);
  const model = useHook(() => useUsageModel(refreshes()));
  const machine = memo(() => model().machine, shallow);
  const providers = memo(() => model().providers);
  const dropdownProviderIds = memo(() => model().dropdownProviderIds);
  const inScope = <T,>(read: (scope: QuotaScope) => T) => select(useQuotaStore, (state) => read(quotaScopeOf(state, machine().machine)));
  const selectedProviderId = select(useQuotaStore, (state) => state.selectedProviderId);
  const displayMode = select(useQuotaStore, (state) => state.displayMode);
  const resetDisplay = select(useQuotaStore, (state) => state.resetDisplay);
  const results = inScope((scope) => scope.results);
  const isLoading = inScope((scope) => scope.isLoading);
  const known = untracked(() => quotaScopeOf(useQuotaStore.getState(), machine().machine).loadedRuntimeKey === getRuntimeKey());
  if (known) cleanup(afterPageShows(() => refreshes.set(true)));
  else refreshes.set(true);
  return { machine, providers, dropdownProviderIds, inScope, selectedProviderId, displayMode, resetDisplay, results, isLoading };
}

const persistSettings = (settings: { usageDropdownProviders?: string[]; usageSelectedModels?: Record<string, string[]> }) => {
  void updateDesktopSettings(settings).catch(() => undefined);
};

export function UsagePageHost(props: { testID?: string }) {
  const { machine, providers, dropdownProviderIds, inScope, selectedProviderId, displayMode, resetDisplay, results, isLoading } = usageModel();
  const timeFormatPreference = select(useUIStore, (ui) => ui.timeFormatPreference);
  const selectedModels = select(useQuotaStore, (state) => state.selectedModels);
  const lastUpdated = inScope((scope) => scope.lastUpdated);
  const refreshErrors = inScope((scope) => scope.refreshErrors);
  const loadedRuntimeKey = inScope((scope) => scope.loadedRuntimeKey);
  const unavailable = inScope((scope) => scope.unavailable);
  const display = computed(() => usageDisplay({ displayMode: displayMode(), resetDisplay: resetDisplay() }, timeFormatPreference()));
  const claudeLookup = claudeSignInLookup(memo(() => selectedProviderId() === "claude" && !machine().machine
    && results().some((result) => result.providerId === "claude" && !result.configured)));
  const scope = {
    get results() { return results(); },
    get isLoading() { return isLoading(); },
    get lastUpdated() { return lastUpdated(); },
    get refreshErrors() { return refreshErrors(); },
    get loadedRuntimeKey() { return loadedRuntimeKey(); },
    get unavailable() { return unavailable(); },
  };
  return (
    <UsagePage
      testID={props.testID}
      usageMachine={machine()}
      scope={scope}
      providers={providers()}
      selectedProviderId={selectedProviderId()}
      setSelectedProvider={(provider) => useQuotaStore.getState().setSelectedProvider(provider)}
      dropdownProviderIds={dropdownProviderIds()}
      setProviderInDropdown={(provider, enabled) => useQuotaStore.getState().setProviderInDropdown(provider, enabled)}
      selectedModels={selectedModels()}
      setSelectedModels={(provider, names) => useQuotaStore.getState().setSelectedModels(provider, names)}
      applyDefaultSelections={(provider, names) => useQuotaStore.getState().applyDefaultSelections(provider, names)}
      persistSettings={persistSettings}
      timeFormatPreference={timeFormatPreference()}
      display={display()}
      runtimeFetch={runtimeFetch}
      claudeLookup={claudeLookup()}
      onClaudeSignedIn={() => void useQuotaStore.getState().fetchProviderQuota("claude")}
      onRetryMachine={(machine) => {
        void retryMachine(machine).catch(() => undefined)
          .then(() => useQuotaStore.getState().ensureLoadedForRuntime({ refresh: true, allProviders: true, machine }));
      }}
    />
  );
}

export function UsageSidebarHost(props: { onItemSelect?: () => void }) {
  const { machine: usageMachine, providers, selectedProviderId, displayMode, resetDisplay, results, isLoading } = usageModel();
  const target = useHook(() => useSettingsTarget("usage"));
  const machine = memo(() => target().machine);
  const pending = memo(() => target().pending);
  const hasMachines = useHook(useHasPairedMachines);
  const nodes = useHook(useMachines);
  const machineTarget = {
    get machine() { return machine(); },
    get pending() { return pending(); },
    get hasMachines() { return hasMachines(); },
    get nodes() { return nodes(); },
  };
  return (
    <UsageSidebar
      machineTarget={machineTarget}
      onItemSelect={props.onItemSelect}
      providers={providers()}
      results={results()}
      isLoading={isLoading()}
      online={usageMachine().online}
      selectedProviderId={selectedProviderId()}
      onSelectProvider={(id) => {
        const provider = providers().find((entry) => entry.id === id);
        if (provider) useQuotaStore.getState().setSelectedProvider(provider.id);
      }}
      onRefresh={() => void useQuotaStore.getState().fetchAllQuotas(usageMachine().machine)}
      displayMode={displayMode()}
      onDisplayModeChange={(mode) => useQuotaStore.getState().setDisplayMode(mode)}
      resetDisplay={resetDisplay()}
      onResetDisplayChange={(display) => useQuotaStore.getState().setResetDisplay(display)}
      resolveUsageTone={resolveUsageTone}
      vscodeRuntime={isVSCodeRuntime()}
    />
  );
}
