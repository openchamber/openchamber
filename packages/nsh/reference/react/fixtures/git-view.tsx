import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GitView } from "@/components/views/GitView";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { copy as easterEggs } from "@/lib/easter-eggs/copy/en";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { clearWorktreeBootstrapState, markWorktreeBootstrapPending } from "@/lib/worktrees/worktreeBootstrap";
import { useGitStore } from "@/stores/useGitStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { cleanGitViewStatus, gitViewCleanLine, gitViewDiagnostic, gitViewHeight, gitViewStates } from "../../../src/ui/git-view.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://git-view.test", fetch: () => new Promise<Response>(() => {}) });
const api = createWebAPIs();
Object.assign(easterEggs.gitClean, { everyday: [gitViewCleanLine], halloween: [], newYearsEve: [], newYearsDay: [] });

function GitViewFrames() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const previous = useGitStore.getState();
    const directories = new Map(previous.directories);
    const nestedReposByRoot = new Map(previous.nestedReposByRoot);
    const pending: string[] = [];
    let failed: string | null = null;
    for (const { directory, state } of gitViewStates) {
      if (!directory) continue;
      const isReady = state === "working" || state === "review";
      directories.set(directory, {
        isGitRepo: isReady || state === "worktree-error" ? true : state === "nested" ? false : null,
        repoUnreadable: state === "unreadable" ? gitViewDiagnostic : null,
        status: isReady ? cleanGitViewStatus : null,
        linesOwed: false,
        branches: null,
        log: null,
        identity: null,
        diffCache: new Map(),
        indexRevision: 0,
        lastRepoCheckAt: 0,
        lastStatusFetch: 0,
        lastStatusChange: 0,
        lastLogFetch: 0,
        lastBranchesFetch: 0,
        lastIdentityFetch: 0,
        logMaxCount: 25,
        askedRemoteOnlyBranches: [],
        isLoadingStatus: false,
        isLoadingLog: false,
        isLoadingBranches: false,
        isLoadingIdentity: false,
      });
      if (isReady || state === "nested") nestedReposByRoot.set(directory, { repositories: [], completeness: "complete" });
      if (state === "worktree-loading" || state === "worktree-error") {
        pending.push(directory);
        markWorktreeBootstrapPending(directory);
      }
      if (state === "worktree-error") failed = directory;
    }
    let failNextRefresh = true;
    useGitStore.setState({
      directories,
      nestedReposByRoot,
      fetchStatus: async (directory, git, options) => {
        if (directory !== failed) return previous.fetchStatus(directory, git, options);
        if (failNextRefresh) {
          failNextRefresh = false;
          throw new Error(gitViewDiagnostic);
        }
        return true;
      },
    });
    setReady(true);
    return () => {
      useGitStore.setState({ directories: previous.directories, nestedReposByRoot: previous.nestedReposByRoot, fetchStatus: previous.fetchStatus });
      pending.forEach(clearWorktreeBootstrapState);
    };
  }, []);

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready && gitViewStates.map(({ id, width, direction, directory, diffScope }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height: gitViewHeight }}>
            <ChatColumnSessionContext.Provider value={{ sessionId: directory ? id : null, directory }}>
              <GitView isActive={false} diffScope={diffScope} />
            </ChatColumnSessionContext.Provider>
          </div>
        ))}
      </div>
      <Tagger apply={(root) => {
        for (const { id, directory, state } of gitViewStates) {
          const frame = root.querySelector(`[data-testid="${id}-frame"]`);
          frame?.firstElementChild?.setAttribute("data-testid", id);
          if (!directory || state !== "worktree-error" || !frame) continue;
          const retry = Array.from(frame.querySelectorAll("button")).find((button) => button.textContent?.trim() === t("gitView.empty.retryDiscovery"));
          if (retry) {
            retry.setAttribute("data-testid", `${id}-retry`);
          } else if (frame.textContent?.includes(t("gitView.empty.worktreeSetupInProgress"))) {
            clearWorktreeBootstrapState(directory);
          }
        }
      }} />
    </>
  );
}

export function GitViewFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory=""><GitViewFrames /></SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
