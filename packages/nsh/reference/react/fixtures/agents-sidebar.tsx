import { useLayoutEffect, useState } from "react";

import { AgentsSidebar } from "@/components/sections/agents/AgentsSidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useAgentsStore } from "@/stores/useAgentsStore";

import { AGENTS_SIDEBAR_DIR, agentsSidebarStateOf, sidebarDisabledAgent } from "../../../src/ui/agents-sidebar.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = agentsSidebarStateOf(new URLSearchParams(window.location.search).get("state"));
let seeded = false;

function Sidebar() {
  const [ready, setReady] = useState(false);
  const { t } = useI18n();
  useLayoutEffect(() => {
    useAgentsStore.setState({
      selectedAgentName: state.selected,
      agents: state.agents,
      agentsByDirectory: { [AGENTS_SIDEBAR_DIR]: state.agents },
      disabledAgentsByDirectory: { [AGENTS_SIDEBAR_DIR]: state.disabled ? [{ ...sidebarDisabledAgent }] : [] },
      loadAgents: async () => true,
      loadDisabledAgents: async () => true,
    });
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
    setReady(true);
  }, []);
  const tag = (fixture: HTMLElement) => {
    const root = fixture.querySelector("[data-agents-frame]")?.firstElementChild;
    root?.setAttribute("data-testid", state.id);
    const header = root?.firstElementChild;
    header?.setAttribute("data-testid", `${state.id}-header`);
    header?.querySelector('[data-settings-item="agents.create"]')?.setAttribute("data-testid", `${state.id}-create`);
    const input = header?.querySelector<HTMLInputElement>(`input[placeholder="${t("settings.common.sidebar.searchPlaceholder")}"]`);
    if (input) input.setAttribute("data-testid", `${state.id}-search-input`);
    if (input && state.query && !seeded) {
      seeded = true;
      queueMicrotask(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, state.query);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    for (const agent of state.agents) {
      const button = [...(root?.querySelectorAll("button") ?? [])].find((entry) => entry.firstElementChild?.firstElementChild?.textContent === agent.name);
      button?.setAttribute("data-testid", `${state.id}-agent-${agent.name}-select`);
      button?.parentElement?.parentElement?.setAttribute("data-testid", `${state.id}-agent-${agent.name}`);
      button?.nextElementSibling?.setAttribute("data-testid", `${state.id}-agent-${agent.name}-menu`);
    }
    root?.querySelector(`[aria-label="${t("settings.agents.sidebar.actions.enableAria", { name: sidebarDisabledAgent.name })}"]`)?.setAttribute("data-testid", `${state.id}-enable-older`);
  };
  return <div data-agents-frame="" dir={state.direction} style={{ width: state.width, height: 520 }}><Tagger apply={tag} />{ready ? <AgentsSidebar /> : null}</div>;
}

export function AgentsSidebarFixture() {
  return <SettingsDirectoryContext.Provider value={AGENTS_SIDEBAR_DIR}><I18nProvider><TooltipProvider><PortalsInFixture /><Sidebar /></TooltipProvider></I18nProvider></SettingsDirectoryContext.Provider>;
}
