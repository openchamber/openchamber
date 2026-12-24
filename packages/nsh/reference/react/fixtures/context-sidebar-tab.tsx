import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { ContextPanelContent } from "@/components/layout/ContextSidebarTab";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";

import { CONTEXT_SIDEBAR_TAB_STATE_PARAM, contextSidebarTabStates } from "../../../src/ui/context-sidebar-tab.states";
import { Tag } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://context.test", fetch: () => new Promise<Response>(() => {}) });
const state = contextSidebarTabStates.find((candidate) => candidate.id === new URLSearchParams(window.location.search).get(CONTEXT_SIDEBAR_TAB_STATE_PARAM))
  ?? contextSidebarTabStates[0];

export function ContextPanelContentFixture() {
  useState(() => {
    useProjectsStore.setState({ projects: [{ id: "repo", path: "/repo" }], activeProjectId: "repo" });
    useSessionUIStore.setState({ currentSessionId: state?.sessionId ?? null, currentSessionDirectory: "/repo" });
    return true;
  });
  if (!state) return null;
  return (
    <SyncProvider sdk={sdk} directory="/repo">
      <I18nProvider>
        <TooltipProvider>
          <div style={{ padding: 16 }}>
            <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <Tag id={state.id}>
                <ContextPanelContent visible />
              </Tag>
            </div>
          </div>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
