import { useLayoutEffect, useState, type CSSProperties } from "react";
import { OpenCode } from "@opencode/client";

import { MobileWorkspacePanel } from "@/apps/MobileWorkspacePanel";
import { WorkflowsPanel } from "@/components/chat/workflows/WorkflowsPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";
import { useI18nStore } from "@/lib/i18n/store";
import { useSavedWorkflowsStore } from "@/lib/workflows/saved";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";

import { agentDirectory, agentRowID, fixtureLocale, frameHeight, mobileWorkflowsPanelStates } from "../../../src/ui/mobile-workflows-panel.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({
  baseUrl: "https://sync.test",
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
    if (path.endsWith("/location")) return Response.json({ directory: "/workspace", project: { id: "fixture", directory: "/workspace", canonical: "/workspace" } });
    return Response.json(path.endsWith("/session/active") ? {} : { data: [] });
  },
});

function Frame({ state }: { state: (typeof mobileWorkflowsPanelStates)[number] }) {
  const { id, width, direction, directory } = state;
  const [left, setLeft] = useState(false);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, height: frameHeight, flexShrink: 0 }}>
      {left ? <div data-testid={`${id}-left`} style={{ height: "100%" }} /> : (
        <MobileWorkspacePanel onLeave={() => setLeft(true)}><WorkflowsPanel directory={directory} /></MobileWorkspacePanel>
      )}
    </div>
  );
}

function Panels() {
  const [ready, setReady] = useState(false);
  const { t } = useI18n();
  useLayoutEffect(() => {
    const ui = useUIStore.getState();
    const projects = useProjectsStore.getState();
    const session = useSessionUIStore.getState();
    const runs = useWorkflowRunsStore.getState();
    const blocking = useGlobalBlockingRequestsStore.getState();
    const saved = useSavedWorkflowsStore.getState();
    const i18n = useI18nStore.getState();
    const seededRuns = mobileWorkflowsPanelStates.flatMap(({ run }) => run ? [run] : []);

    useI18nStore.setState({ locale: fixtureLocale, dictionary: dict, loadingLocale: null });
    useUIStore.setState({ isMobile: true, agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useProjectsStore.setState({ projects: [] });
    useSessionUIStore.setState({
      currentSessionId: null,
      setCurrentSession: async (id) => { useSessionUIStore.setState({ currentSessionId: id }); },
    });
    useSavedWorkflowsStore.setState({ byDirectory: {}, load: async () => {} });
    useWorkflowRunsStore.setState({
      bySession: { "": { status: "ready", runs: seededRuns } },
      byDirectory: Object.fromEntries(mobileWorkflowsPanelStates.flatMap(({ directory }) => directory ? [[directory, "ready" as const]] : [])),
    });
    useGlobalBlockingRequestsStore.setState({
      bySession: new Map(seededRuns.map(({ id }) => [`ses_${id}`, {
        directory: agentDirectory,
        permissions: [{ id, sessionID: `ses_${id}`, action: "read", resources: [], save: [] }],
        forms: [],
        pages: [],
      }])),
    });
    setReady(true);

    return () => {
      useI18nStore.setState(i18n);
      useUIStore.setState(ui);
      useProjectsStore.setState(projects);
      useSessionUIStore.setState(session);
      useSavedWorkflowsStore.setState(saved);
      useWorkflowRunsStore.setState(runs);
      useGlobalBlockingRequestsStore.setState(blocking);
    };
  }, []);

  if (!ready) return null;
  const tagPanels = (root: HTMLElement) => {
    for (const { id } of mobileWorkflowsPanelStates) {
      const panel = root.querySelector(`[data-testid="${id}-frame"] > :first-child:not([data-testid$="-left"])`);
      if (!panel) continue;
      panel.setAttribute("data-testid", id);
      panel.children[0]?.setAttribute("data-testid", `${id}-header`);
      panel.children[1]?.setAttribute("data-testid", `${id}-body`);
      const agent = [...panel.querySelectorAll("button[title]")].find((button) => button.getAttribute("title") === t("workflows.panel.agent.answerInSession"));
      agent?.setAttribute("data-testid", agentRowID(id));
    }
  };
  const rowStyle = { display: "flex", alignItems: "flex-start", gap: 12 } satisfies CSSProperties;
  return (
    <div dir="ltr" className="bg-background text-foreground antialiased" style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <div style={rowStyle}>
        {mobileWorkflowsPanelStates.slice(0, 3).map((state) => <Frame key={state.id} state={state} />)}
      </div>
      <div style={rowStyle}>
        {mobileWorkflowsPanelStates.slice(3).map((state) => <Frame key={state.id} state={state} />)}
      </div>
      <Tagger apply={tagPanels} />
    </div>
  );
}

export function MobileWorkflowsPanelFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <SyncProvider sdk={sdk} directory="/workspace">
          <Panels />
        </SyncProvider>
      </TooltipProvider>
    </I18nProvider>
  );
}
