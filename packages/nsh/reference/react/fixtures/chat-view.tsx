import { useLayoutEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ChatView } from "@/components/views/ChatView";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { useI18n } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import {
  chatViewColumnStates,
  chatViewCurrentSession,
  chatViewDirectory,
  chatViewErrorState,
  chatViewRecoveredID,
  chatViewSwitchID,
  chatViewSwitchLabel,
  recoveredChatViewPin,
} from "../../../src/ui/chat-view.states";
import { LogoProviders } from "./openchamber-logo";

const column = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 } as const;

function ChatViewFrames() {
  const { t } = useI18n();
  const [switched, setSwitched] = useState(false);
  const error = chatViewErrorState;
  return (
    <div dir="ltr" className="flex items-start gap-3 bg-background p-4 text-foreground antialiased">
      <div style={column}>
        <Button data-testid={chatViewSwitchID} variant="ghost" size="sm" disabled={switched} onClick={() => setSwitched(true)}>
          {t(chatViewSwitchLabel)}
        </Button>
        <div data-testid={switched ? chatViewRecoveredID : error.id} dir={error.direction}
          style={{ width: error.width, height: error.height }}>
          <ChatView pinnedSession={switched ? recoveredChatViewPin : error.props.pinnedSession} />
        </div>
      </div>
      <div style={column}>
        {chatViewColumnStates.map(({ id, width, height, direction, props }) => (
          <div key={id} data-testid={id} dir={direction} style={{ width, height }}>
            <ChatView {...props} registerParentSessionBack={props.readOnly ? () => undefined : undefined} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChatViewFixture() {
  const [ready, setReady] = useState(false);
  const [apis] = useState(createWebAPIs);
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    return {
      childStores,
      runtimeKey,
      directory: chatViewDirectory,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => chatViewDirectory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => {
    const { currentSessionId, currentSessionDirectory, newSessionDraft } = useSessionUIStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    useSessionUIStore.setState({
      currentSessionId: chatViewCurrentSession,
      currentSessionDirectory: chatViewDirectory,
      newSessionDraft: { ...newSessionDraft, open: false },
    });
    useI18nStore.setState({ locale: "ar", dictionary: dict });
    setReady(true);
    return () => {
      useSessionUIStore.setState({ currentSessionId, currentSessionDirectory, newSessionDraft });
      useI18nStore.setState({ locale, dictionary });
      sync.messageLoader.dispose();
    };
  }, [sync]);

  return ready ? (
    <LogoProviders>
      <RuntimeAPIProvider apis={apis}>
        <SyncRuntimeContext.Provider value={sync}>
          <SyncContext.Provider value={sync}>
            <TooltipProvider><ChatViewFrames /></TooltipProvider>
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </RuntimeAPIProvider>
    </LogoProviders>
  ) : null;
}
