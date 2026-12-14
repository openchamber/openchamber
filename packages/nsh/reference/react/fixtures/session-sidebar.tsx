import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { SessionSidebar } from "@/components/session/SessionSidebar";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api";
import { sessionSidebarStateOf, sidebarFixtureProject } from "../../../src/ui/session-sidebar.states";
import { Tagger } from "./tag";

const state = sessionSidebarStateOf(new URLSearchParams(location.search).get("state") ?? "");
const sdk = OpenCode.make({ baseUrl: "https://sidebar-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });

function Frame() {
  const { t } = useI18n();
  const [query, setQuery] = useState(state.branch === "phone-search" ? "No matching conversation" : "");
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) return;
    frame.firstElementChild?.setAttribute("data-testid", state.id);
    const buttons = [...frame.querySelectorAll("button")];
    for (const [name, label] of [
      ["add-project", t("sessions.sidebar.header.actions.addProject")],
      ["footer-settings", t("sessions.sidebar.footer.actions.settings")],
      ["footer-update", t("sessions.sidebar.footer.actions.update")],
    ]) {
      const button = buttons.find((element) => element.getAttribute("aria-label") === label || element.textContent?.trim() === label);
      button?.setAttribute("data-testid", `${state.id}-${name}`);
    }
  };
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width, height: state.height }}>
      <Tagger apply={tag} />
      <SessionSidebar
        isVisible={state.isVisible}
        mobileVariant={state.mobileVariant}
        hideDirectoryControls={state.phone}
        phone={state.phone ? {
          searchQuery: query,
          searchScope: "titles",
          clearSearch: () => setQuery(""),
          onSearchStatusChange: () => undefined,
          renderList: ({ model, view }) => view.hasSessionSearchQuery ? model.searchEmptyState : model.emptyState,
        } : undefined}
      />
    </div>
  );
}

export function SessionSidebarFixture() {
  const [apis] = useState(createWebAPIs);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sessions = useGlobalSessionsStore.getState();
    const projects = useProjectsStore.getState();
    const sessionUI = useSessionUIStore.getState();
    const ui = useUIStore.getState();
    const update = useUpdateStore.getState();
    const activeProjectId = state.hasProject ? sidebarFixtureProject.id : null;
    useProjectsStore.setState({ projects: state.hasProject ? [sidebarFixtureProject] : [], activeProjectId });
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, isLoading: false, availableWorktreesByProject: new Map() });
    useGlobalSessionsStore.getState().applySnapshot([], [], "ready");
    useUIStore.setState({ isNewWorktreeDialogOpen: state.branch === "worktree" });
    useUpdateStore.setState({ available: state.branch === "update", runtimeType: "desktop",
      info: state.branch === "update" ? { version: "2.0.0", currentVersion: "1.0.0" } : null });
    if (state.direction === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => {
      useGlobalSessionsStore.setState(sessions);
      useProjectsStore.setState(projects);
      useSessionUIStore.setState(sessionUI);
      useUIStore.setState(ui);
      useUpdateStore.setState(update);
    };
  }, []);
  return (
    <RuntimeAPIContext.Provider value={apis}>
      <I18nProvider>
        <ThemeSystemProvider>
          <SyncProvider sdk={sdk} directory={sidebarFixtureProject.path}>
            <div className="inline-flex flex-col items-start bg-background p-4 text-foreground">
              {ready ? <Frame /> : null}
            </div>
          </SyncProvider>
        </ThemeSystemProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>
  );
}
