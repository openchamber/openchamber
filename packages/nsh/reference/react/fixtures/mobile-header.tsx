import { useLayoutEffect, useState } from "react";

import { MobileHeader } from "@/apps/MobileHeader";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitStore } from "@/stores/useGitStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import {
  MOBILE_HEADER_DIRECTORY,
  MOBILE_HEADER_GLOBAL_TITLE,
  MOBILE_HEADER_RUN_KEY,
  MOBILE_HEADER_SESSION,
  mobileHeaderSession,
  mobileHeaderStates,
  mobileHeaderVariantOf,
  type MobileHeaderState,
} from "../../../src/ui/mobile-header.states";
import { Tagger } from "./tag";

type GitState = ReturnType<typeof useGitStore.getState>;
type DirectoryGitState = GitState["directories"] extends Map<string, infer D> ? D : never;

const dirtyRepository: DirectoryGitState = {
  isGitRepo: true,
  repoUnreadable: null,
  status: {
    current: "main", tracking: null, ahead: 0, behind: 0, isClean: false,
    files: [{ path: "src/app.ts", index: " ", working_dir: "M" }],
  },
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: 1,
  lastStatusFetch: 1,
  lastStatusChange: 0,
  lastLogFetch: 0,
  lastBranchesFetch: 0,
  lastIdentityFetch: 0,
  logMaxCount: 0,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: false,
  isLoadingLog: false,
  isLoadingBranches: false,
  isLoadingIdentity: false,
};

function Frame({ state }: { state: MobileHeaderState }) {
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = `reference:${state.id}`;
    childStores.ensureChild(MOBILE_HEADER_DIRECTORY, { bootstrap: false }).setState({
      session: state.liveTitle === null ? [] : [mobileHeaderSession(state.liveTitle)],
    });
    return {
      childStores,
      runtimeKey,
      directory: MOBILE_HEADER_DIRECTORY,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => MOBILE_HEADER_DIRECTORY, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => {
    runtime.messageLoader.dispose();
    runtime.childStores.disposeAll();
  }, [runtime]);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} data-mobile-header={state.id} style={{ width: state.width }}>
      <SyncRuntimeContext.Provider value={runtime}>
        <SyncContext.Provider value={runtime}>
          <MobileHeader onOpenSessions={() => undefined} onOpenWorkspace={() => undefined} compactTitle={state.compactTitle} />
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </div>
  );
}

function tag(root: HTMLElement) {
  for (const frame of root.querySelectorAll<HTMLElement>("[data-mobile-header]")) {
    const id = frame.getAttribute("data-mobile-header");
    const header = frame.querySelector("header");
    const bar = header?.firstElementChild;
    if (!id || !header || !bar) continue;
    header.setAttribute("data-testid", id);
    bar.setAttribute("data-testid", `${id}-bar`);
    const sessions = bar.firstElementChild;
    const title = bar.querySelector('button[aria-haspopup="dialog"]');
    const workspace = bar.lastElementChild;
    sessions?.setAttribute("data-testid", `${id}-sessions`);
    title?.setAttribute("data-testid", `${id}-title`);
    title?.querySelector("span span")?.setAttribute("data-testid", `${id}-label`);
    workspace?.setAttribute("data-testid", `${id}-workspace`);
    workspace?.querySelector("span[aria-hidden]")?.setAttribute("data-testid", `${id}-changes-dot`);
    const spacer = title?.nextElementSibling;
    if (spacer && spacer.tagName === "DIV" && !spacer.querySelector("button")) spacer.setAttribute("data-testid", `${id}-spacer`);
    const metadata = Array.from(bar.querySelectorAll("button")).find((button) => button !== sessions && button !== title && button !== workspace);
    metadata?.setAttribute("data-testid", `${id}-metadata-trigger`);
  }
}

export function MobileHeaderFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const variant = mobileHeaderVariantOf(new URLSearchParams(location.search).get("variant"));
    const previousSessionUI = useSessionUIStore.getState();
    const previousGlobal = useGlobalSessionsStore.getState();
    const previousUI = useUIStore.getState();
    const previousDirectory = useDirectoryStore.getState();
    const previousGit = useGitStore.getState();
    useGlobalSessionsStore.getState().upsertSession(mobileHeaderSession(MOBILE_HEADER_GLOBAL_TITLE));
    useUIStore.setState({ runOverviewKey: variant === "run" ? MOBILE_HEADER_RUN_KEY : null });
    useDirectoryStore.setState({ currentDirectory: MOBILE_HEADER_DIRECTORY });
    useGitStore.setState({ directories: variant === "changes" ? new Map([[MOBILE_HEADER_DIRECTORY, dirtyRepository]]) : new Map() });
    useSessionUIStore.setState((state) => (variant === "draft"
      ? { currentSessionId: null, currentSessionDirectory: null, newSessionDraft: { ...state.newSessionDraft, open: true } }
      : { currentSessionId: MOBILE_HEADER_SESSION, currentSessionDirectory: MOBILE_HEADER_DIRECTORY }));
    setReady(true);
    return () => {
      useSessionUIStore.setState(previousSessionUI, true);
      useGlobalSessionsStore.setState(previousGlobal, true);
      useUIStore.setState(previousUI, true);
      useDirectoryStore.setState(previousDirectory, true);
      useGitStore.setState(previousGit, true);
    };
  }, []);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready ? mobileHeaderStates.map((state) => <Frame key={state.id} state={state} />) : null}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
