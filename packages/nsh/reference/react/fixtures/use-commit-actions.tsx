import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { useCommitActions } from "@/components/views/git/useCommitActions";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { GitAPI } from "@/lib/api/types";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  BRANCH_ERROR,
  COMMIT_ACTIONS_DIRECTORY,
  commitActionsState,
  commitEntry,
  fixtureActions,
} from "../../../src/ui/use-commit-actions.states";
import type { CommitActionsState } from "../../../src/ui/use-commit-actions.states";

function runtime(state: CommitActionsState) {
  const web = createWebAPIs();
  const git = {
    checkoutCommit: async () => ({ success: true }),
    createBranch: async (_directory, branch) => {
      if (state.outcome === "error") throw new Error(BRANCH_ERROR);
      if (state.outcome === "pending") return new Promise(() => {});
      return { success: true, branch };
    },
    cherryPick: async () => state.outcome === "conflict"
      ? { success: false, conflict: true, conflictFiles: ["first.ts", "second.ts"] }
      : { success: true },
    revertCommit: async () => ({ success: true }),
    resetToCommit: async () => ({ success: true }),
  } satisfies Pick<GitAPI, "checkoutCommit" | "createBranch" | "cherryPick" | "revertCommit" | "resetToCommit">;

  return { ...web, git: { ...web.git, ...git } };
}

function tagDialogs(frame: HTMLElement, id: string) {
  for (const popup of frame.querySelectorAll('[data-slot="dialog-content"]')) {
    const form = popup.querySelector("form");
    const prefix = `${id}-${form ? "branch" : "confirm"}`;
    popup.setAttribute("data-testid", form ? prefix : `${prefix}-popup`);
    const tag = (selector: string, part: string) =>
      popup.querySelector(selector)?.setAttribute("data-testid", `${prefix}-${part}`);
    tag('[data-slot="dialog-header"]', "header");
    tag('[data-slot="dialog-title"]', "title");
    tag('[data-slot="dialog-description"]', form ? "description" : "message");
    tag('[data-slot="dialog-footer"]', "footer");
    if (form) {
      tag("form", "form");
      tag("input", "name");
      tag("form button:first-child", "cancel");
      tag('button[type="submit"]', "submit");
    } else {
      tag('[data-slot="dialog-footer"] button:first-child', "decline");
      tag('[data-slot="dialog-footer"] button:last-child', "action");
    }
  }
  const toast = frame.querySelector("[data-sonner-toast]");
  if (toast) {
    toast.setAttribute("data-testid", `${id}-toast`);
    toast.querySelector("[data-icon]")?.setAttribute("data-testid", `${id}-toast-icon`);
    toast.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-toast-title`);
    toast.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-toast-close`);
    toast.querySelector("[data-button]")?.setAttribute("data-testid", `${id}-toast-action`);
  }
}

function CommitActionsFrame({ state, frame }: { state: CommitActionsState; frame: HTMLDivElement }) {
  const { t } = useI18n();
  const actions = useCommitActions({
    directory: state.noDirectory ? undefined : COMMIT_ACTIONS_DIRECTORY,
    onCopyHash: () => {},
  });
  const handlers = {
    copy: () => actions.copySha(commitEntry),
    branch: () => actions.openCreateBranch(commitEntry),
    checkout: () => actions.checkout(commitEntry),
    "cherry-pick": () => actions.cherryPick(commitEntry),
    revert: () => actions.revert(commitEntry),
    soft: () => actions.reset(commitEntry, "soft"),
    mixed: () => actions.reset(commitEntry, "mixed"),
    hard: () => actions.reset(commitEntry, "hard"),
  };
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current || !state.opens) return;
    initialized.current = true;
    handlers[state.opens]();
  });
  useLayoutEffect(() => {
    const tag = () => tagDialogs(frame, state.id);
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(frame, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [frame, state.id]);

  return (
    <>
      <div data-testid={`${state.id}-frame`} className="flex flex-wrap gap-2 p-4" style={{ width: state.width, maxWidth: "100%" }}>
        {fixtureActions.map(({ action, key }) => (
          <Button
            key={action}
            data-testid={`${state.id}-trigger-${action}`}
            size="sm"
            variant="ghost"
            disabled={action !== "copy" && (!actions.canMutate || actions.busyHash !== null)}
            onClick={handlers[action]}
          >
            {t(key)}
          </Button>
        ))}
      </div>
      {actions.dialogs}
      <Toaster />
    </>
  );
}

export function UseCommitActionsFixture() {
  const params = new URLSearchParams(location.search);
  const state = commitActionsState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(state.direction === "ltr");
  const [api] = useState(() => runtime(state));
  useLayoutEffect(() => {
    if (state.direction !== "rtl") return;
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
    setReady(true);
    return () => useI18nStore.setState({ locale, dictionary });
  }, [state.direction]);

  return (
    <div ref={setFrame} dir={state.direction} className="relative min-h-screen w-screen">
      {frame && ready ? (
        <I18nProvider>
          <RuntimeAPIContext.Provider value={api}>
            <OverlayContainerContext.Provider value={frame}>
              <CommitActionsFrame state={state} frame={frame} />
            </OverlayContainerContext.Provider>
          </RuntimeAPIContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
