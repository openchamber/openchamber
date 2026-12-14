import { useLayoutEffect, useState } from "react";

import { WorkStatusGoalRow } from "@/components/chat/work-status/WorkStatusGoalRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { GOAL_DIRECTORY, goalSession, workStatusGoalRowStates } from "../../../src/ui/work-status-goal-row.states";
import { Tag } from "./tag";

useUIStore.setState({ sessionGoalEnabled: true });

export function WorkStatusGoalRowFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:work-status-goal-row";
    childStores.ensureChild(GOAL_DIRECTORY, { bootstrap: false }).setState({
      session: workStatusGoalRowStates.map((state) => goalSession(state.id, state.goal)),
    });
    return {
      childStores,
      runtimeKey,
      directory: GOAL_DIRECTORY,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => GOAL_DIRECTORY, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <SyncRuntimeContext.Provider value={sync}>
          <SyncContext.Provider value={sync}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {workStatusGoalRowStates.map((state) => (
                <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                  <Tag id={state.id}>
                    <WorkStatusGoalRow sessionId={state.id} directory={GOAL_DIRECTORY} />
                  </Tag>
                </div>
              ))}
            </div>
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
