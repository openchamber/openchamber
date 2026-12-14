import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { WorkflowLiveColumn } from "@/components/chat/workflows/WorkflowLiveColumn";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";

import { message, messageID, parts, sessionID, workDirectory, workflowLiveState } from "../../../src/ui/workflow-live-column.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = workflowLiveState(new URLSearchParams(location.search).get("state") ?? "");
const pending = () => new Promise<Response>(() => undefined);
const sdk = OpenCode.make({ baseUrl: "https://workflow-fixture.test", fetch: pending });

function Column() {
  const [selected, select] = useState(state.selected);
  const [mounted, setMounted] = useState(false);
  const store = useDirectoryStore(workDirectory);
  useLayoutEffect(() => {
    const previous = useGlobalBlockingRequestsStore.getState();
    const original = globalThis.fetch;
    if (state.trail) store.setState({ message: { [sessionID]: [message] }, part: { [messageID]: parts } });
    if (state.wait) useGlobalBlockingRequestsStore.setState({ bySession: new Map([[sessionID, {
      directory: workDirectory, permissions: state.wait === "permission" ? [{ id: "permission", sessionID, action: "read", resources: [], save: [] }] : [],
      forms: state.wait === "question" ? [{ id: "form", sessionID, title: "Continue?" }] : [], pages: [],
    }]]) });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname.includes("/api/openchamber/workflows/") || url.pathname.includes(`/session/${sessionID}`)) return pending();
      return original(input, init);
    };
    setMounted(true);
    return () => { useGlobalBlockingRequestsStore.setState(previous); globalThis.fetch = original; };
  }, [store]);
  return (
    <div data-testid={state.id} dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width, height: 420, display: "flex", flexDirection: "column" }}>
      {mounted ? <WorkflowLiveColumn run={state.run} directory={workDirectory} selected={selected} onSelect={select} /> : null}
    </div>
  );
}

export function WorkflowLiveColumnFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <SyncProvider sdk={sdk} directory={workDirectory}>
          <div style={{ padding: 16 }}>
            <Column />
            <Tagger apply={(root) => {
              const scope = root.querySelector(`[data-testid="${state.id}"]`);
              const buttons = [...scope?.querySelectorAll("button") ?? []];
              const { dictionary } = useI18nStore.getState();
              for (const agent of state.run.agents) {
                buttons.find((button) => button.textContent?.includes(agent.label))?.setAttribute("data-testid", `${state.id}-column-lane-${agent.key}`);
              }
              buttons.find((button) => button.textContent?.trim() === dictionary["workflows.panel.live.back"])?.setAttribute("data-testid", `${state.id}-column-back`);
            }} />
            <PortalsInFixture />
          </div>
        </SyncProvider>
      </TooltipProvider>
    </I18nProvider>
  );
}
