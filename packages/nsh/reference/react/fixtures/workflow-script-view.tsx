import { useLayoutEffect, useState } from "react";
import { Toaster } from "sonner";

import { WorkflowScriptView } from "@/components/chat/workflows/WorkflowScriptView";
import { highlightLines } from "@/components/chat/markdown/highlightedCode";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18nStore } from "@/lib/i18n";

import { fixtureCode, workflowScriptViewStates } from "../../../src/ui/workflow-script-view.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag, Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, props } of workflowScriptViewStates) {
    if (!props.detail) continue;
    const frame = root.querySelector(`[data-testid="${id}"]`);
    if (!frame) continue;
    const header = frame.firstElementChild;
    header?.querySelector("button")?.setAttribute("data-testid", `${id}-copy`);
    header?.querySelector("[title]")?.setAttribute("data-testid", `${id}-path`);
    if (props.detail.saved && props.detail.saved.status !== "same") header?.nextElementSibling?.setAttribute("data-testid", `${id}-status`);
    const [args, logs] = frame.querySelectorAll("section");
    args?.setAttribute("data-testid", `${id}-args`);
    logs?.setAttribute("data-testid", `${id}-logs`);
    logs?.querySelector("h4 > span")?.setAttribute("data-testid", `${id}-log-count`);
    logs?.querySelector("p")?.setAttribute("data-testid", `${id}-log-empty`);
    logs?.querySelector("ol")?.setAttribute("data-testid", `${id}-log-list`);
    logs?.querySelectorAll("li").forEach((row, index) => row.setAttribute("data-testid", `${id}-log-${index}`));
    args?.querySelectorAll("dt").forEach((key, index) => key.setAttribute("data-testid", `${id}-key-${index}`));
    args?.querySelectorAll("dd").forEach((arg, index) => arg.setAttribute("data-testid", `${id}-arg-${index}`));
    const script = frame.lastElementChild;
    script?.setAttribute("data-testid", `${id}-script`);
    Array.from(script?.children ?? []).forEach((line, index) => line.setAttribute("data-testid", `${id}-script-line-${index}`));
  }
}

export function WorkflowScriptViewFixture() {
  const translated = new URLSearchParams(location.search).get("locale") === "ar";
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    void Promise.all([
      highlightLines(fixtureCode.replace(/\r\n?/g, "\n"), "javascript"),
      translated ? useI18nStore.getState().setLocale("ar") : undefined,
    ]).then(() => setReady(true));
  }, [translated]);
  return (
    <LogoProviders>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready && workflowScriptViewStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <WorkflowScriptView {...props} />
              </Tag>
            </div>
          ))}
        </div>
        <style>{`[data-testid="workflow-script-view-loading"] [data-busy-dots] > .invisible { visibility: visible; opacity: 0; }`}</style>
        <Tagger apply={tag} />
        <Toaster />
      </TooltipProvider>
    </LogoProviders>
  );
}
