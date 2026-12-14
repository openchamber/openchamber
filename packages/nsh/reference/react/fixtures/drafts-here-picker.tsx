import { useLayoutEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";

import { DraftsHerePicker, MobileDraftsHerePicker } from "@/components/chat/composer/ui/DraftsHerePicker";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { normalizePath } from "@/lib/pathNormalization";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { draftPickerDirectory, draftPickerOpenId, pickerDrafts, pickerStates } from "../../../src/ui/drafts-here-picker.states";
import type { DraftsHerePickerState } from "../../../src/ui/drafts-here-picker.states";

function tagPicker(root: HTMLElement, states: readonly DraftsHerePickerState[], tooltipOwner: string | undefined) {
  if (tooltipOwner) {
    document.querySelector('[data-slot="tooltip-content"][data-open]')
      ?.setAttribute("data-testid", `${tooltipOwner}-tooltip`);
  }
  const { currentSessionId, newSessionDraft } = useSessionUIStore.getState();
  const drafts = useSessionDraftsStore.getState().drafts
    .filter((draft) => draft.id !== newSessionDraft.workDraftId && normalizePath(draft.directory) === draftPickerDirectory)
    .sort((left, right) => right.updatedAt - left.updatedAt);
  for (const state of states) {
    const trigger = root.querySelector(`[data-testid="${state.id}-frame"] button`);
    trigger?.setAttribute("data-testid", state.id);
    if (!trigger || currentSessionId) continue;

    const menu = document.getElementById(trigger.getAttribute("aria-controls") ?? "")
      ?? (trigger.getAttribute("aria-expanded") === "true" ? document.querySelector('[data-slot="dropdown-menu-content"]') : null);
    const sheet = state.mobile ? root.querySelector('[role="dialog"]') : null;
    if (sheet) {
      sheet.setAttribute("data-testid", "panel-overlay");
      sheet.querySelector("h2")?.setAttribute("data-testid", "panel-title");
      sheet.querySelector("button")?.setAttribute("data-testid", "panel-close");
    }
    menu?.querySelector('[data-slot="dropdown-menu-label"]')?.setAttribute("data-testid", `${state.id}-heading`);

    const rows = menu?.querySelectorAll('[role="menuitem"]') ?? sheet?.querySelectorAll("button:not([aria-label])");
    rows?.forEach((row, index) => {
      const draft = drafts[index];
      if (!draft) return;
      const id = `${state.id}-row-${draft.id}`;
      row.setAttribute("data-testid", id);
      if (row.hasAttribute("data-highlighted")) {
        row.querySelector("button")?.setAttribute("data-testid", `${id}-discard`);
      } else {
        row.querySelector("button")?.removeAttribute("data-testid");
      }
    });
  }
}

function stateFromLocation() {
  return location.hash.slice(1) || new URLSearchParams(location.search).get("state") || undefined;
}

export function DraftsHerePickerFixture() {
  const [state, setState] = useState(stateFromLocation);
  useLayoutEffect(() => {
    const update = () => setState(stateFromLocation());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return <PickerStateFixture key={state} state={state} />;
}

function PickerStateFixture({ state }: { state?: string }) {
  const [states] = useState(() => pickerStates(state));
  const [scope] = states;
  const root = useRef<HTMLDivElement>(null);
  const tooltipOwner = useRef<string>(undefined);
  const [ready, setReady] = useState(false);
  const rememberTooltipOwner = (event: SyntheticEvent) => {
    if (event.target instanceof Element) {
      const trigger = event.target.closest<HTMLElement>("button[data-base-ui-tooltip-trigger]");
      if (trigger) tooltipOwner.current = trigger.dataset.testid;
    }
  };
  useLayoutEffect(() => {
    const previous = useSessionUIStore.getState();
    const previousDrafts = useSessionDraftsStore.getState();
    const previousLocale = useI18nStore.getState();
    const newSessionDraft = {
      ...previous.newSessionDraft,
      open: scope.scope !== "closed",
      target: scope.scope === "chat" ? "chat" as const : "project" as const,
      directoryOverride: `${draftPickerDirectory}/`,
      workDraftId: draftPickerOpenId,
    };
    useSessionUIStore.setState({
      currentSessionId: scope.scope === "session" ? "existing-session" : null,
      newSessionDraft,
      openNewSessionDraft: (options) => useSessionUIStore.setState(({ newSessionDraft: draft }) => ({
        currentSessionId: null,
        newSessionDraft: { ...draft, ...options },
      })),
    });
    useSessionDraftsStore.setState({
      runtimeKey: scope.scope === "other-runtime" ? "inactive-fixture-runtime" : getRuntimeKey(),
      drafts: pickerDrafts(scope, Date.now()),
      discard: async (id) => useSessionDraftsStore.setState(({ drafts }) => ({
        drafts: drafts.filter((draft) => draft.id !== id),
      })),
    });
    let active = true;
    if (scope.locale) {
      void previousLocale.setLocale(scope.locale).then((loaded) => {
        if (active) setReady(loaded);
      });
    } else {
      setReady(true);
    }
    return () => {
      active = false;
      useSessionUIStore.setState({
        currentSessionId: previous.currentSessionId,
        newSessionDraft: previous.newSessionDraft,
        openNewSessionDraft: previous.openNewSessionDraft,
      });
      useSessionDraftsStore.setState(previousDrafts);
      useI18nStore.setState(previousLocale);
    };
  }, [scope]);

  useLayoutEffect(() => {
    const container = root.current;
    if (!ready || !container) return;
    const tag = () => tagPicker(container, states, tooltipOwner.current);
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded", "data-open", "data-highlighted"],
    });
    tag();
    for (const state of states) {
      if (state.open) {
        container.querySelector(`[data-testid="${state.id}"]`)
          ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
      }
    }
    return () => observer.disconnect();
  }, [ready, states]);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div
          ref={root}
          dir={scope.direction}
          className="flex h-screen w-screen flex-col items-start gap-3 px-4 pt-14"
          onPointerOverCapture={rememberTooltipOwner}
          onFocusCapture={rememberTooltipOwner}
        >
          <div id="mobile-overlay-root" className="contents" />
          {ready ? states.map((state) => {
            const Picker = state.mobile ? MobileDraftsHerePicker : DraftsHerePicker;
            return (
              <div key={state.id} data-testid={`${state.id}-frame`} dir={state.direction} className="flex min-h-7 items-center" style={{ width: state.width }}>
                <Picker />
              </div>
            );
          }) : null}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
