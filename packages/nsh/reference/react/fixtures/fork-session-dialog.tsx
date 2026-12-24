import { useLayoutEffect, useState } from "react";

import { ForkSessionDialog } from "@/components/session/ForkSessionDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGitStore } from "@/stores/useGitStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api";
import { FORK_SESSION_DIALOG_ID, FORK_SESSION_FRAME, FORK_SESSION_PROJECT, forkSessionSeed } from "../../../src/ui/fork-session-dialog.states";
import { LogoProviders } from "./openchamber-logo";

function tag() {
  const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.dataset.testid = FORK_SESSION_DIALOG_ID;
  popup.querySelector("textarea")?.closest(".oc-field")?.setAttribute("data-testid", `${FORK_SESSION_DIALOG_ID}-instructions`);
  const buttons = [...popup.querySelectorAll<HTMLElement>('button:not([data-slot="dialog-close"])')];
  const footer = buttons.slice(-2);
  footer[0]?.setAttribute("data-testid", `${FORK_SESSION_DIALOG_ID}-cancel`);
  footer[1]?.setAttribute("data-testid", `${FORK_SESSION_DIALOG_ID}-send`);
  const checkboxes = [...popup.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const toggles = checkboxes.length > 1 ? ["worktree", "goal"] : ["goal"];
  checkboxes.forEach((checkbox, index) => {
    const name = toggles[index];
    if (!name) return;
    checkbox.setAttribute("data-testid", `${FORK_SESSION_DIALOG_ID}-${name}`);
    checkbox.parentElement?.querySelector(":scope > button")?.setAttribute("data-testid", `${FORK_SESSION_DIALOG_ID}-${name}-label`);
  });
}

function Tagging() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tag);
    tag();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

type GitState = ReturnType<typeof useGitStore.getState>;
type DirectoryGitState = GitState["directories"] extends Map<string, infer D> ? D : never;

const gitRepository: DirectoryGitState = {
  isGitRepo: true,
  repoUnreadable: null,
  status: { current: "main", tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: Date.now(),
  lastStatusFetch: Date.now(),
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

function seed() {
  useConfigStore.setState(JSON.parse(JSON.stringify(forkSessionSeed)));
  useGitStore.setState({ directories: new Map([[FORK_SESSION_PROJECT, gitRepository]]) });
  return createWebAPIs();
}

export function ForkSessionDialogFixture() {
  const [apis] = useState(seed);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...FORK_SESSION_FRAME }}>
      {frame ? (
        <LogoProviders>
          <SyncProvider sdk={opencodeClient.getSdkClient()} directory="">
            <RuntimeAPIProvider apis={apis}>
              <TooltipProvider>
                <OverlayContainerContext.Provider value={frame}>
                  <ForkSessionDialog
                    open
                    onOpenChange={() => undefined}
                    projectDirectory={FORK_SESSION_PROJECT}
                    sourceSessionId={null}
                    worktreeProjectDirectory={FORK_SESSION_PROJECT}
                    onConfirm={() => undefined}
                  />
                  <Tagging />
                </OverlayContainerContext.Provider>
              </TooltipProvider>
            </RuntimeAPIProvider>
          </SyncProvider>
        </LogoProviders>
      ) : null}
    </div>
  );
}
