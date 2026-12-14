import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { OperatorChildrenDoneDialog } from "@/components/session/OperatorChildrenDoneDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import {
  answerOperatorChildrenDoneQuestion,
  getOperatorChildrenDoneQuestion,
  settleRunningOperatorChildren,
  subscribeOperatorChildrenDoneQuestion,
} from "@/sync/operator-children-done";

import { operatorChildrenDoneDialogState } from "../../../src/ui/operator-children-done-dialog.states";

function stateFromLocation() {
  return operatorChildrenDoneDialogState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
}

function seedQuestion(titles: readonly string[]) {
  const parentID = "ses_fixture_parent";
  const children = titles.map((title, index): Session => ({
    id: `ses_fixture_child_${index}`,
    parentID,
    projectID: "fixture",
    directory: "/fixture",
    title,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    metadata: { openchamber: { kind: "operator-child", parentID } },
  }));
  const { activeSessions } = useGlobalSessionsStore.getState();
  const { activeSessionIds } = useGlobalSessionStatusStore.getState();
  useGlobalSessionsStore.setState({ activeSessions: [...children].reverse() });
  useGlobalSessionStatusStore.setState({ activeSessionIds: new Set(children.map(({ id }) => id)) });
  try {
    void settleRunningOperatorChildren([parentID]);
    return getOperatorChildrenDoneQuestion();
  } finally {
    useGlobalSessionsStore.setState({ activeSessions });
    useGlobalSessionStatusStore.setState({ activeSessionIds });
  }
}

function tagDialog(frame: HTMLElement, id: string) {
  const popup = frame.querySelector("[data-operator-children-done-dialog]");
  if (!popup) return;
  popup.setAttribute("data-testid", id);
  const close = popup.querySelector('[data-slot="dialog-close"]');
  const closeName = close?.querySelector(".sr-only");
  if (close && closeName?.textContent) {
    close.setAttribute("aria-label", closeName.textContent);
    closeName.setAttribute("hidden", "");
  }
  for (const [part, selector] of [
    ["header", '[data-slot="dialog-header"]'],
    ["title", '[data-slot="dialog-title"]'],
    ["description", '[data-slot="dialog-description"]'],
    ["list", "ul"],
    ["footer", '[data-slot="dialog-footer"]'],
    ["finish", '[data-slot="dialog-footer"] button:first-child'],
    ["stop", '[data-slot="dialog-footer"] button:last-child'],
  ]) {
    popup.querySelector(selector)?.setAttribute("data-testid", `${id}-${part}`);
  }
  frame.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
  popup.querySelectorAll("li").forEach((row, index) => row.setAttribute("data-testid", `${id}-row-${index}`));
}

function DialogFrame({ state }: { state: ReturnType<typeof stateFromLocation> }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const ownQuestion = useRef<ReturnType<typeof getOperatorChildrenDoneQuestion>>(null);
  const question = useSyncExternalStore(subscribeOperatorChildrenDoneQuestion, getOperatorChildrenDoneQuestion);

  useLayoutEffect(() => {
    let current = true;
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.sheet ? "mobile" : "desktop";
    void useI18nStore.getState().setLocale(state.locale).then((loaded) => {
      if (!loaded || !current) return;
      ownQuestion.current = state.question ? seedQuestion(state.question.titles) : null;
      setReady(true);
    });
    return () => {
      current = false;
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
      if (ownQuestion.current && getOperatorChildrenDoneQuestion() === ownQuestion.current) {
        answerOperatorChildrenDoneQuestion("cancel");
      }
    };
  }, [state]);

  useLayoutEffect(() => {
    if (!frame) return;
    const tag = () => tagDialog(frame, state.id);
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(frame, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [frame, state.id]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ width: state.width, height: state.height, transform: "translateZ(0)", overflow: "hidden" }}>
      {frame && ready ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <OperatorChildrenDoneDialog />
          </OverlayContainerContext.Provider>
          {question === null ? <div data-testid={`${state.id}-dismissed`} style={{ width: 1, height: 1 }} /> : null}
        </I18nProvider>
      ) : null}
    </div>
  );
}

export function OperatorChildrenDoneDialogFixture() {
  const [state, setState] = useState(stateFromLocation);
  useLayoutEffect(() => {
    const selectState = () => setState(stateFromLocation());
    window.addEventListener("hashchange", selectState);
    return () => window.removeEventListener("hashchange", selectState);
  }, []);
  return <DialogFrame key={state.id} state={state} />;
}
