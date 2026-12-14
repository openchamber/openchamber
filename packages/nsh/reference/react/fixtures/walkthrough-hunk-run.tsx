import { useEffect, useState } from "react";

import { WalkthroughHunkRun } from "@/components/views/walkthrough/WalkthroughHunkRun";
import { DiffWorkerProvider } from "@/contexts/DiffWorkerProvider";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { walkthroughHunkRunStates } from "../../../src/ui/walkthrough-hunk-run.states";
import { LogoProviders } from "./openchamber-logo";

export function WalkthroughHunkRunFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:walkthrough-hunk-run";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "", subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useEffect(() => () => sync.messageLoader.dispose(), [sync]);

  return (
    <LogoProviders>
      <SyncRuntimeContext.Provider value={sync}>
        <DiffWorkerProvider>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {walkthroughHunkRunStates.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} lang={direction === "rtl" ? "ar" : "en"} data-testid={id} style={{ width }}>
                <WalkthroughHunkRun {...props} registerFindViewerRef={() => {}} onFindWordRequest={() => {}} />
              </div>
            ))}
          </div>
        </DiffWorkerProvider>
      </SyncRuntimeContext.Provider>
    </LogoProviders>
  );
}
