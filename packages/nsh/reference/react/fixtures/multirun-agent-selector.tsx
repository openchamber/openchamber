import * as React from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { AgentSelector } from "@/components/multirun/AgentSelector";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as frMessages } from "@/lib/i18n/messages/fr";
import { useConfigStore } from "@/stores/useConfigStore";

import {
  agentsForCatalog,
  multirunAgentSelectorCatalogStates,
  multirunAgentSelectorDefault,
  multirunAgentSelectorStates,
} from "../../../src/ui/multirun-agent-selector.states";
import type { AgentSelectorCatalogState, AgentSelectorState } from "../../../src/ui/multirun-agent-selector.states";

function AgentSelectorRow({ state }: { state: AgentSelectorState }) {
  const [value, setValue] = React.useState(state.props.value);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex" }}>
      <DirectionProvider direction={state.direction}>
        <AgentSelector {...state.props} id={state.id} value={value} onChange={setValue} />
      </DirectionProvider>
    </div>
  );
}

function SelectorTags({ states }: { states: readonly AgentSelectorState[] }) {
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const agentNames = useConfigStore.getState().getVisibleAgents()
      .filter((agent) => isPrimaryMode(agent.mode)).map((agent) => agent.name);
    const tag = () => {
      for (const { id, direction } of states) {
        const trigger = document.getElementById(id);
        trigger?.setAttribute("data-testid", id);
        if (trigger?.getAttribute("aria-expanded") !== "true") continue;
        const listId = trigger.getAttribute("aria-controls");
        const popup = listId && document.getElementById(listId)?.closest('[data-slot="select-content"]');
        if (!popup) continue;
        popup.setAttribute("dir", direction);
        popup.querySelectorAll('[data-slot="select-item"]').forEach((row, index) => {
          const name = agentNames[index];
          if (name !== undefined) row.setAttribute("data-testid", `${id}-item-${name}`);
        });
        let portal = popup.parentElement;
        while (portal?.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
          portal = portal.parentElement;
        }
        if (portal?.parentElement === document.body && portal !== fixture) fixture.moveBefore(portal, null);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-controls", "aria-expanded"] });
    tag();
    return () => observer.disconnect();
  }, [states]);
  return null;
}

function CatalogFixture({ scenario }: { scenario?: AgentSelectorCatalogState }) {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const config = useConfigStore.getState();
    const catalog = {
      agents: agentsForCatalog(scenario),
      agentsLoaded: true,
      currentAgentName: scenario === "fallback" ? "delegate" : multirunAgentSelectorDefault,
    };
    const { locale, dictionary } = useI18nStore.getState();
    useConfigStore.setState({
      ...catalog,
      directoryScoped: { "/": { ...config, ...catalog } },
      loadAgents: async () => {
        if (scenario === "loading") return new Promise<boolean>(() => undefined);
        return scenario !== "error";
      },
    });
    useI18nStore.setState({ locale: "fr", dictionary: frMessages });
    setReady(true);
    return () => {
      useConfigStore.setState(config);
      useI18nStore.setState({ locale, dictionary });
    };
  }, [scenario]);
  const states = scenario ? [multirunAgentSelectorCatalogStates[scenario]] : multirunAgentSelectorStates;
  return (
    <I18nProvider>
      {ready ? <SelectorTags states={states} /> : null}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready ? states.map((state) => <AgentSelectorRow key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}

export function AgentSelectorFixture() {
  return <CatalogFixture />;
}

export function AgentSelectorLoadingFixture() {
  return <CatalogFixture scenario="loading" />;
}

export function AgentSelectorEmptyFixture() {
  return <CatalogFixture scenario="empty" />;
}

export function AgentSelectorErrorFixture() {
  return <CatalogFixture scenario="error" />;
}

export function AgentSelectorFallbackFixture() {
  return <CatalogFixture scenario="fallback" />;
}

export function AgentSelectorSubagentsOnlyFixture() {
  return <CatalogFixture scenario="subagents-only" />;
}
