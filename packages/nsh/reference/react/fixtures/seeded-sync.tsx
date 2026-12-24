import { useLayoutEffect, useState, type ReactNode } from "react";

import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";
import type { State } from "@/sync/types";
export function SeededSync({ name, directory, state, children }: { name: string; directory: string; state: Partial<State>; children: ReactNode }) {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager({ seedsSessions: () => false });
    const runtimeKey = `reference:${name}`;
    childStores.ensureChild(directory, { bootstrap: false }).setState({ ...state, status: "complete" });
    return {
      childStores,
      runtimeKey,
      directory,
      sdk: opencodeClient.getSdkClient(),
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
    };
  });
  useLayoutEffect(() => () => {
    sync.messageLoader.dispose();
    sync.childStores.disposeAll();
  }, [sync]);
  return (
    <SyncRuntimeContext.Provider value={sync}>
      <SyncContext.Provider value={sync}>{children}</SyncContext.Provider>
    </SyncRuntimeContext.Provider>
  );
}
