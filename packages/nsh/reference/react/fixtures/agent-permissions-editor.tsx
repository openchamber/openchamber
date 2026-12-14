import { useState } from "react";

import { AgentPermissionsEditor } from "@/components/sections/agents/AgentPermissionsEditor";
import { parseRules, type PermissionModel } from "@/components/sections/agents/agentPermissionModel";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider } from "@/lib/i18n";
import { useAgentsStore, type AgentWithExtras } from "@/stores/useAgentsStore";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { useMcpStore } from "@/stores/useMcpStore";

import { agentPermissionsEditorStates } from "../../../src/ui/agent-permissions-editor.states";
import { Tagger } from "./tag";

type Envelope = Awaited<ReturnType<ReturnType<typeof useAgentsStore.getState>["fetchAgentPermissions"]>>;

function installStores() {
  const byAgent = new Map(agentPermissionsEditorStates.map(({ scenario }) => [scenario.agentName, scenario]));
  useAgentsStore.setState({
    fetchAgentPermissions: (name: string): Promise<Envelope> => {
      const envelope = byAgent.get(name)?.envelope ?? null;
      if (envelope === "pending") return new Promise(() => undefined);
      return Promise.resolve(envelope ? { ...envelope, effective: [], source: "json", path: null } : null);
    },
    updateAgent: () => Promise.resolve({ ok: true }),
  });
  useMcpConfigStore.setState((state) => ({
    loadMcpConfigs: () => Promise.resolve(true),
    serversByDirectory: {
      ...state.serversByDirectory,
      ...Object.fromEntries(agentPermissionsEditorStates.map(({ scenario }) => [
        scenario.directory,
        scenario.mcpServers.map((name) => ({ name, type: "local" as const, command: ["true"] })),
      ])),
    },
  }));
  useMcpStore.setState((state) => ({
    byDirectory: {
      ...state.byDirectory,
      ...Object.fromEntries(agentPermissionsEditorStates.map(({ scenario }) => [
        scenario.directory,
        Object.fromEntries(scenario.mcpStatus.map((status) => [status.name, status])),
      ])),
    },
  }));
}

const registerSave = () => undefined;
const keptChanges = new Map(agentPermissionsEditorStates.map(({ id, scenario }) => {
  const kept = scenario.kept;
  return [id, (): PermissionModel | null => (kept ? parseRules(kept) : null)] as const;
}));
const noKeptChange = (): PermissionModel | null => null;
const requestSave = () => undefined;

const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagRow = (row: Element, prefix: string) => {
  const header = row.firstElementChild;
  const toggle = header?.querySelector(":scope > button");
  const spans = Array.from(toggle?.querySelectorAll(":scope > span") ?? []);
  const key = spans[1]?.textContent ?? "";
  const rowID = `${prefix}-row-${key}`;
  set(row, rowID);
  set(toggle, `${rowID}-toggle`);
  set(spans[0], `${rowID}-label`);
  set(spans[1], `${rowID}-key`);
  for (const span of spans.slice(2)) {
    const rounded = span.classList.contains("rounded");
    if (!rounded) set(span, `${rowID}-hint`);
    else if (/^\d/.test(span.textContent ?? "")) set(span, `${rowID}-count`);
    else set(span, `${rowID}-status`);
  }
  set(header?.querySelector(':scope > [role="group"]'), `${rowID}-chips`);
  const patterns = row.children[1];
  if (!patterns) return;
  set(patterns, `${rowID}-patterns`);
  const items = Array.from(patterns.children);
  items.forEach((item, index) => {
    if (index === items.length - 1) {
      set(item, `${rowID}-add-rule`);
      return;
    }
    const patternID = `${rowID}-pattern-${index}`;
    set(item, patternID);
    set(item.querySelector("input"), `${patternID}-input`);
    set(item.querySelector('[role="group"]'), `${patternID}-chips`);
    set(item.querySelector(":scope > button"), `${patternID}-remove`);
  });
};

const tagState = (root: HTMLElement, id: string) => {
  const section = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
  if (!section) return;
  set(section, id);
  const content = section.lastElementChild;
  if (!content) return;
  const loading = content.querySelector(":scope > p");
  if (loading) {
    set(loading, `${id}-loading`);
    return;
  }
  const failed = content.querySelector(":scope > .gap-3");
  if (failed) {
    set(failed, `${id}-load-failed`);
    set(failed.querySelector("p"), `${id}-load-failed-text`);
    set(failed.querySelector("button"), `${id}-retry`);
    return;
  }
  const parts = Array.from(content.children);
  const [defaults, tools] = parts;
  const custom = parts[parts.length - 1];
  const mcp = parts.length > 3 ? parts[2] : undefined;
  if (defaults) {
    set(defaults, `${id}-default`);
    const label = defaults.firstElementChild;
    const spans = Array.from(label?.querySelectorAll(":scope > span") ?? []);
    set(spans[0], `${id}-default-label`);
    set(spans[1], `${id}-default-hint`);
    set(label?.querySelector(":scope > button"), `${id}-default-info`);
    set(defaults.querySelector(':scope > [role="group"]'), `${id}-default-chips`);
  }
  if (tools) {
    set(tools, `${id}-tools`);
    for (const row of Array.from(tools.children)) tagRow(row, id);
  }
  if (mcp) {
    set(mcp, `${id}-mcp`);
    const [title, ...rows] = Array.from(mcp.children);
    set(title?.querySelector("span"), `${id}-mcp-title`);
    set(title?.querySelector("button"), `${id}-mcp-info`);
    for (const row of rows) tagRow(row, id);
  }
  if (custom) {
    set(custom, `${id}-custom`);
    set(custom.querySelector("input"), `${id}-custom-input`);
    set(custom.querySelector("button"), `${id}-add-key`);
  }
};

const tagAll = (root: HTMLElement) => {
  for (const { id } of agentPermissionsEditorStates) tagState(root, id);
};

const fixtureAgent = (name: string): AgentWithExtras => {
  // SAFETY: the editor reads only the agent's name; the other fields of an
  // OpenCode agent do not change what it draws.
  const agent = { name } as AgentWithExtras;
  return agent;
};

export function AgentPermissionsEditorFixture() {
  useState(() => {
    installStores();
    return true;
  });
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {agentPermissionsEditorStates.map(({ id, width, direction, scenario }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <SettingsDirectoryContext.Provider value={scenario.directory}>
              <AgentPermissionsEditor
                agent={fixtureAgent(scenario.agentName)}
                registerSave={registerSave}
                takeKeptChange={keptChanges.get(id) ?? noKeptChange}
                requestSave={requestSave}
              />
            </SettingsDirectoryContext.Provider>
          </div>
        ))}
      </div>
      <Tagger apply={tagAll} />
    </I18nProvider>
  );
}
