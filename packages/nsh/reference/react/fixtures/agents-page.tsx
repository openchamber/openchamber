import { useState } from "react";

import { AgentsPage } from "@/components/sections/agents/AgentsPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider } from "@/lib/i18n";
import { useAgentsStore } from "@/stores/useAgentsStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";

import { agentsPageStates, PAGE_AGENT_NAME, pageDraft } from "../../../src/ui/agents-page.states";
import { Tagger } from "./tag";

const stateOf = (directory: string | null | undefined) => agentsPageStates.find((state) => state.directory === directory);

function installStores() {
  useConfigStore.setState({ loadProviders: async () => undefined, loadAgents: async () => true });
  useMcpConfigStore.setState({ loadMcpConfigs: () => Promise.resolve(true) });
  useAgentsStore.setState({
    selectedAgentName: PAGE_AGENT_NAME,
    agentDraft: pageDraft,
    agentsByDirectory: Object.fromEntries(agentsPageStates.map((state) => [state.directory, state.agent ? [state.agent] : []])),
    getAgentByName: (name: string, directory?: string | null) => {
      const agent = stateOf(directory)?.agent;
      return agent && agent.name === name ? agent : undefined;
    },
    fetchAgentEntity: (_name: string, directory?: string | null) => {
      const entity = stateOf(directory)?.entity ?? null;
      if (entity === "pending") return new Promise(() => undefined);
      return Promise.resolve(entity);
    },
    fetchAgentPermissions: () => Promise.resolve({ global: [], agent: [], effective: [], source: "json", path: null }),
    updateAgent: () => Promise.resolve({ ok: true }),
    createAgent: () => Promise.resolve({ ok: true }),
  });
}

const tag = (root: HTMLElement) => {
  for (const { id } of agentsPageStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.firstElementChild?.setAttribute("data-testid", id);
    const scope = frame ?? root;
    const set = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${id}-${part}`);
    set(scope.querySelector("fieldset"), "form");
    const failed = Array.from(scope.querySelectorAll("p")).find((p) => p.classList.contains("text-[var(--status-error)]") && !p.closest("section"));
    set(failed?.parentElement, "load-failed");
    set(failed, "load-failed-text");
    set(failed?.parentElement?.querySelector("button"), "retry");
    const sections = scope.querySelectorAll("fieldset > section");
    set(sections[0], "identity");
    set(sections[1], "model-section");
    set(sections[2], "system-section");
    const setField = (field: Element | null, part: string) => {
      set(field, `${part}-field`);
      set(field?.closest(".oc-field"), part);
    };
    setField(scope.querySelector('textarea[rows="2"]'), "description-input");
    setField(scope.querySelector('textarea[rows="8"]'), "system");
    set(scope.querySelector('button[aria-label="Clear temperature override"]'), "temperature-clear");
    set(scope.querySelector('button[aria-label="Clear top p override"]'), "top-p-clear");
    set(scope.querySelector('button[aria-label="Clear max steps"]'), "steps-clear");
    set(scope.querySelector('fieldset > section:nth-of-type(2) button[aria-label="Clear"]'), "variant-clear");
    const runtimeNote = Array.from(scope.querySelectorAll("p.mb-4")).find((p) => !p.closest("fieldset"));
    set(runtimeNote, "runtime-note");
    set(scope.querySelector("div.flex.h-full.items-center.justify-center"), "empty");
    set(scope.querySelector("fieldset > section:first-of-type input"), "name");
    set(scope.querySelector('[role="radiogroup"], [role="group"]'), "mode");
    const actions = Array.from(scope.querySelectorAll("div.pb-8")).at(-1);
    set(actions, "create-actions");
    set(actions?.querySelectorAll("button")[0], "create");
    set(actions?.querySelectorAll("button")[1], "cancel");
  }
};

export function AgentsPageFixture() {
  useState(() => {
    installStores();
    return true;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {agentsPageStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <SettingsDirectoryContext.Provider value={state.directory}>
                <AgentsPage />
              </SettingsDirectoryContext.Provider>
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
