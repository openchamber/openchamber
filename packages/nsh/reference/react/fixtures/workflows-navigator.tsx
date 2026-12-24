import { useLayoutEffect } from "react";

import { WorkflowsNavigator } from "@/components/chat/workflows/WorkflowsNavigator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { buildWorkflowNavigation } from "@/lib/workflows/navigation";

import {
  workflowsNavigatorRuns,
  workflowsNavigatorSaved,
  workflowsNavigatorStates,
  workflowsNavigatorTitles,
} from "../../../src/ui/workflows-navigator.states";

const titles = workflowsNavigatorTitles;

function tagParts() {
  for (const { id, props } of workflowsNavigatorStates) {
    const root = document.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!root) continue;
    root.setAttribute("data-testid", id);
    const input = root.querySelector("input");
    input?.setAttribute("data-testid", `${id}-search`);
    root.querySelector("button")?.setAttribute("data-testid", `${id}-new`);
    const nav = buildWorkflowNavigation(props.empty ? [] : workflowsNavigatorRuns, props.empty ? [] : workflowsNavigatorSaved, input?.value ?? "", (sessionId) => {
      const owner = titles(sessionId);
      return owner.deleted ? "" : owner.title ?? "";
    });
    const sections = [...root.querySelectorAll("section")];
    let at = 0;
    const tagSection = (part: string) => {
      const section = sections[at++];
      section?.setAttribute("data-testid", `${id}-${part}`);
      return section;
    };
    const tagRuns = (section: Element | undefined, runs: { id: string }[]) => {
      if (!section) return;
      [...section.querySelectorAll(":scope > button")].forEach((button, index) => {
        if (runs[index]) button.setAttribute("data-testid", `${id}-run-${runs[index].id}`);
      });
    };
    if (nav.needsYou.length > 0) tagRuns(tagSection("needs-you"), nav.needsYou);
    if (nav.running.length > 0) tagRuns(tagSection("running"), nav.running);
    if (nav.saved.length > 0) {
      const section = tagSection("saved");
      [...(section?.querySelectorAll(":scope > div") ?? [])].slice(1).forEach((row, index) => {
        const workflow = nav.saved[index];
        if (!workflow) return;
        row.setAttribute("data-testid", `${id}-saved-${workflow.name}`);
        const buttons = row.querySelectorAll("button");
        buttons[0]?.setAttribute("data-testid", `${id}-saved-${workflow.name}-open`);
        buttons[1]?.setAttribute("data-testid", `${id}-saved-${workflow.name}-run`);
      });
    }
    if (nav.history.length > 0) {
      const section = tagSection("history");
      [...(section?.querySelectorAll(":scope > div") ?? [])].slice(1).forEach((groupRoot, index) => {
        const group = nav.history[index];
        if (!group) return;
        groupRoot.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-group-${group.name}`);
        const list = groupRoot.querySelector(":scope > div");
        const buttons = [...(list?.querySelectorAll(":scope > button") ?? [])];
        buttons.filter((button) => button.hasAttribute("title")).forEach((button, runIndex) => {
          const run = group.runs[runIndex];
          if (run) button.setAttribute("data-testid", `${id}-run-${run.id}`);
        });
        buttons.filter((button) => !button.hasAttribute("title")).forEach((button) => button.setAttribute("data-testid", `${id}-group-${group.name}-more`));
      });
    }
  }
}

function Tagging() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagParts);
    tagParts();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function WorkflowsNavigatorFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {workflowsNavigatorStates.map(({ id, width, height, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
              <WorkflowsNavigator
                runs={props.empty ? [] : workflowsNavigatorRuns}
                saved={props.empty ? [] : workflowsNavigatorSaved}
                titles={titles}
                selection={props.selection}
                actionsAtRest={props.actionsAtRest}
                ownsHeader={props.ownsHeader === true}
                touch={props.touch}
                onSelectRun={() => undefined}
                onSelectSaved={() => undefined}
                onRunSaved={() => undefined}
                onNew={() => undefined}
              />
            </div>
          ))}
          <Tagging />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
