import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import ToolPart from "@/components/chat/message/parts/ToolPart";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { toolPartStates } from "../../../src/ui/tool-part.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://tool-part.test", fetch: () => new Promise<Response>(() => {}) });
const api = createWebAPIs();

function ToolPartFrame({ state }: { state: (typeof toolPartStates)[number] }) {
  const [open, setOpen] = useState(state.expanded);
  return (
    <div data-testid={state.id} style={{ width: state.width }} dir={state.direction}>
      <ToolPart
        part={state.part}
        isExpanded={open}
        isMobile={state.mobile}
        failureReason={state.failureReason}
        onToggle={() => setOpen((previous) => !previous)}
        onShowPopup={() => {}}
      />
    </div>
  );
}

export function ToolPartFixture() {
  return (
    <LogoProviders>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory="/workspace">
            <ChatColumnSessionContext.Provider value={{ sessionId: "ses_tool_fixture", directory: "/workspace" }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
                {toolPartStates.map((state) => <ToolPartFrame key={state.id} state={state} />)}
              </div>
              <Tagger apply={(root) => {
                for (const { id } of toolPartStates) {
                  root.querySelector(`[data-testid="${id}"] [role="button"]`)?.setAttribute("data-testid", `${id}-row`);
                }
              }} />
            </ChatColumnSessionContext.Provider>
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </LogoProviders>
  );
}
