import { useEffect, useLayoutEffect } from "react";

import { CopyValueButton, WorkflowResultView } from "@/components/chat/workflows/WorkflowResultView";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  copyFailureID,
  copyFailureKey,
  copyLabelKey,
  copySuccessID,
  copyValueStates,
  workflowResultColumns,
} from "../../../src/ui/workflow-result-view.states";
import { PortalsInFixture } from "./portals";

function tag(root: HTMLElement) {
  for (const { id } of copyValueStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.querySelector("button")?.setAttribute("data-testid", id);
    if (frame?.querySelector("[data-slot=tooltip-trigger][data-popup-open]")) {
      document.querySelector("[data-slot=tooltip-content][data-open]")?.setAttribute("data-testid", `${id}-tooltip`);
    }
  }
  for (const { id } of workflowResultColumns.flat()) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    const body = frame?.querySelector(":scope > div.flex-col > div.flex-col");
    body?.setAttribute("data-testid", `${id}-body`);
    const error = frame?.querySelector(":scope > p.rounded-lg, :scope > div.flex-col > p.rounded-lg");
    error?.setAttribute("data-testid", `${id}-error`);
    frame?.querySelector(":scope > p.typography-meta:not(.rounded-lg)")?.setAttribute("data-testid", `${id}-note`);
  }
  for (const [type, id] of [["success", copySuccessID], ["error", copyFailureID]]) {
    const toast = root.querySelector(`[data-sonner-toast][data-type="${type}"]`);
    toast?.setAttribute("data-testid", id);
    toast?.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-title`);
    toast?.querySelector("[data-icon]")?.setAttribute("data-testid", `${id}-icon`);
    toast?.querySelector("[data-button]")?.setAttribute("data-testid", `${id}-action`);
    toast?.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-close`);
  }
}

function TagResults() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const update = () => tag(root);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    update();
    return () => observer.disconnect();
  }, []);
  return null;
}

function Contents() {
  const { t } = useI18n();
  const copyFailure = t(copyFailureKey);
  useEffect(() => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const originalCommand = document.execCommand;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          if (copyValueStates.some((state) => state.failed && state.value === value)) throw new Error(copyFailure);
        },
      },
    });
    document.execCommand = (command, showUI, value) => command === "copy" ? false : originalCommand.call(document, command, showUI, value);
    return () => {
      if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      document.execCommand = originalCommand;
    };
  }, [copyFailure]);

  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      <TagResults />
      <PortalsInFixture />
      <div className="flex flex-col items-start gap-3 p-4 pt-16">
        <div className="flex gap-4 ps-12">
          {copyValueStates.map((state) => (
            <div key={state.id} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: 120 }}>
              <CopyValueButton value={state.value} label={"label" in state ? state.label : t(copyLabelKey)} />
            </div>
          ))}
        </div>
        <div className="flex items-start gap-3">
          {workflowResultColumns.map((column) => (
            <div key={column[0].id} className="flex flex-col items-start gap-2">
              {column.map(({ id, width, direction, props }) => (
                <div key={id} data-testid={id} dir={direction} style={{ width }}>
                  <WorkflowResultView {...props} />
                </div>
              ))}
            </div>
          ))}
        </div>
        <Toaster offset={24} />
      </div>
    </TooltipProvider>
  );
}

export function CopyValueButtonFixture() {
  return <I18nProvider><Contents /></I18nProvider>;
}
