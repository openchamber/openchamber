import { useLayoutEffect, useState } from "react";

import { useApprovalFooter } from "@/components/chat/timeline/useApprovalFooter";
import { opencodeClient } from "@/lib/opencode/client";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { approvalFooterDirectory, approvalFooterStates } from "../../../src/ui/use-approval-footer.states";

function FooterFrame({ state }: { state: (typeof approvalFooterStates)[number] }) {
  const { id, width, direction, sessionKey, directory, baseDisplayMessages, trailingStreamingEntry, footer } = state;
  const contents = useApprovalFooter(sessionKey, directory, baseDisplayMessages, trailingStreamingEntry, footer === undefined ? undefined : (
    <div data-testid={id} className="bg-muted text-start text-[14px] leading-[20px]">{footer}</div>
  ));
  return <div data-testid={`${id}-frame`} dir={direction} className="bg-background p-2" style={{ width }}>{contents}</div>;
}

export function ApprovalFooterFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:use-approval-footer";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => approvalFooterDirectory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => {
    const { bySession } = useWorkflowRunsStore.getState();
    const sessions = Object.fromEntries(approvalFooterStates.map(({ sessionKey }) => [sessionKey, { status: "ready" as const, runs: [] }]));
    useWorkflowRunsStore.setState({ bySession: { ...bySession, ...sessions } });
    return () => {
      useWorkflowRunsStore.setState({ bySession });
      sync.messageLoader.dispose();
      sync.childStores.disposeAll();
    };
  }, [sync]);

  return (
    <SyncRuntimeContext.Provider value={sync}>
      <div className="flex flex-col items-start gap-3 p-4">
        {approvalFooterStates.map((state) => <FooterFrame key={state.id} state={state} />)}
      </div>
    </SyncRuntimeContext.Provider>
  );
}
