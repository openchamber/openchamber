import { useEffect, useRef, useState } from "react";

import { McpGrid } from "@/components/sections/mcp/McpGrid";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { useMcpStore } from "@/stores/useMcpStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { mcpGridCases, mcpGridColumns, mcpGridStates } from "../../../src/ui/mcp-grid.states";
import type { McpGridState } from "../../../src/ui/mcp-grid.states";

const selected = () => mcpGridStates.find(({ id }) => id === new URLSearchParams(location.search).get("case"));

function FixtureGrid({ state, standalone }: { state: McpGridState; standalone: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const initialQuery = state.query;
  useEffect(() => {
    if (!initialQuery) return;
    const input = root.current?.querySelector("input");
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, initialQuery);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, [initialQuery]);
  return (
    <div
      ref={root}
      data-testid={`${state.id}-frame`}
      style={{ width: state.width, height: standalone ? Math.max(state.height, 580) : state.height }}
      dir={state.direction}
    >
      <div data-testid={state.id} className="h-full min-h-0">
        <SettingsDirectoryContext.Provider value={state.directory}>
          <McpGrid />
        </SettingsDirectoryContext.Provider>
      </div>
    </div>
  );
}

function TagControls({ cases }: { cases: readonly McpGridState[] }) {
  const { t } = useI18n();
  useEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    let activeRow: string | undefined;
    const chooseRow = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLElement>('[data-testid*="-row-"]');
      if (button?.dataset.testid) activeRow = button.dataset.testid.replace(/-actions$/, "");
    };
    const tag = () => {
      for (const { id, servers, statuses } of cases) {
        const panel = root.querySelector(`[data-testid="${id}"]`);
        const buttons = [...(panel?.querySelectorAll("button") ?? [])];
        panel?.querySelector("input")?.setAttribute("data-testid", `${id}-toolbar-search`);
        buttons.find((button) => button.getAttribute("aria-label") === t("settings.mcp.sidebar.actions.refreshStatusAria"))?.setAttribute("data-testid", `${id}-refresh`);
        panel?.querySelector('[data-settings-item="mcp.create"]')?.setAttribute("data-testid", `${id}-add`);
        for (const { name } of servers) {
          const rowId = `${id}-row-${name}`;
          const title = [...(panel?.querySelectorAll<HTMLElement>("[title]") ?? [])].find((element) => element.title === name);
          title?.closest("button")?.setAttribute("data-testid", rowId);
          buttons.find((button) => button.getAttribute("aria-label") === t("settings.mcp.grid.actionsAria", { name }))?.setAttribute("data-testid", `${rowId}-actions`);
        }
        const names = new Set(servers.map(({ name }) => name));
        for (const name of Object.keys(statuses)) {
          if (names.has(name)) continue;
          const title = [...(panel?.querySelectorAll<HTMLElement>("[title]") ?? [])].find((element) => element.title === name);
          title?.closest(".oc-tile")?.setAttribute("data-testid", `${id}-row-${name}`);
        }
        if (!activeRow?.startsWith(`${id}-row-`)) continue;
        for (const menu of document.querySelectorAll("[role=menu]")) {
          menu.querySelector("[role=menuitem]")?.setAttribute("data-testid", `${activeRow}-delete`);
        }
        for (const dialog of document.querySelectorAll('[role="dialog"]')) {
          if (!dialog.textContent?.includes("opencode.json")) continue;
          dialog.setAttribute("data-testid", `${id}-delete-dialog`);
          const controls = [...dialog.querySelectorAll("button")];
          controls.find((button) => button.textContent?.trim() === t("settings.common.actions.cancel"))?.setAttribute("data-testid", `${id}-cancel-delete`);
          controls.find((button) => button.textContent?.trim() === t("settings.common.actions.delete"))?.setAttribute("data-testid", `${id}-confirm-delete`);
        }
      }
    };
    const events = ["pointerdown", "contextmenu", "keydown"];
    for (const name of events) root.addEventListener(name, chooseRow, true);
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const name of events) root.removeEventListener(name, chooseRow, true);
    };
  }, [cases, t]);
  return null;
}

export function McpGridFixture() {
  const [setup] = useState(() => {
    const standalone = selected();
    const cases = mcpGridCases(standalone?.id);
    const find = (directory: string | null | undefined) => cases.find((state) => state.directory === directory);
    const oldPolicies = opencodeClient.getIntegrationPolicies;
    opencodeClient.getIntegrationPolicies = async (directory) => (find(directory)?.blocked ?? []).map((name) => ({
      resource: `mcp:${name}`, effect: "deny", path: null,
    }));
    useProjectsStore.setState({
      projects: standalone?.pickedProject ? [{ id: "workspace", label: "Workspace", path: standalone.directory }] : [],
      activeProjectId: standalone?.pickedProject ? "workspace" : null,
    });
    useMcpConfigStore.setState({
      selectedMcpName: null,
      mcpDraft: null,
      serversByDirectory: Object.fromEntries(cases.filter(({ configsLoaded }) => configsLoaded).map(({ directory, servers }) => [directory, servers])),
      loadMcpConfigs: async (options) => !find(options?.directory)?.configFailed,
      deleteMcp: async (name, directory) => {
        const target = find(directory);
        if (target?.deleteOutcome === "pending") return new Promise<never>(() => {});
        if (target?.deleteOutcome === "failed" || !directory) return { ok: false };
        useMcpStore.setState((state) => ({
          byDirectory: { ...state.byDirectory, [directory]: Object.fromEntries(Object.entries(state.byDirectory[directory] ?? {}).filter(([key]) => key !== name)) },
        }));
        useMcpConfigStore.setState((state) => ({
          serversByDirectory: { ...state.serversByDirectory, [directory]: (state.serversByDirectory[directory] ?? []).filter((server) => server.name !== name) },
        }));
        return { ok: true, reloadFailed: target?.deleteOutcome === "reload-failed" };
      },
    });
    useMcpStore.setState({
      byDirectory: Object.fromEntries(cases.map(({ directory, statuses }) => [directory, statuses])),
      refresh: async () => {},
      getStatusForDirectory: (directory) => useMcpStore.getState().byDirectory[directory ?? ""] ?? {},
      getErrorForDirectory: (directory) => find(directory)?.refreshError ?? null,
    });
    return { cases, standalone: Boolean(standalone), oldPolicies };
  });
  useEffect(() => () => { opencodeClient.getIntegrationPolicies = setup.oldPolicies; }, [setup.oldPolicies]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <TagControls cases={setup.cases} />
        <div className="flex items-start bg-background text-foreground">
          {mcpGridColumns(setup.cases).map((column, index) => (
            <div key={index}>
              {column.map((state) => <FixtureGrid key={state.id} state={state} standalone={setup.standalone} />)}
            </div>
          ))}
        </div>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}
