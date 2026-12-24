import { computed } from "nsh";

import { useUsageMachine } from "@/components/sections/usage/useUsageMachine";
import { useHasPairedMachines, useMachines } from "@/hooks/useMachines";
import { retryMachine } from "@/lib/locations/nodes-api";
import { updateDesktopSettings } from "@/lib/persistence";
import { resolveUsageTone } from "@/lib/quota";
import { isVSCodeRuntime } from "@/lib/desktop";
import { useSettingsTarget } from "@/lib/settings/machine-target";
import { quotaScopeOf, useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaProviders, useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { memo, select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { UsagePage } from "../../ui/usage-page";
import { UsageSidebar } from "../../ui/usage-sidebar";
import { usageDisplay } from "./usage-display";

function useUsageModel() {
  const machine = useUsageMachine();
  const providers = useQuotaProviders(machine.machine);
  const dropdownProviderIds = useQuotaDropdownProviderIds(machine.machine);
  useQuotaAutoRefresh(machine.online, true, machine.machine);
  return { machine, providers, dropdownProviderIds };
}

function usageModel() {
  const model = useHook(useUsageModel);
  const state = computed(() => track(useQuotaStore));
  const scope = computed(() => quotaScopeOf(state(), model().machine.machine));
  return { model, state, scope };
}

const persistSettings = (settings: { usageDropdownProviders?: string[]; usageSelectedModels?: Record<string, string[]> }) => {
  void updateDesktopSettings(settings).catch(() => undefined);
};

export function UsagePageHost(props: { testID?: string }) {
  const { model, state, scope } = usageModel();
  const timeFormatPreference = select(useUIStore, (ui) => ui.timeFormatPreference);
  return (
    <UsagePage
      testID={props.testID}
      usageMachine={model().machine}
      scope={scope()}
      providers={model().providers}
      selectedProviderId={state().selectedProviderId}
      setSelectedProvider={(provider) => useQuotaStore.getState().setSelectedProvider(provider)}
      dropdownProviderIds={model().dropdownProviderIds}
      setProviderInDropdown={(provider, enabled) => useQuotaStore.getState().setProviderInDropdown(provider, enabled)}
      selectedModels={state().selectedModels}
      setSelectedModels={(provider, names) => useQuotaStore.getState().setSelectedModels(provider, names)}
      applyDefaultSelections={(provider, names) => useQuotaStore.getState().applyDefaultSelections(provider, names)}
      persistSettings={persistSettings}
      timeFormatPreference={timeFormatPreference()}
      display={usageDisplay(state(), timeFormatPreference())}
      onClaudeSignedIn={() => void useQuotaStore.getState().fetchProviderQuota("claude")}
      onRetryMachine={(machine) => {
        void retryMachine(machine).catch(() => undefined)
          .then(() => useQuotaStore.getState().ensureLoadedForRuntime({ refresh: true, allProviders: true, machine }));
      }}
    />
  );
}

export function UsageSidebarHost(props: { onItemSelect?: () => void }) {
  const { model, state, scope } = usageModel();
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
      providers={model().providers}
      results={scope().results}
      isLoading={scope().isLoading}
      online={model().machine.online}
      selectedProviderId={state().selectedProviderId}
      onSelectProvider={(id) => {
        const provider = model().providers.find((entry) => entry.id === id);
        if (provider) useQuotaStore.getState().setSelectedProvider(provider.id);
      }}
      onRefresh={() => void useQuotaStore.getState().fetchAllQuotas(model().machine.machine)}
      displayMode={state().displayMode}
      onDisplayModeChange={(mode) => useQuotaStore.getState().setDisplayMode(mode)}
      resetDisplay={state().resetDisplay}
      onResetDisplayChange={(display) => useQuotaStore.getState().setResetDisplay(display)}
      resolveUsageTone={resolveUsageTone}
      vscodeRuntime={isVSCodeRuntime()}
    />
  );
}
