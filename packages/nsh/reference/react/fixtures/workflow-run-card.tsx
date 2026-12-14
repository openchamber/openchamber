import { useState } from "react";

import { WorkflowRunCard } from "@/components/chat/workflows/WorkflowRunCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";

import { workflowRunCardStates } from "../../../src/ui/workflow-run-card.states";
import { Tag, Tagger } from "./tag";

const BUTTONS = new Map([["Run", "approve"], ["Decline", "decline"], ["Stop", "stop"], ["Resume", "resume"]]);

const tagParts = (root: HTMLElement) => {
  for (const { id } of workflowRunCardStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    if (unit.dataset.component !== "workflow-run") continue;
    const header = unit.firstElementChild;
    tag(header?.querySelector("button, span"), "name");
    tag(header?.querySelector(".ms-auto"), "state");
    tag(unit.querySelector(":scope > p"), "description");
    const phases = unit.querySelector("ol");
    tag(phases, "phases");
    phases?.querySelectorAll("li").forEach((phase, index) => {
      tag(phase, `phase-${index}`);
      tag(phase.querySelector(".tabular-nums"), `phase-${index}-count`);
    });
    const paragraphs = unit.querySelectorAll(":scope > p");
    if (paragraphs.length > 1) tag(paragraphs[paragraphs.length - 1], "error");
    for (const button of unit.querySelectorAll(":scope > div.mt-3 button")) {
      const part = BUTTONS.get(button.textContent?.trim() ?? "");
      if (part) tag(button, part);
    }
  }
};

export function WorkflowRunCardFixture() {
  useState(() => {
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useWorkflowRunsStore.setState({
      bySession: Object.fromEntries(workflowRunCardStates.map((state) => [state.sessionId, { status: state.status, runs: state.run ? [state.run] : [] }])),
    });
    return null;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {workflowRunCardStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <WorkflowRunCard sessionId={state.sessionId} runId={state.runId} />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
