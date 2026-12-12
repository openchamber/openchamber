import { useLayoutEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { ConflictDialog } from "@/components/views/git/ConflictDialog";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api";
import { conflictDialogState, fixturePrompts, loadFixtureConflict, promptLoadError } from "../../../src/ui/conflict-dialog.states";
import type { ConflictDialogState } from "../../../src/ui/conflict-dialog.states";
import { Tagger } from "./tag";

function tagDialog(root: HTMLElement, id: string) {
  const popup = root.querySelector('[data-slot="dialog-content"]');
  popup?.setAttribute("data-testid", id);
  const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${id}-${part}`);
  tag(root.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  tag(popup?.querySelector('[data-slot="dialog-title"]'), "title");
  tag(popup?.querySelector('[data-slot="dialog-description"]'), "description");
  tag(popup?.querySelector(".animate-spin")?.closest(".py-4"), "loading");
  tag(popup?.querySelector(".break-words.p-3:not(.font-mono)"), "error");
  const scrollers = Array.from(popup?.querySelectorAll(".overlay-scrollbar-wrapper") ?? []);
  const files = scrollers.find((element) => element.classList.contains("max-h-40"));
  const head = scrollers.find((element) => element.classList.contains("max-h-24"));
  tag(files, "files");
  tag(files?.previousElementSibling?.querySelector("p"), "files-label");
  tag(files?.previousElementSibling?.querySelector("span"), "count");
  tag(head, "head");
  tag(head?.previousElementSibling, "head-label");
  popup?.querySelectorAll("li").forEach((row, index) => tag(row, `file-${index}`));
  const actions = Array.from(popup?.querySelectorAll('button:not([data-slot="dialog-close"])') ?? []);
  ["new", "current", "later", "abort"].forEach((part, index) => tag(actions[index], part));
  tag(root.querySelector("[data-sonner-toast]"), "toast");
  const close = popup?.querySelector('[data-slot="dialog-close"]');
  const closeLabel = close?.querySelector<HTMLElement>(".sr-only");
  if (close && closeLabel?.textContent) {
    close.setAttribute("aria-label", closeLabel.textContent);
    closeLabel.hidden = true;
  }
}

function Frame({ state, frame }: { state: ConflictDialogState; frame: HTMLDivElement }) {
  const [open, setOpen] = useState(state.open);
  const { t } = useI18n();
  const { id, operation, directory, conflictFiles } = state;
  return (
    <OverlayContainerContext.Provider value={frame}>
      {!open && (
        <div className="p-4">
          <Button data-testid={`${id}-trigger`} variant="outline" onClick={() => setOpen(true)}>
            {t("gitView.conflict.detectedTitle", { operation: t(operation === "merge" ? "gitView.operation.merge" : "gitView.operation.rebase") })}
          </Button>
        </div>
      )}
      <ConflictDialog
        open={open}
        onOpenChange={setOpen}
        directory={directory}
        operation={operation}
        conflictFiles={conflictFiles}
        onAbort={() => undefined}
      />
      {state.promptError && <Toaster />}
      <Tagger apply={(root) => tagDialog(root, id)} />
    </OverlayContainerContext.Provider>
  );
}

export function ConflictDialogFixture() {
  const [state] = useState(() => {
    const params = new URLSearchParams(location.search);
    return conflictDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  });
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const apis = createWebAPIs();
    const previousAPIs = getRegisteredRuntimeAPIs();
    const previousSession = useSessionUIStore.getState();
    const previousLocale = useI18nStore.getState();
    const originalFetch = window.fetch;
    registerRuntimeAPIs({ ...apis, git: { ...apis.git, getConflictDetails: () => loadFixtureConflict(state) } });
    useSessionUIStore.setState({
      currentSessionId: state.activeSession ? "conflict-fixture-session" : null,
      openNewSessionDraft: () => undefined,
    });
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString(), location.href);
      if (url.pathname !== "/api/magic-prompts") return originalFetch(input, init);
      return state.promptError
        ? Promise.resolve(Response.json({ error: promptLoadError }, { status: 500 }))
        : Promise.resolve(Response.json({ version: 1, overrides: fixturePrompts }));
    };

    let active = true;
    void previousLocale.setLocale(state.locale).then(() => { if (active) setReady(true); });
    return () => {
      active = false;
      window.fetch = originalFetch;
      registerRuntimeAPIs(previousAPIs);
      useSessionUIStore.setState({
        currentSessionId: previousSession.currentSessionId,
        openNewSessionDraft: previousSession.openNewSessionDraft,
      });
      void useI18nStore.getState().setLocale(previousLocale.locale);
    };
  }, [state]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ width: "100vw", height: "100dvh" }}>
      {frame && ready && <I18nProvider><Frame frame={frame} state={state} /></I18nProvider>}
    </div>
  );
}
