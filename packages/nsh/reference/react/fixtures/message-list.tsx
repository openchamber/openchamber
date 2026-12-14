import { useEffect, useRef, useState } from "react";

import MessageList from "@/components/chat/MessageList";
import type { MessageListHandle } from "@/components/chat/MessageList";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  messageListDirectory, messageListFooterText, messageListHeaderText, messageListSession, messageListState,
} from "../../../src/ui/message-list.states";
import type { MessageListState } from "../../../src/ui/message-list.states";
import { Tagger } from "./tag";

const web = createWebAPIs();

function tag(root: HTMLElement, id: string, state: MessageListState) {
  const frame = root.querySelector(`[data-testid="${id}-frame"]`);
  frame?.querySelector("[data-transcript]")?.setAttribute("data-testid", id);
  frame?.querySelector(".oc-transcript-content > :first-child")?.setAttribute("data-testid", `${id}-header`);
  frame?.querySelector('[data-list-row="footer"]')?.setAttribute("data-testid", `${id}-footer`);
  for (const { info } of state.messages) {
    frame?.querySelector(`[data-message-id="${info.id}"]:not([data-message-slice])`)?.setAttribute("data-testid", `${id}-message-${info.id}`);
  }
}

function FixtureList({ state }: { state: MessageListState }) {
  const { id } = state;
  const handle = useRef<MessageListHandle>(null);
  const [atEnd, setAtEnd] = useState(true);
  const first = state.messages[0]?.info.id ?? "missing";
  return (
    <div data-testid="fixture" className="self-start bg-background text-foreground">
      <Tagger apply={(root) => tag(root, id, state)} />
      <div className="flex items-center">
        <Button data-testid={`${id}-jump-first`} size="xs" variant="ghost" onClick={() => handle.current?.scrollToMessageId(first)}>Jump to first</Button>
        <Button data-testid={`${id}-jump-missing`} size="xs" variant="ghost" onClick={() => handle.current?.scrollToMessageId("missing")}>Jump to missing</Button>
        <Button data-testid={`${id}-jump-end`} size="xs" variant="ghost" onClick={() => handle.current?.scrollToBottom()}>Jump to end</Button>
        <Button data-testid={`${id}-capture`} size="xs" variant="ghost" onClick={() => handle.current?.captureViewportAnchor()}>Capture anchor</Button>
        <div data-testid={atEnd ? `${id}-at-end` : `${id}-away`}><span>{atEnd ? "At end" : "Scrolled up"}</span></div>
      </div>
      <div data-testid={`${id}-frame`} dir={state.direction} className="relative flex flex-col" style={{ width: state.width, height: state.height }}>
        <MessageList
          ref={handle}
          sessionKey={messageListSession}
          directory={messageListDirectory}
          messages={state.messages}
          sessionIsWorking={Boolean(state.working)}
          activeStreamingMessageId={state.streamingId ?? null}
          activeStreamingPhase={state.streamingId ? "streaming" : null}
          retryOverlay={state.retry ?? null}
          isLoadingOlder={false}
          stickyUserHeader={state.sticky}
          endPinningReleased={Boolean(state.released)}
          onIsAtEndChange={setAtEnd}
          listHeader={state.header ? <div data-testid={`${id}-header-content`} className="flex h-12 items-center justify-center"><span className="text-sm text-muted-foreground">{messageListHeaderText}</span></div> : undefined}
          listFooter={state.footer ? <div data-testid={`${id}-footer-content`} className="flex h-10 items-center justify-center"><span className="text-sm text-muted-foreground">{messageListFooterText}</span></div> : undefined}
          scrollContainerProps={{ className: "min-h-0 flex-1 overflow-y-auto", tabIndex: 0 }}
        />
      </div>
    </div>
  );
}

export function MessageListFixture() {
  const [state] = useState(() => messageListState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1)));
  const [ready, setReady] = useState(!state.locale);
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    useUIStore.setState({ stickyUserHeader: true, userMessageRenderingMode: "plain" });
    useSessionUIStore.setState({ currentSessionId: messageListSession, currentSessionDirectory: messageListDirectory });
    childStores.ensureChild(messageListDirectory, { bootstrap: false }).setState({ sessionStatusReady: true });
    return {
      childStores, runtimeKey, sdk: opencodeClient,
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      currentDirectory: { get: () => messageListDirectory, subscribe: () => () => {} },
    };
  });
  useEffect(() => {
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
  }, [state]);
  return (
    <RuntimeAPIContext.Provider value={web}>
      <I18nProvider>
        <ThemeSystemProvider>
          <TooltipProvider>
            <SyncRuntimeContext.Provider value={runtime}>
              <SyncContext.Provider value={{ ...runtime, directory: messageListDirectory }}>
                {ready ? <FixtureList state={state} /> : null}
              </SyncContext.Provider>
            </SyncRuntimeContext.Provider>
          </TooltipProvider>
        </ThemeSystemProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>
  );
}
