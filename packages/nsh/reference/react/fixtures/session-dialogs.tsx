import * as React from "react";

import { SessionDialogs } from "@/components/session/SessionDialogs";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { sessionEvents } from "@/lib/sessionEvents";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SyncRuntimeContext, type SyncRuntime } from "@/sync/sync-runtime-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { sessionDialogCase, sessionDialogInput, sessionDialogsStates } from "../../../src/ui/session-dialogs.states";

type State = ReturnType<typeof sessionDialogCase>;

function initialize(state: State, pending: boolean) {
  const request = sessionDialogInput(state);
  const childStores = new ChildStoreManager();
  const runtimeKey = getRuntimeKey();
  const homeDirectory = "/home/fixture";
  const path = "/home/fixture/project";
  // SAFETY: these are the Git and file endpoints read by SessionDialogs and the directory chooser in the fixture.
  const apis = {
    runtime: { isVSCode: true },
    git: {
      getGitStatus: async () => {
        if (state.check === "failed") throw new Error("Status unavailable");
        if (state.check === "checking") return new Promise(() => {});
        return {
          isClean: state.check !== "dirty", ahead: 0, behind: 0,
          tracking: state.branch === "remote" ? "origin/feature/test" : null,
        };
      },
      getGitBranches: async () => ({ defaultBranches: { origin: state.branch === "protected" ? "feature/test" : "main" } }),
      worktree: { list: async () => [] },
    },
    files: {
      getHomeDirectory: async () => homeDirectory,
      list: async () => ({ directory: homeDirectory, entries: [] }),
    },
    sourceControl: {},
  } as RuntimeAPIs;
  registerRuntimeAPIs(apis);
  useUIStore.setState({ showDeletionDialog: true });
  useDirectoryStore.setState({ homeDirectory, currentDirectory: path });
  useProjectsStore.setState({ projects: [{ id: "fixture", path }], activeProjectId: "fixture" });
  useGlobalSessionsStore.setState({ activeSessions: state.keep ? [...request?.sessions ?? []] : [] });
  useSessionUIStore.setState({
    deleteSessions: async (ids) => pending ? new Promise(() => {}) : { deletedIds: [...ids], failedIds: [] },
  });
  if (state.narrow) {
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 1 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 360 });
  }
  if (state.rtl) useI18nStore.getState().setLocale("ar");
  // SAFETY: SessionDialogs only reads childStores from the context; the fixture never mounts a live sync runtime.
  const runtime = { runtimeKey, childStores } as SyncRuntime;
  return { apis, request, runtime };
}

function useDialogTestIDs(id: string) {
  React.useLayoutEffect(() => {
    const tag = () => {
      const dialog = document.querySelector('[data-slot="dialog-content"]') ?? document.querySelector('[role="dialog"], [role="alertdialog"]');
      if (!dialog) return;
      dialog.setAttribute("data-testid", id);
      dialog.querySelector("h2")?.setAttribute("data-testid", `${id}-title`);
      const tiles = dialog.querySelectorAll(".oc-tile");
      tiles[0]?.parentElement?.setAttribute("data-testid", `${id}-body`);
      if (tiles.length > 1) tiles[0].setAttribute("data-testid", `${id}-sessions`);
      const terminalTile = tiles[tiles.length - 1];
      terminalTile?.setAttribute("data-testid", `${id}-${id.startsWith("worktree") ? "worktree" : "note"}`);
      const footer = dialog.querySelector('[data-slot="dialog-footer"]');
      const actions = footer?.firstElementChild;
      actions?.setAttribute("data-testid", `${id}-actions`);
      const toggles = actions?.querySelectorAll("button[aria-pressed]");
      if (id.startsWith("session-")) toggles?.[0]?.setAttribute("data-testid", `${id}-never-ask`);
      if (id.startsWith("worktree")) {
        const option = /^(Keep|Delete local|Delete remote)/;
        for (const button of toggles ?? []) {
          const label = button.textContent?.trim() ?? "";
          const name = option.exec(label)?.[0];
          if (name) button.setAttribute("data-testid", `${id}-${name === "Keep" ? "keep" : name === "Delete local" ? "local" : "remote"}`);
        }
      }
      const controls = actions?.querySelectorAll("button");
      if (controls?.length) {
        controls[controls.length - 2]?.setAttribute("data-testid", `${id}-cancel`);
        controls[controls.length - 1]?.setAttribute("data-testid", `${id}-confirm`);
      }
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { subtree: true, childList: true });
    return () => observer.disconnect();
  }, [id]);
}

export function SessionDialogsFixture(props: { caseId?: string } = {}) {
  const params = new URLSearchParams(location.search);
  const state = sessionDialogCase(props.caseId ?? params.get("case") ?? undefined);
  const [{ apis, request, runtime }] = React.useState(() => initialize(state, params.get("pending") === "true"));
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  useDialogTestIDs(state.id);
  React.useEffect(() => {
    if (!frame) return;
    if (request) sessionEvents.requestDelete({ ...request, sessions: [...request.sessions] });
    else if (state.id === "directory") sessionEvents.requestDirectoryDialog();
    return () => registerRuntimeAPIs(null);
  }, [frame, request, state.id]);
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={apis}>
        <SyncRuntimeContext.Provider value={runtime}>
          <div ref={setFrame} style={{ position: "relative", width: "100vw", height: "100vh", overflow: "hidden", transform: "translateZ(0)" }}>
            {frame ? (
              <OverlayContainerContext.Provider value={frame}>
                <SessionDialogs />
              </OverlayContainerContext.Provider>
            ) : null}
          </div>
        </SyncRuntimeContext.Provider>
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}

export const sessionDialogsVariants = sessionDialogsStates.slice(1).map(({ id }) => (
  [`session-dialogs-${id}`, () => <SessionDialogsFixture caseId={id} />] as const
));
