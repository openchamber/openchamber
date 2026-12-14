import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { SessionGroupSection } from "@/components/session/sidebar/projects/SessionGroupSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { sessionGroupFolder, sessionGroupProject, sessionGroupProps, sessionGroupStateOf } from "../../../src/ui/session-group-section.states";
import { Tagger } from "./tag";

const state = sessionGroupStateOf(new URLSearchParams(location.search).get("state") ?? "");
const directory = state.group.directory ?? sessionGroupProject.path;
const sdk = OpenCode.make({ baseUrl: "https://sync.test", fetch: async () => Response.json({ data: [] }) });

function Frame() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [initial] = useState(() => sessionGroupProps(state));
  const [collapsed, setCollapsed] = useState(initial.collapsedGroups);
  const [renaming, setRenaming] = useState(initial.folderRename);
  const [limit, setLimit] = useState<number>();
  const [system] = useState(() => {
    const childStores = new ChildStoreManager();
    const configuration = { sdk, runtimeKey: "fixture" };
    return { ...configuration, childStores, directory, messageLoader: new SessionMessageLoader(childStores, configuration), currentDirectory: { get: () => directory, subscribe: () => () => {} } };
  });
  useEffect(() => {
    const { childStores } = system;
    const previous = useSessionFoldersStore.getState();
    const projects = useProjectsStore.getState().projects;
    const showDeletionDialog = useUIStore.getState().showDeletionDialog;
    useSessionFoldersStore.setState({ foldersMap: state.folder ? { [directory]: [sessionGroupFolder] } : {} });
    useProjectsStore.setState({ projects: [sessionGroupProject] });
    useUIStore.setState({ showDeletionDialog: false });
    const dispose = childStores.configure({
      onBootstrap: ({ trackInitialization }) => {
        if (state.branch === "loading") return new Promise<void>(() => undefined);
        if (state.branch === "initializing") trackInitialization(new Promise<void>(() => undefined));
        if (state.branch === "failed") trackInitialization(Promise.reject(new Error("Fixture initialization failure")));
      },
    });
    if (["loading", "initializing", "failed"].includes(state.branch)) childStores.requestBootstrap({ directory, priority: "selected", reason: "selected-session" });
    const mount = () => setReady(true);
    if (state.direction === "rtl") void useI18nStore.getState().setLocale("ar").then(mount);
    else queueMicrotask(mount);
    return () => {
      dispose();
      childStores.disposeAll();
      useSessionFoldersStore.setState(previous);
      useProjectsStore.setState({ projects });
      useUIStore.setState({ showDeletionDialog });
    };
  }, [system]);

  const tag = (root: HTMLElement) => {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    frame?.querySelector(".oc-group")?.setAttribute("data-testid", state.id);
    frame?.querySelector(".oc-group-body")?.setAttribute("data-testid", `${state.id}-body`);
    const buttons = [...(frame?.querySelectorAll("button") ?? [])];
    for (const [part, label] of [
      ["start", t("sessions.sidebar.group.empty.startSession")],
      ["retry", t("sessions.sidebar.group.empty.retry")],
      ["more", t("sessions.sidebar.group.showMore")],
      ["fewer", t("sessions.sidebar.group.showFewer")],
    ]) buttons.find((button) => button.textContent?.trim() === label)?.setAttribute("data-testid", `${state.id}-${part}`);
    frame?.querySelector('[aria-expanded][role="button"]')?.setAttribute("data-testid", `${state.id}-toggle`);
    frame?.querySelector('[aria-label="#5028"]')?.setAttribute("data-testid", `${state.id}-reference`);
    frame?.querySelector("input")?.setAttribute("data-testid", `${state.id}-folder-${sessionGroupFolder.id}-rename-input`);
  };

  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
      <Tagger apply={tag} />
      {ready ? (
        <SyncRuntimeContext.Provider value={system}>
          <SyncContext.Provider value={system}>
            <SessionGroupSection
              {...initial}
              collapsedGroups={collapsed}
              onToggleCollapsedGroup={(key) => setCollapsed((current) => current.has(key) ? new Set() : new Set([key]))}
              visibleSessionCount={limit}
              showMoreGroupSessions={(_key, count, increment = 0) => setLimit(count + increment)}
              resetGroupSessionLimit={() => setLimit(undefined)}
              folderRename={renaming}
              setFolderRenameDraft={(draft) => setRenaming((current) => current ? { ...current, draft } : null)}
              clearFolderRename={() => setRenaming(null)}
            />
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      ) : null}
    </div>
  );
}

export function SessionGroupSectionFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div className="inline-flex flex-col items-start bg-background p-4 text-foreground">
          <Frame />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
