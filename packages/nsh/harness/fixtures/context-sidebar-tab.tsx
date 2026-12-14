import { host, View } from "nsh";

import { ContextPanelContent, type ContextPanelContentProps } from "../../src/ui/context-sidebar-tab";
import { CONTEXT_SIDEBAR_TAB_STATE_PARAM, contextSidebarTabStates } from "../../src/ui/context-sidebar-tab.states";

const populated: ContextPanelContentProps["sessionMessages"] = [{
  info: {
    id: "answer", sessionID: "ses_context", role: "assistant", time: { created: 1, completed: 2 },
    modelID: "fixture", providerID: "fixture", agent: "build", cost: 0,
    tokens: { input: 128, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
  },
  parts: [{ id: "answer-part", sessionID: "ses_context", messageID: "answer", type: "text", text: "An example answer." }],
}];

export function ContextPanelContentFixture() {
  const state = contextSidebarTabStates.find((candidate) => candidate.id === host.params[CONTEXT_SIDEBAR_TAB_STATE_PARAM]) ?? contextSidebarTabStates[0];
  if (!state) return null;
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground antialiased">
      <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
        <ContextPanelContent testID={state.id} currentSessionId={state.sessionId} sessions={[]} sessionMessages={
          host.params.messages === "pending" ? null : host.params.messages === "populated" ? populated : []
        } />
      </View>
    </View>
  );
}
