import * as React from "react";

import { ProviderGrid } from "@/components/sections/providers/ProviderGrid";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MachineCredentialLock } from "@/hooks/useMachineSettingsSupport";
import { opencodeClient } from "@/lib/opencode/client";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";

import { BLOCKED, GRID_MODES, gridData, gridStates } from "../../../src/ui/provider-grid.states";
import type { GridMode } from "../../../src/ui/provider-grid.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const state of gridStates) {
    const { id } = state;
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.querySelector("input")?.setAttribute("data-testid", `${id}-search`);
    const grid = frame?.querySelector(".grid");
    grid?.setAttribute("data-testid", `${id}-cards`);
    for (const card of grid?.children ?? []) {
      const content = card.textContent ?? "";
      const provider = gridData(state).providers.find((entry) => content.includes(entry.name));
      if (provider) card.setAttribute("data-testid", `${id}-provider-${provider.id}`);
    }
    frame?.querySelector('[data-settings-search-highlight="true"] button')?.setAttribute("data-testid", `${id}-disabled-fixture-disabled-enable`);
  }
}

function GridFrame({ state, mode }: { state: typeof gridStates[number]; mode: GridMode }) {
  const { id, width } = state;
  const { lock, machineLock, ...data } = gridData(state);
  const [disabled, setDisabled] = React.useState(data.disabledProviders);
  return (
    <div data-testid={`${id}-frame`} dir={"direction" in state ? state.direction : undefined} style={{ width, height: 465, display: "flex", flexDirection: "column" }}>
      <MachineCredentialLock.Provider value={machineLock}>
        <ProviderGrid
          {...data}
          runtimeKey="fixture"
          reloadRevision={GRID_MODES.indexOf(mode)}
          onSelect={() => undefined}
          onConnect={() => undefined}
          onOpenClassification={() => undefined}
          disabledProviders={disabled}
          onEnableProvider={(provider) => setDisabled((previous) => ({ ...previous, ids: previous.ids.filter((id) => id !== provider) }))}
          toggleLockReason={lock ? "Locked by policy." : undefined}
        />
      </MachineCredentialLock.Provider>
    </div>
  );
}

export function ProviderGridFixture() {
  const modeRef = React.useRef<GridMode>("normal");
  const [mode, setMode] = React.useState<GridMode>("normal");
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const policyState = useEnterprisePolicyStore.getState();
    const routingState = useRoutingStore.getState();
    const previousRead = opencodeClient.getProviderPolicyConfig;
    const previousFetch = window.fetch;
    opencodeClient.getProviderPolicyConfig = async () => ({
      configuredProviders: new Map(BLOCKED.map(({ id, name }) => [id, name])),
      policies: modeRef.current === "enterprise" ? BLOCKED.map(({ policy }) => ({ path: policy.path ?? null, resource: policy.resource, effect: "deny" })) : [],
      ignoreResourceCase: false,
    });
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      const matched = /^\/api\/provider\/([^/]+)\/source$/.exec(url.pathname);
      if (matched) return Promise.resolve(Response.json({ sources: { project: { exists: matched[1] === "opencode" } } }));
      return previousFetch(input, init);
    };
    setReady(true);
    return () => {
      window.fetch = previousFetch;
      opencodeClient.getProviderPolicyConfig = previousRead;
      useEnterprisePolicyStore.setState(policyState);
      useRoutingStore.setState(routingState);
    };
  }, []);

  const choose = (next: GridMode) => {
    modeRef.current = next;
    const locked = next === "enterprise" || next.startsWith("policy");
    useEnterprisePolicyStore.setState({
      status: "known", enterpriseMode: locked, organization: locked ? "Example Org" : null,
      policyError: next === "policy-unreadable" ? "Unreadable policy" : null,
    });
    useRoutingStore.setState({
      available: next.startsWith("classifier-"),
      jevAvailable: next === "classifier-ready",
      classifier: next === "classifier-off" ? { selected: "off", effective: null, sources: [] } : null,
    });
    setMode(next);
  };

  return (
    <LogoProviders>
      <TooltipProvider>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {GRID_MODES.map((item) => <button key={item} type="button" data-testid={`provider-grid-mode-${item}`} onClick={() => choose(item)}>{item}</button>)}
          </div>
          {ready ? gridStates.map((state) => <GridFrame key={state.id} state={state} mode={mode} />) : null}
        </div>
      </TooltipProvider>
    </LogoProviders>
  );
}
