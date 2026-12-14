import { useState } from "react";

import {
  SourceBoardAssignees,
  SourceBoardBase,
  SourceBoardLabels,
  SourceBoardReviewerPicker,
} from "@/components/sourceBoard/SourceBoardMetaEditors";
import { claimChangeRequestWrite } from "@/components/sourceBoard/changeRequestWrites";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { createWebAPIs } from "../../../../web/src/api/index";

import {
  metaContext,
  metaDescriptor,
  metaSourceControl,
  sourceBoardMetaEditorsStates,
  type SourceBoardMetaEditorsState,
} from "../../../src/ui/source-board-meta-editors.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function installState() {
  useSourceControlProviderRegistry.setState({
    ordered: [metaDescriptor],
    byId: new Map([[metaDescriptor.id, metaDescriptor]]),
    status: "ready",
    holdsList: true,
  });
  for (const state of sourceBoardMetaEditorsStates) {
    if (state.kind === "base" && state.write) claimChangeRequestWrite(state.pull, state.write);
  }
  const web = createWebAPIs();
  return { ...web, sourceControl: { ...web.sourceControl, ...metaSourceControl(noop) } };
}

function Editor({ state }: { state: SourceBoardMetaEditorsState }) {
  switch (state.kind) {
    case "labels":
      return <SourceBoardLabels reference={state.reference} context={metaContext} onWritten={noop} onChanged={noop} />;
    case "reviewers":
      return <SourceBoardReviewerPicker pull={state.pull} detail={state.detail} context={metaContext} onChanged={noop} />;
    case "base":
      return <SourceBoardBase pull={state.pull} context={metaContext} onChanged={noop} sheet={state.sheet} />;
    case "assignees":
      return (
        <SourceBoardAssignees
          issue={state.issue}
          detail={state.detail}
          writeAccess={state.writeAccess}
          context={metaContext}
          onChanged={noop}
          sheet={state.sheet}
        />
      );
  }
}

const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagState = (root: HTMLElement, state: SourceBoardMetaEditorsState) => {
  const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
  const top = frame?.firstElementChild;
  if (!top) return;
  const id = state.id;
  if (top.tagName.toLowerCase() === "svg") {
    set(top, `${id}-loading`);
    return;
  }
  set(top, id);
  if (state.kind === "labels") {
    const first = top.firstElementChild;
    if (first?.classList.contains("text-muted-foreground")) set(first, `${id}-none`);
    else set(first, `${id}-chips`);
    set(top.querySelector('button[aria-label="Edit labels"]'), `${id}-picker`);
  }
  if (state.kind === "assignees") {
    set(top.querySelector('button[aria-label="Edit assignees"]'), `${id}-picker`);
    for (const child of Array.from(top.children)) {
      if (child.tagName.toLowerCase() === "button" || child.querySelector("button")) continue;
      if (child.classList.contains("text-muted-foreground")) set(child, `${id}-empty`);
      else if (child.classList.contains("inline-flex")) set(child, `${id}-person-${child.textContent ?? ""}`);
    }
  }
};

const tagAll = (root: HTMLElement) => {
  for (const state of sourceBoardMetaEditorsStates) tagState(root, state);
};

export function SourceBoardMetaEditorsFixture() {
  const [api] = useState(installState);
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {sourceBoardMetaEditorsStates.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <Editor state={state} />
              </div>
            ))}
          </div>
          <Tagger apply={tagAll} />
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
