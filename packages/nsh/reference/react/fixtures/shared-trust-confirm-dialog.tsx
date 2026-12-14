import { useLayoutEffect, useState } from "react";

import { SharedTrustConfirmDialog } from "@/components/projects/SharedTrustConfirmDialog";
import { Button } from "@/components/ui/button";
import { MobileOverlayPanel } from "@/components/ui/MobileOverlayPanel";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import type { ProjectSetup } from "@/lib/openchamberConfig";
import { createProjectIdFromPath } from "@/lib/projectId";
import {
  ensureSharedSetupTrusted,
  getSharedTrustConfirmationSnapshot,
  resolveWorktreeSetupCommandsOrCancel,
  settleSharedTrustConfirmation,
} from "@/lib/sharedTrustConfirmation";

import type { SharedTrustRequest } from "../../../src/ui/shared-trust-confirm-dialog";
import { REQUEST_CONFIRMATION, SHARED_TRUST_OPEN, WORKTREE_TITLE, sharedTrustConfirmDialogStates, sharedTrustState } from "../../../src/ui/shared-trust-confirm-dialog.states";

const path = "/shared-trust-fixture";
const project = { id: createProjectIdFromPath(path), path };

function projectSetup(request: SharedTrustRequest): ProjectSetup {
  const personal = ["cp .env.example .env"];
  return {
    trust: { hash: "sha256:fixture", trusted: false },
    setupWorktree: [...request.setupCommands, ...personal],
    setupWorktreeWait: false,
    teardownWorktree: [...request.teardownCommands],
    projectActions: request.actions.map((action) => ({ ...action, source: "shared" })),
    projectActionsPrimaryId: null,
    draftStarters: [],
    shared: {
      status: "ok",
      path: request.sharedPath,
      setupWorktree: [...request.setupCommands],
      setupWorktreeWait: null,
      teardownWorktree: [...request.teardownCommands],
      projectActions: [...request.actions],
      draftStarters: [],
      plansDir: null,
    },
    personal: {
      setupWorktree: personal,
      setupWorktreeWait: null,
      setupWorktreeMode: "append",
      teardownWorktree: [],
      createWorktreeCommand: "",
      projectActions: [],
      projectActionsPrimaryId: null,
      draftStarters: [],
      hiddenSharedActionIds: [],
      sharedTrust: null,
      notesTodosInRepository: false,
    },
  };
}

export const sharedTrustConfirmDialogFixtures = sharedTrustConfirmDialogStates.map(
  ({ id }) => [id, SharedTrustConfirmDialogFixture] as const,
);

export function SharedTrustConfirmDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = sharedTrustState(params.get("state") ?? params.get("unit") ?? "");
  const { id, request } = state;
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [worktree, setWorktree] = useState(Boolean(state.behindWorktreeSheet));

  const open = () => {
    if (!request) return;
    if (request.dismissChoice === "cancel") {
      void resolveWorktreeSetupCommandsOrCancel(project, request.runsIn);
    } else {
      void ensureSharedSetupTrusted(project, projectSetup(request), request.runsIn);
    }
  };

  useLayoutEffect(() => {
    let active = true;
    const fetchOriginal = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (request && url.pathname === `/api/projects/${encodeURIComponent(project.id)}/config`) {
        return Promise.resolve(Response.json(projectSetup(request)));
      }
      return fetchOriginal(input, init);
    };
    void useI18nStore.getState().setLocale(state.locale).then((ok) => {
      if (!active || !ok) return;
      setReady(true);
      if (!state.behindWorktreeSheet) open();
    });
    return () => {
      active = false;
      window.fetch = fetchOriginal;
      if (getSharedTrustConfirmationSnapshot()?.project.id === project.id) {
        settleSharedTrustConfirmation(request?.dismissChoice ?? "skip");
      }
    };
  }, [state]);

  useLayoutEffect(() => {
    if (!frame) return;
    const mark = () => {
      const popup = frame.querySelector('[data-slot="dialog-content"]');
      if (!popup || !request) return;
      popup.setAttribute("data-testid", id);
      frame.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
      popup.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${id}-title`);
      popup.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${id}-description`);
      const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] > button');
      buttons[0]?.setAttribute("data-testid", `${id}-skip`);
      buttons[1]?.setAttribute("data-testid", `${id}-trust`);
      const body = popup.querySelector('[data-slot="dialog-header"]')?.nextElementSibling;
      const groups = [
        ["setup", request.setupCommands.length],
        ["teardown", request.teardownCommands.length],
        ["actions", request.actions.length],
      ] as const;
      let groupIndex = 0;
      for (const [group, count] of groups) {
        if (count === 0) continue;
        const section = body?.children[groupIndex++];
        section?.firstElementChild?.setAttribute("data-testid", `${id}-${group}-caption`);
        const list = section?.lastElementChild;
        list?.setAttribute("data-testid", `${id}-${group}`);
        Array.from(list?.children ?? []).forEach((row, index) => row.setAttribute("data-testid", `${id}-${group}-${index}`));
      }
    };
    const observer = new MutationObserver(mark);
    observer.observe(frame, { childList: true, subtree: true });
    mark();
    return () => observer.disconnect();
  }, [frame, id, request]);

  return (
    <I18nProvider>
      <div ref={setFrame} dir={state.direction} style={{ width: state.width, height: state.height, background: "var(--surface-background)" }}>
        <div id="mobile-overlay-root" />
        {ready && frame ? (
          <OverlayContainerContext.Provider value={frame}>
            {worktree ? (
              <MobileOverlayPanel open title={WORKTREE_TITLE} onClose={() => setWorktree(false)} scrollContent={false}>
                <Button data-testid={SHARED_TRUST_OPEN} onClick={open}>{REQUEST_CONFIRMATION}</Button>
              </MobileOverlayPanel>
            ) : null}
            <SharedTrustConfirmDialog />
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </I18nProvider>
  );
}
