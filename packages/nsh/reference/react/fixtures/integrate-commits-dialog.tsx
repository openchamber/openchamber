import React, { useState } from "react";

import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { IntegrateCommitsDialog } from "@/components/views/git/IntegrateCommitsDialog";
import { I18nProvider } from "@/lib/i18n";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  INTEGRATE_FRAME,
  integrateBranches,
  integrateCommits,
  integrateDirectory,
  integrateInputs,
  integrateStateOf,
  integrateSummaries,
} from "../../../src/ui/integrate-commits-dialog.states";

const noop = () => undefined;
const reload = () => Promise.resolve();
const state = integrateStateOf(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
const inputs = integrateInputs(state);

function installFixtureGit() {
  const originalFetch = window.fetch;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    switch (url.pathname) {
      case "/api/git/integrate/plan": {
        const request = JSON.parse(String(init?.body));
        return Response.json({ ...request, commits: integrateCommits.map(({ sha }) => sha) });
      }
      case "/api/git/commit-summaries": {
        const { shas } = JSON.parse(String(init?.body));
        return Response.json({ commits: integrateSummaries(shas) });
      }
      case "/api/git/integrate/conflicts":
        return Response.json(inputs.conflicts);
      case "/api/git/integrate/continue":
        return Response.json({ kind: "success", moved: 1 });
      case "/api/git/integrate/abort":
        return Response.json({ kind: "aborted" });
      default:
        return originalFetch(input, init);
    }
  };
  return () => { window.fetch = originalFetch; };
}

function Opened() {
  React.useLayoutEffect(() => {
    const previousSession = useSessionUIStore.getState().currentSessionId;
    useSessionUIStore.setState({ currentSessionId: null });
    const restoreFetch = installFixtureGit();
    const tag = () => {
      const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
      if (!popup) return;
      popup.dataset.testid = "integrate";
      popup.querySelector('[data-slot="dialog-header"]')?.setAttribute("data-testid", "integrate-header");
      popup.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", "integrate-title");
      popup.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", "integrate-description");
      if (!inputs.source && inputs.conflicts.length === 0) popup.querySelector(".typography-meta:not([data-slot])")?.setAttribute("data-testid", "integrate-empty");
      popup.querySelector("section")?.setAttribute("data-testid", "integrate-section");
      const cards = popup.querySelector(".flex.flex-col.gap-3")?.children ?? [];
      Array.from(cards).forEach((card, index) => {
        const name = inputs.conflicts[index]?.state.tempWorktreePath.split("/").at(-1);
        if (name) card.setAttribute("data-testid", `integrate-conflict-${name}`);
      });
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => {
      observer.disconnect();
      restoreFetch();
      useSessionUIStore.setState({ currentSessionId: previousSession });
    };
  }, []);
  return (
    <IntegrateCommitsDialog
      open={inputs.open}
      onOpenChange={noop}
      directory={integrateDirectory}
      source={inputs.source}
      conflicts={inputs.conflicts}
      onReloadConflicts={reload}
      localBranches={integrateBranches}
      defaultTargetBranch="main"
      refreshKey={0}
      onRefresh={noop}
    />
  );
}

export function IntegrateCommitsDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...INTEGRATE_FRAME }}>
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <Opened />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
