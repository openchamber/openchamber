import { useState } from "react";

import { WorkStatusMcpSection } from "@/components/chat/work-status/WorkStatusMcpSection";
import { WorkStatusTouchContext } from "@/components/chat/work-status/touchContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { opencodeClient } from "@/lib/opencode/client";
import { useMcpStore } from "@/stores/useMcpStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { mcpSectionState, mcpServer } from "../../../src/ui/work-status-mcp-section.states";
import { LogoProviders } from "./openchamber-logo";
import { Tag, Tagger } from "./tag";

function tagRows(root: HTMLElement) {
  const section = root.querySelector('[data-work-status-section="mcp"]');
  section?.querySelector("button[aria-expanded]")?.setAttribute("data-testid", "mcp-section-trigger");
  section?.querySelector('[role="switch"][aria-label="Toggle docs"]')?.setAttribute("data-testid", "mcp-section-docs-switch");
  for (const button of section?.querySelectorAll("button") ?? []) {
    if (button.textContent?.trim() === "Sign in") button.setAttribute("data-testid", "mcp-section-docs-signin");
    if (button.textContent?.trim() === "Failed") button.setAttribute("data-testid", "mcp-section-reports-retry");
    if (button.textContent?.trim() === "Complete") button.setAttribute("data-testid", "mcp-section-auth-complete");
  }
}

export function WorkStatusMcpSectionFixture() {
  const state = mcpSectionState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  useState(() => {
    const directory = state.selectedDirectory ?? state.preparedChatDirectory ?? null;
    useUIStore.setState({ workStatusExpandedSections: { mcp: !state.collapsed } });
    if (state.preparedChatDirectory !== undefined) {
      const draft = useSessionUIStore.getState().newSessionDraft;
      useSessionUIStore.setState({
        newSessionDraft: { ...draft, open: true, target: "chat", preparedChatDirectory: state.preparedChatDirectory },
        prepareChatDraftDirectory: async () => {
          if (!state.preparedChatDirectory) throw new Error("Cannot create Chat directory");
          return state.preparedChatDirectory;
        },
      });
    }
    useMcpStore.setState({
      byDirectory: directory ? { [directory]: state.servers } : {},
      ensureFresh: async () => undefined,
      setEnabled: async (name, enabled, target) => {
        if (!target) return;
        if (state.rejectToggle) throw new Error("Server refused to start");
        useMcpStore.setState(({ byDirectory }) => ({ byDirectory: { ...byDirectory, [target]: { ...byDirectory[target], [name]: mcpServer(name, { status: enabled ? "connected" : "disabled" }) } } }));
      },
      connect: async (name, target) => {
        if (target) await useMcpStore.getState().setEnabled(name, true, target);
      },
    });
    const sdk = opencodeClient.getSdkClient();
    opencodeClient.getScopedSdkClient = () => sdk;
    sdk.integration.list = async () => {
      if (state.oauth === "unavailable") throw new Error("offline");
      return { location: { directory: directory ?? "" }, data: [{ id: "mcp_docs", name: "docs", metadata: { source: "mcp" }, methods: state.oauth === "multiple" ? [{ id: "mcp_docs", type: "oauth", label: "Browser" }, { id: "mcp_docs_device", type: "oauth", label: "Device code" }] : [{ id: "mcp_docs", type: "oauth", label: "docs" }], connections: [] }] };
    };
    sdk.integration.oauth.connect = async () => ({ location: { directory: directory ?? "" }, data: { attemptID: "fixture-attempt", mode: "code", url: "", instructions: "", time: { created: 0, expires: 0 } } });
    sdk.integration.oauth.complete = async () => undefined;
    sdk.integration.oauth.cancel = async () => undefined;
  });
  return (
    <LogoProviders>
      <TooltipProvider>
        <WorkStatusTouchContext.Provider value={state.touch ?? false}>
          <Tagger apply={tagRows} />
          <div data-testid="mcp-section-frame" dir={state.direction ?? "ltr"} style={{ width: state.width ?? 400, padding: 16 }}>
            <Tag id="mcp-section"><WorkStatusMcpSection sessionId={state.selectedDirectory ? "session" : null} directory={state.selectedDirectory ?? null} /></Tag>
          </div>
        </WorkStatusTouchContext.Provider>
      </TooltipProvider>
    </LogoProviders>
  );
}
