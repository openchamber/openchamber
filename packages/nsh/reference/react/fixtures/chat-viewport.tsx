import { useMemo, useRef, useState } from "react";

import { ChatViewport } from "@/components/chat/column/ChatViewport";
import { usePromptRail } from "@/components/chat/column/usePromptRail";
import type { MessageListHandle } from "@/components/chat/MessageList";
import { createTimelineRevealGate } from "@/components/chat/timelineRevealGate";
import { Button } from "@/components/ui/button";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { useNotificationStore } from "@/sync/notification-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  chatViewportDirectory, chatViewportError, chatViewportFixtureState, chatViewportForm, chatViewportMessages, chatViewportRecap,
} from "../../../src/ui/chat-viewport.states";
import type { ChatViewportState } from "../../../src/ui/chat-viewport.states";
import { Tagger } from "./tag";

const directory = chatViewportDirectory;
const web = createWebAPIs();

function FixtureViewport({ state }: { state: ChatViewportState }) {
  const { t } = useI18n();
  const [session, setSession] = useState("viewport-original");
  const [loading, setLoading] = useState(state.history === "loading");
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageListRef = useRef<MessageListHandle>(null);
  const messages = useMemo(() => chatViewportMessages(state, session), [state, session]);
  const turnIds = useMemo(() => messages.filter(({ info }) => info.role === "user").map(({ info }) => info.id), [messages]);
  // As React's useColumnTurnNavigation does for ChatColumn; the fixture's prompts are all the user's own.
  const promptRail = usePromptRail({ renderedMessages: messages, turnIds, activeTurnId, sessionPromptsAreOwn: false });
  const [reveal] = useState(() => {
    const gate = createTimelineRevealGate();
    if (state.mode !== "pending") return { gate, release: null };
    gate.extendCap(10_000);
    return { gate, release: gate.hold() };
  });
  const { id } = state;
  return (
    <div className="self-start bg-background text-foreground">
      <div className="flex items-center">
        <Button data-testid={`${id}-switch`} size="xs" variant="ghost" onClick={() => setSession(session === "viewport-original" ? "viewport-next" : "viewport-original")}>Switch transcript</Button>
        {reveal.release ? <Button data-testid={`${id}-reveal`} size="xs" variant="ghost" onClick={reveal.release}>Reveal transcript</Button> : null}
      </div>
      <div data-testid={`${id}-frame`} dir={state.direction} style={{ width: state.width, height: state.height }}>
        <div
          data-testid={id}
          className="relative flex h-full min-h-0 flex-col"
          data-live-tail={state.busy || undefined}
          data-composer-bound={state.floatingComposer ? "" : undefined}
          data-composer-grown={state.occluded ? "" : undefined}
          ref={(node) => {
            if (!node || !state.floatingComposer) return;
            node.style.setProperty("--chat-composer-inset", state.busy ? "170px" : "124px");
            node.style.setProperty("--chat-composer-tail-inset", "204px");
          }}
        >
          <Tagger apply={(root) => {
            const frame = root.querySelector(`[data-testid="${id}"]`);
            frame?.querySelector('[data-scrollbar="chat"]')?.setAttribute("data-testid", `${id}-messages`);
            frame?.querySelector("[data-tail-reserve]")?.setAttribute("data-testid", `${id}-tail`);
            frame?.querySelector(".oc-transcript-content > :first-child > div")?.setAttribute("data-testid", `${id}-history-header`);
            frame?.querySelector(".chat-scroll-fade--end")?.setAttribute("data-testid", `${id}-fade-end`);
            const load = [...(frame?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === t("chat.history.loadOlder"));
            load?.setAttribute("data-testid", `${id}-load-older`);
            frame?.querySelector(".oc-prompt-navigator")?.setAttribute("data-testid", `${id}-navigator`);
          }} />
          <ChatViewport
            placeholder={state.mode === "placeholder" ? <span data-testid={`${id}-placeholder`}>Transcript is loading</span> : state.mode === "hidden" ? null : undefined}
            currentSessionId={session}
            currentSessionKey={session}
            isDesktopExpandedInput={state.mode === "expanded"}
            isMobile={Boolean(state.mobile)}
            formsInChat={Boolean(state.forms)}
            tableExpansion={Boolean(state.tableExpansion)}
            floatingComposer={Boolean(state.floatingComposer)}
            statusRowClearance={state.busy ? 36 : 0}
            directory={directory}
            scrollRef={scrollRef}
            messageListRef={messageListRef}
            registerList={(list) => {
              const node = list?.getScrollableNode();
              scrollRef.current = node instanceof HTMLDivElement ? node : null;
            }}
            captureOutgoingPosition={() => {}}
            onIsAtEndChange={() => {}}
            onListMetricsChange={() => {}}
            onTimelineDataChange={() => {}}
            renderedMessages={messages}
            isLoadingOlder={loading}
            sessionIsWorking={Boolean(state.busy)}
            streamingMessageId={state.busy ? `${session}-reply` : null}
            activeStreamingPhase={state.busy ? "streaming" : null}
            retryOverlay={null}
            scrollToBottom={() => {}}
            onScrollbarDrag={() => {}}
            endPinningReleased={Boolean(state.rail)}
            revealGate={reveal.gate}
            isProgrammaticFollowActive={Boolean(state.busy)}
            showLoadOlderButton={Boolean(state.history)}
            onLoadOlder={() => setLoading(true)}
            {...promptRail}
            onSelectTurn={setActiveTurnId}
            showPromptNavigator={Boolean(state.rail)}
            canLoadEarlierPrompts
            isLoadingOlderPrompts={state.rail === "loading"}
            onLoadEarlierPrompts={() => {}}
          />
        </div>
      </div>
    </div>
  );
}

export function ChatViewportFixture() {
  const [state] = useState(() => chatViewportFixtureState(new URLSearchParams(location.search).get("case") ?? undefined));
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    const ids = ["viewport-original", "viewport-next"];
    if (state.desktop) window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" };
    useUIStore.setState({ sessionRecapEnabled: true, isMobile: Boolean(state.mobile) });
    useSessionUIStore.setState({ currentSessionId: ids[0], currentSessionDirectory: directory });
    const store = childStores.ensureChild(directory, { bootstrap: false });
    store.setState({
      session: ids.map((id) => ({
        id, directory, projectID: "viewport-project", title: id,
        time: { created: 1, updated: 2, idle: 1 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        metadata: state.recap ? { openchamber: { assist: { recap: chatViewportRecap, forMessageID: `${id}-message-2`, generatedAt: 2 } } } : undefined,
      })),
      sessionStatusReady: true,
      form: state.forms ? Object.fromEntries(ids.map((id) => [id, [chatViewportForm(id)]])) : {},
    });
    useNotificationStore.setState({ list: state.error ? ids.map((session) => ({
      directory, session, time: Date.now(), error: { name: "ServerError", message: chatViewportError },
    })) : [] });
    return {
      childStores, runtimeKey, sdk: opencodeClient,
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      currentDirectory: { get: () => directory, subscribe: () => () => {} },
    };
  });
  return (
    <RuntimeAPIContext.Provider value={web}>
      <I18nProvider>
        <ThemeSystemProvider>
          <SyncRuntimeContext.Provider value={runtime}>
            <SyncContext.Provider value={{ ...runtime, directory }}>
              <FixtureViewport state={state} />
            </SyncContext.Provider>
          </SyncRuntimeContext.Provider>
        </ThemeSystemProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>
  );
}
