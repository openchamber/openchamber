import * as React from "react";

import { loadMarkdownRendererModule } from "@/components/chat/markdownRendererLoader";
import { WorkflowStructuredResult } from "@/components/chat/workflows/WorkflowStructuredResult";
import { I18nProvider } from "@/lib/i18n";

import { workflowStructuredResultStates } from "../../../src/ui/workflow-structured-result.states";
import { EmptySyncRuntime } from "./workflow-answer-block";

function tag(root: HTMLElement) {
  for (const state of workflowStructuredResultStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    frame.firstElementChild?.setAttribute("data-wsr", "");
    for (const section of Array.from(frame.querySelectorAll("section"))) {
      const names: string[] = [];
      let current: Element | null = section;
      while (current) {
        if (current.tagName === "SECTION") names.unshift(current.querySelector(":scope > h4 > span:not(.font-normal)")?.textContent ?? "");
        current = current.parentElement;
      }
      section.setAttribute("data-testid", `${state.id}-section-${names.join("/")}`);
    }
    for (const table of Array.from(frame.querySelectorAll("table"))) {
      const sectionID = table.closest("section")?.getAttribute("data-testid");
      const id = sectionID ? sectionID.replace("-section-", "-table-") : `${state.id}-table-root`;
      table.setAttribute("data-testid", id);
      Array.from(table.querySelectorAll("tbody > tr")).filter((row) => !row.querySelector("td[colspan]"))
        .forEach((row, index) => {
          row.setAttribute("data-testid", `${id}-row-${index}`);
          row.querySelector("button")?.setAttribute("data-testid", `${id}-row-${index}-toggle`);
        });
    }
    for (const card of Array.from(frame.querySelectorAll("div.oc-tile.gap-1:first-child"))) {
      const sectionID = card.closest("section")?.getAttribute("data-testid");
      if (state.narrow) card.parentElement?.setAttribute("data-testid", sectionID ? sectionID.replace("-section-", "-table-") : `${state.id}-table-root`);
    }
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function WorkflowStructuredResultFixture() {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    void loadMarkdownRendererModule().then(() => setReady(true));
  }, []);
  return (
    <I18nProvider>
      <EmptySyncRuntime>
        <Tagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 24, padding: 16 }}>
          {ready && workflowStructuredResultStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", flexDirection: "column", width: state.width }}>
              <WorkflowStructuredResult node={state.node} narrow={state.narrow} />
            </div>
          ))}
        </div>
      </EmptySyncRuntime>
    </I18nProvider>
  );
}
