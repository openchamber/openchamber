import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { WorkflowRunView } from "@/components/chat/workflows/WorkflowRunView";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SyncProvider } from "@/sync/sync-context";

import { runDetailResponse, workflowRunViewState } from "../../../src/ui/workflow-run-view.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://workflow-view.test", fetch: async () => new Response(null, { status: 503 }) });
const labels = {
  Progress: "progress", Result: "result", Script: "script", "Run workflow": "approve", "Don't run": "decline", Stop: "stop", Resume: "resume",
  "Run again": "again", "More actions": "more", "Open session": "owner", "Delete run": "delete", "Copy result": "copy",
};

function tag(root: HTMLElement) {
  for (const part of root.querySelectorAll('button, [role="menuitem"]')) {
    const name = part.getAttribute("aria-label") ?? part.textContent?.trim();
    const label = Object.entries(labels).find(([key]) => key === name)?.[1];
    if (label) part.setAttribute("data-testid", `run-view-${label}`);
  }
  const dialog = root.querySelector('[role="alertdialog"], [role="dialog"]');
  for (const button of dialog?.querySelectorAll("button") ?? []) {
    if (button.textContent === "Delete") button.setAttribute("data-testid", "run-view-confirm-action");
    if (button.textContent === "Cancel") button.setAttribute("data-testid", "run-view-confirm-decline");
  }
}

export function WorkflowRunViewFixture() {
  const state = workflowRunViewState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  useState(() => {
    const fetchReal = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
      const prefix = `/api/openchamber/workflows/${state.run.id}`;
      if (path === prefix) {
        if (init?.method === "DELETE") return state.deleteFails ? Response.json({ error: "Could not delete the workflow run" }, { status: 503 }) : new Response(null, { status: 204 });
        if (state.noDetail) return new Promise<Response>(() => undefined);
        return state.detailFails ? new Response(null, { status: 503 }) : Response.json(runDetailResponse(state));
      }
      if (path.startsWith(`${prefix}/`) && init?.method === "POST") {
        return state.holdAction ? new Promise<Response>(() => undefined) : new Response(null, { status: 204 });
      }
      if (path.startsWith("/api/")) return new Response(null, { status: 503 });
      return fetchReal(input, init);
    };
  });
  return (
    <LogoProviders>
      <SyncProvider sdk={sdk} directory="/repo">
        <TooltipProvider>
          <PortalsInFixture />
          <Tagger apply={tag} />
          <div dir={state.direction ?? "ltr"} style={{ width: state.width ?? 720, height: 650, containerType: "inline-size" }}>
            <Tag id="run-view">
              <WorkflowRunView
                run={state.run}
                directory="/repo"
                savedDirectory="/repo"
                sessionId={state.otherOwner ? "other" : "owner"}
                titles={() => state.ownerDeleted ? { deleted: true } : { deleted: false, title: "Release planning" }}
                wide={state.wide}
                lead={null}
                onRunAgain={() => undefined}
              />
            </Tag>
          </div>
        </TooltipProvider>
      </SyncProvider>
    </LogoProviders>
  );
}
