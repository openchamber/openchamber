import React, { useState } from "react";

import { ReviewFlowDialog } from "@/components/session/ReviewFlowDialog";
import { Button } from "@/components/ui/button";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import { useI18nStore } from "@/lib/i18n/store";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { noteSpaceModelAccess } from "@/lib/spaces/space-model-offer";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useAgentsStore } from "@/stores/useAgentsStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { REVIEW_FLOW_FRAME, REVIEW_FLOW_SPACE, reviewFlowFixtureState } from "../../../src/ui/review-flow-dialog.states";

type State = ReturnType<typeof reviewFlowFixtureState>;

function tagDialog(frame: HTMLElement, id: string) {
  const popup = frame.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!popup) return;
  const tag = (element: Element | null | undefined, part: string) => element?.setAttribute("data-testid", `${id}-${part}`);
  tag(frame.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
  tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
  tag(popup.querySelector('[data-slot="dialog-close"]'), "close");
  const body = popup.querySelector('[data-slot="dialog-header"]')?.nextElementSibling;
  tag(body?.firstElementChild, "info");
  const labels = popup.querySelectorAll("label");
  tag(labels[0], "handoff");
  tag(labels[1], "auto-review");
  ["handoff-box", "auto-review-box"].forEach((part, index) => {
    const box = labels[index]?.querySelector('[role="checkbox"]');
    const mark = box?.querySelector("svg");
    tag(box, part);
    if (box?.getAttribute("aria-checked") === "true") tag(mark, `${part}-mark`);
    else mark?.removeAttribute("data-testid");
  });
  const fields = Array.from(body?.children ?? []).slice(-3);
  ["model", "thinking", "agent"].forEach((part, index) => {
    const field = fields[index];
    tag(field?.firstElementChild, `${part}-label`);
    tag(field?.querySelector('[data-slot="dropdown-menu-trigger"]') ?? field?.children[1], part);
  });
  tag(document.querySelector('[data-slot="dropdown-menu-content"] input[role="combobox"]'), "model-search");
  const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] button');
  tag(buttons[0], "cancel");
  tag(buttons[1], "start");
  popup.dataset.testid = id;
}

function Flow({ state, frame }: { state: State; frame: HTMLDivElement }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(state.open !== false);
  const [submitting, setSubmitting] = useState(state.submitting === true);
  React.useLayoutEffect(() => {
    const tag = () => tagDialog(frame, state.id);
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-checked"] });
    tag();
    return () => observer.disconnect();
  }, [frame, state.id]);
  return (
    <>
      {state.open === false || !open ? (
        <Button
          data-testid={`${state.id}-open`}
          onClick={() => setOpen(true)}
        >
          {t("diffView.reviewDialog.title")}
        </Button>
      ) : null}
      <ReviewFlowDialog
        open={open}
        onOpenChange={setOpen}
        projectDirectory={state.projectDirectory}
        submitting={submitting}
        onConfirm={() => setSubmitting(true)}
      />
    </>
  );
}

function seedSpace(state: State) {
  if (!state.held || !state.projectDirectory) {
    useSpacesStore.setState({ journey: null });
    return;
  }
  const entry: SpaceEntry = {
    id: REVIEW_FLOW_SPACE, name: "Review space", placeId: "local", machine: null,
    projectDirectory: "/workspace/openchamber", directory: state.projectDirectory,
    projectFolder: { path: null, found: null }, state: "preparing", stoppedIdle: false,
    step: "giving_access", failure: null, network: null, grants: [], access: null,
    needsAccess: [], accessFailures: [], damage: null, setup: null,
  };
  noteSpaceModelAccess({ requestId: state.id, directory: state.projectDirectory }, state.held);
  useSpacesStore.setState({ journey: new Map([[entry.id, entry]]) });
}

export function ReviewFlowDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [state] = useState(() => {
    const params = new URLSearchParams(location.search);
    const state = reviewFlowFixtureState(params.get("state") ?? params.get("unit") ?? "");
    useConfigStore.setState({ ...state.config, loadProviders: async () => undefined, loadAgents: async () => true });
    useAgentsStore.setState({ agents: state.config.agents, loadAgents: async () => true });
    useUIStore.setState({ isMobile: false, recentModels: [], hiddenModels: [], favoriteModels: [] });
    seedSpace(state);
    if (state.autoReviewAvailable === false) Object.assign(window, { __VSCODE_CONFIG__: {} });
    const locale = state.locale ?? "en";
    useI18nStore.setState({ locale, dictionary: locale === "ar" ? arabic : english });
    return state;
  });
  return (
    <div ref={setFrame} className="bg-background text-foreground" style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...REVIEW_FLOW_FRAME, width: state.width ?? REVIEW_FLOW_FRAME.width }}>
      {frame ? (
        <ThemeSystemProvider>
          <I18nProvider>
            <OverlayContainerContext.Provider value={frame}>
              <Flow state={state} frame={frame} />
            </OverlayContainerContext.Provider>
          </I18nProvider>
        </ThemeSystemProvider>
      ) : null}
    </div>
  );
}
