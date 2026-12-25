import { cleanup } from "nsh";

import { resolvePlanRequestOwner } from "@/hooks/useProjectContextOwner";
import { registerBrowserCloser, registerBrowserOpener } from "@/lib/browser/controlClient";
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { resolveProjectContextId } from "@/lib/projectContextApi";
import { useViewedNodePlan } from "@/lib/viewedNodePlan";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { browserPreviewAvailable } from "../lib/browser/preview-availability";
import { wakeBrowserTab } from "./browser/live-tabs";

function answerBrowserRequests(shownDirectory: () => string | null): void {
  cleanup(registerBrowserCloser((directory, tabId) => {
    const ui = useUIStore.getState();
    const tab = ui.contextPanelByDirectory[directory]?.tabs.find((entry) => entry.id === tabId);
    if (tab?.mode !== "browser") return false;
    ui.closeContextPanelTab(directory, tabId);
    return true;
  }));
  if (!browserPreviewAvailable) return;
  cleanup(registerBrowserOpener((url, context, options) => {
    const directory = normalizeContextPanelDirectoryKey(context.directory ?? shownDirectory() ?? "");
    if (!directory) return null;
    const tabId = useUIStore.getState().openAgentBrowserTab(directory, url, context.sessionId, options);
    if (tabId) wakeBrowserTab(directory, tabId);
    return tabId;
  }));
}

export function followOpenRequests(shownDirectory: () => string | null, options: { panelPage: boolean }): void {
  cleanup(subscribeOpenchamberEvents((event) => {
    if (event.type === "plan-open-request" && event.nodePlan && event.sessionId && event.directory) {
      const { directory, sessionId, title } = event;
      useViewedNodePlan.setState({ plan: { ...event.nodePlan, directory, sessionId, title } });
      if (!options.panelPage) useUIStore.getState().openContextPanelTab(directory, { mode: "notes" });
      return;
    }
    if (options.panelPage || (event.type !== "file-open-request" && event.type !== "plan-open-request")) return;
    const directory = event.directory ?? shownDirectory();
    if (!directory) return;
    if (event.type === "file-open-request") {
      useUIStore.getState().openContextFile(directory, event.path);
      return;
    }
    const project = resolvePlanRequestOwner(directory, event.projectId);
    if (project) useUIStore.getState().openProjectKnowledgePlan(directory, resolveProjectContextId(project), event.planId);
  }));
  if (!options.panelPage) answerBrowserRequests(shownDirectory);
}
