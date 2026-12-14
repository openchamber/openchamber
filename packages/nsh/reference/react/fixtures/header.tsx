import { OpenCode } from "@opencode/client";
import * as React from "react";

import { Header } from "@/components/layout/Header";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";

import { HEADER_DIRECTORY, HEADER_PROJECT, HEADER_SESSION, HEADER_TITLE, headerModes, headerStates } from "../../../src/ui/header.states";
import type { HeaderMode } from "../../../src/ui/header.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://header.test", fetch: () => new Promise<Response>(() => undefined) });
const session: Session = {
  id: HEADER_SESSION, title: HEADER_TITLE, directory: HEADER_DIRECTORY, projectID: HEADER_PROJECT.id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
};

function apply(mode: HeaderMode) {
  const draft = mode === "draft";
  useSessionUIStore.setState((state) => ({
    currentSessionId: draft ? null : HEADER_SESSION,
    currentSessionDirectory: HEADER_DIRECTORY,
    newSessionDraft: { ...state.newSessionDraft, open: draft, target: "project", selectedProjectId: HEADER_PROJECT.id },
  }));
  useUIStore.setState({
    isSidebarOpen: mode !== "sidebar-closed", sessionTabsEnabled: mode === "tabs",
    isArchivePageOpen: mode === "archive", isIntegrationsCatalogOpen: mode === "catalog",
    isScheduledTasksDialogOpen: mode === "scheduled", isUsageStatsPageOpen: mode === "usage",
    isSourceBoardOpen: mode === "source-board", isOverviewOpen: mode === "overview",
    worktreesPageProjectId: mode === "worktrees" ? HEADER_PROJECT.id : null,
    workStatusPanelVisible: mode === "work-inline" || mode === "work-overlay-open",
    workStatusPanelEnabled: mode.startsWith("work-"), workStatusPanelFits: !mode.startsWith("work-overlay"),
    workStatusOverlayOpen: mode === "work-overlay-open",
  });
}

const tag = (root: HTMLElement) => {
  for (const { id } of headerStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.querySelector('[role="tablist"]')?.setAttribute("data-testid", id);
    frame?.querySelector("[data-work-status-toggle]")?.setAttribute("data-testid", `${id}-work-status`);
    frame?.querySelector("header input")?.setAttribute("data-testid", `${id}-rename`);
    if (useUIStore.getState().isArchivePageOpen) frame?.querySelector("header button")?.setAttribute("data-testid", `${id}-back`);
  }
};

export function HeaderFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const ui = useUIStore.getState();
    const sessions = useGlobalSessionsStore.getState();
    const sessionUI = useSessionUIStore.getState();
    const projects = useProjectsStore.getState();
    useGlobalSessionsStore.getState().applySnapshot([session], []);
    useProjectsStore.setState({ activeProjectId: HEADER_PROJECT.id, projects: [HEADER_PROJECT] });
    useSessionUIStore.setState({
      updateSessionTitle: async (id, title) => {
        if (id === session.id) useGlobalSessionsStore.getState().upsertSession({ ...session, title });
        return true;
      },
    });
    apply("chat");
    setReady(true);
    return () => {
      useUIStore.setState(ui);
      useSessionUIStore.setState(sessionUI);
      useGlobalSessionsStore.setState(sessions);
      useProjectsStore.setState(projects);
    };
  }, []);
  return (
    <SyncProvider sdk={sdk} directory={HEADER_DIRECTORY}>
      <I18nProvider>
        <TooltipProvider>
          <Tagger apply={tag} />
          <PortalsInFixture />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, width: "100%" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {headerModes.map((mode) => <button key={mode} data-testid={`header-mode-${mode}`} type="button" onClick={() => apply(mode)}>{mode}</button>)}
            </div>
            {ready ? headerStates.map(({ id, width, direction }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}><Header /></div>
            )) : null}
          </div>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
