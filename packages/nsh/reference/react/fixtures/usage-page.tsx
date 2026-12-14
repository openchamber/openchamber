import { useLayoutEffect, useState } from "react";

import { UsagePage } from "@/components/sections/usage/UsagePage";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { selectSettingsTarget, SettingsTargetSelection } from "@/lib/settings/machine-target";
import { useConfigStore } from "@/stores/useConfigStore";
import { quotaScopeKey, useQuotaStore } from "@/stores/useQuotaStore";

import { usageFrameHeight, usageMachineID, usageMachineName, usageModelNames, usagePageStates, usageScope } from "../../../src/ui/usage-page.states";
import type { UsagePageState } from "../../../src/ui/usage-page.states";
import { Tag, Tagger } from "./tag";

function setUsageState(state: UsagePageState) {
  const machine = state.reach ? usageMachineID : null;
  const marks = parseNodeMarks(state.reach && state.reach !== "checking" ? [{
    id: usageMachineID, name: usageMachineName, state: "complete", reach: state.reach,
  }] : []) ?? [];
  useNodesStore.setState({ loaded: state.reach !== "checking", nodes: new Map(marks.map((mark) => [mark.id, mark])) });
  selectSettingsTarget("usage", machine, null);
  useQuotaStore.setState({
    selectedProviderId: state.selected,
    scopes: { [quotaScopeKey(machine)]: usageScope(state) },
    savedDropdownProviderIds: state.selected ? [state.selected] : [],
    selectedModels: { "opencode-go": usageModelNames.slice(0, 1) },
    displayMode: "usage",
  });
}

function UsageFixture() {
  const [state, setState] = useState<UsagePageState>(usagePageStates[0]);
  const [ready, setReady] = useState(false);
  const { t } = useI18n();
  useLayoutEffect(() => {
    const quota = useQuotaStore.getState();
    const nodes = useNodesStore.getState();
    const config = useConfigStore.getState().isInitialized;
    useConfigStore.setState({ isInitialized: false });
    setUsageState(usagePageStates[0]);
    setReady(true);
    return () => {
      selectSettingsTarget("usage", null, null);
      useQuotaStore.setState(quota);
      useNodesStore.setState(nodes);
      useConfigStore.setState({ isInitialized: config });
    };
  }, []);
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector('[data-testid="usage-page-frame"]');
    frame?.querySelector('[aria-valuenow="25"]')?.closest("section")?.setAttribute("data-testid", "usage-page-provider-windows");
    frame?.querySelector('[aria-valuenow="20"]')?.closest("section")?.setAttribute("data-testid", "usage-page-console-budgets");
    for (const button of frame?.querySelectorAll("button, input") ?? []) {
      if (!frame?.querySelector('[data-testid="usage-page-work-status"]') && button.getAttribute("aria-label") === t("settings.usage.page.options.showInWorkStatusAria")) button.setAttribute("data-testid", "usage-page-work-status");
      if (button.textContent?.includes(t("settings.usage.page.section.otherModels"))) button.setAttribute("data-testid", "usage-page-family-other");
    }
  };
  return (
    <SettingsTargetSelection.Provider value={selectSettingsTarget}>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div style={{ maxWidth: 350, display: "flex", flexWrap: "wrap", gap: 4 }}>
          {usagePageStates.map((item) => <Button key={item.id} data-testid={`usage-case-${item.id}`} variant="outline" size="sm" onClick={() => {
            setUsageState(item);
            setState(item);
          }}>{item.id}</Button>)}
        </div>
        <div data-testid="usage-page-frame" dir={state.direction} style={{ width: state.width ?? 350, height: usageFrameHeight }}>
          {ready ? <Tag id="usage-page"><UsagePage key={state.id} /></Tag> : null}
        </div>
      </div>
    </SettingsTargetSelection.Provider>
  );
}

export function UsagePageFixture() {
  return <I18nProvider><TooltipProvider><UsageFixture /></TooltipProvider></I18nProvider>;
}
