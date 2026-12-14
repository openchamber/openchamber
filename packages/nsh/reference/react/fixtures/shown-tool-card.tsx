import * as React from "react";
import { OpenCode } from "@opencode/client";

import { ShownToolCard } from "@/components/chat/message/parts/ShownToolCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { directory, secretFields, sessionId, shownToolCardStates, shownToolPart, workflowRun } from "../../../src/ui/shown-tool-card.states";
import { Tagger } from "./tag";

type State = typeof shownToolCardStates[number];
const sdk = OpenCode.make({ baseUrl: "http://fixture.test", fetch: () => new Promise<Response>(() => {}) });
const apis = createWebAPIs();

function Card({ state }: { state: State }) {
  const { t } = useI18n();
  const part = shownToolPart(state);
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    useDirectoryStore.setState({ currentDirectory: directory });
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useWorkflowRunsStore.setState({ bySession: { [sessionId]: { status: "ready", runs: [workflowRun] } } });
    if (state.id === "secret-run" || state.id === "secret-forget") {
      useGlobalBlockingRequestsStore.setState({
        bySession: new Map([[sessionId, { directory, permissions: [], forms: [], pages: [{ id: part.callID, sessionID: sessionId, title: "Photo service" }] }]]),
      });
    }
    const fetchBefore = globalThis.fetch;
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname === "/api/openchamber/secret/fields") return Response.json(secretFields(state.id));
      if (url.pathname === "/api/openchamber/secret/answer") return new Response(null, { status: 204 });
      if (url.pathname.startsWith("/api/") && url.pathname.includes("workflow")) return Response.json({ ok: true });
      return fetchBefore(input, init);
    }, fetchBefore);
    setReady(true);
    return () => { globalThis.fetch = fetchBefore; };
  }, [part.callID, state.id]);
  const tag = React.useCallback((root: HTMLElement) => {
    const frame = root.querySelector('[data-testid="card-frame"]');
    const card = frame?.firstElementChild;
    card?.setAttribute("data-testid", state.id);
    if (state.id === "workflow") {
      for (const button of card?.querySelectorAll("button") ?? []) {
        if (button.textContent?.trim() === t("chat.workflow.action.run")) button.setAttribute("data-testid", "workflow-approve");
      }
    }
    if (state.id === "images") card?.querySelector("button")?.setAttribute("data-testid", "images-image-0-download");
  }, [state.id, t]);
  return <>
    <div data-testid="card-frame" dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.narrow ? 280 : 520 }}>
      {ready ? <ShownToolCard part={part} /> : null}
    </div>
    <Tagger apply={tag} />
  </>;
}

function Fixture({ state }: { state: State }) {
  React.useState(() => { if (state.rtl) useI18nStore.getState().setLocale("ar"); });
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={apis}>
          <SyncProvider sdk={sdk} directory={directory}><Card state={state} /></SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}

export function ShownToolCardFixture() {
  return <Fixture state={shownToolCardStates[0]} />;
}

export const shownToolCardVariants = shownToolCardStates.slice(1).map((state) => (
  [`shown-tool-card-${state.id}`, () => <Fixture state={state} />] as const
));
