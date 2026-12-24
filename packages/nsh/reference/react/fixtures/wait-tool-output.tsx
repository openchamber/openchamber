import { useLayoutEffect, useState } from "react";

import { PrWatchedBody, WaitListedBody, WaitStartedBody } from "@/components/chat/message/parts/WaitToolOutput";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { waitToolOutputStates } from "../../../src/ui/wait-tool-output.states";
import { Tagger, tagTextsWithoutRoom } from "./tag";

function setupSync() {
  const childStores = new ChildStoreManager();
  const runtimeKey = "reference:wait-tool-output";
  return {
    childStores,
    runtimeKey,
    directory: "",
    sdk: opencodeClient.getSdkClient(),
    currentDirectory: { get: () => "", subscribe: () => () => undefined },
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  };
}

export function WaitToolOutputFixture() {
  const [sync] = useState(setupSync);
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <SyncRuntimeContext.Provider value={sync}>
        <SyncContext.Provider value={sync}>
        <Tagger apply={tagTextsWithoutRoom} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {waitToolOutputStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <div data-testid={state.id} className="flex min-w-0 flex-col gap-1.5">
                {state.body === "watched" ? (
                  <PrWatchedBody data={state.data} />
                ) : state.body === "started" ? (
                  <WaitStartedBody data={state.data} />
                ) : (
                  <WaitListedBody data={state.data} />
                )}
              </div>
            </div>
          ))}
        </div>
        </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
