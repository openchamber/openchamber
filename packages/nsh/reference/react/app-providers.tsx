import { useState, type ReactNode } from "react";

import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../web/src/api/index";
import { LogoProviders } from "./fixtures/openchamber-logo";

const DIRECTORY = "/workspace";
const SERVER_PATH = /^\/(api|auth|health)(\/|$)/;

function silenceServer() {
  const send = window.fetch;
  window.fetch = (input, init) => {
    const { origin, pathname } = new URL(input instanceof Request ? input.url : input, location.href);
    return origin === location.origin && SERVER_PATH.test(pathname) ? new Promise(() => undefined) : send(input, init);
  };
}

function createAppContexts() {
  silenceServer();
  const childStores = new ChildStoreManager();
  childStores.ensureChild(DIRECTORY, { bootstrap: false });
  const runtimeKey = getRuntimeKey();
  const runtime = {
    childStores,
    runtimeKey,
    sdk: opencodeClient.getSdkClient(),
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    currentDirectory: { get: () => DIRECTORY, subscribe: () => () => undefined },
  };
  return { apis: createWebAPIs(), runtime, system: { ...runtime, directory: DIRECTORY } };
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [{ apis, runtime, system }] = useState(createAppContexts);
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={apis}>
        <SyncRuntimeContext.Provider value={runtime}>
          <SyncContext.Provider value={system}>{children}</SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}
