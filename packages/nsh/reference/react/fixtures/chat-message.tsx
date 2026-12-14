import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import ChatMessage from "@/components/chat/ChatMessage";
import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { ChatSurfaceProvider } from "@/components/chat/ChatSurfaceContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18nStore } from "@/lib/i18n";
import { messageSelectionKey, useMessageSelectionStore } from "@/stores/useMessageSelectionStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { markCachedTranscript } from "@/sync/transcript-cache";

import { createWebAPIs } from "../../../../web/src/api/index";
import { chatMessageState, messageDirectory, messageSession } from "../../../src/ui/chat-message.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://message-fixture.test", fetch: async () => new Response(null, { status: 503 }) });

function tag(root: HTMLElement) {
  const message = root.querySelector("[data-message-id]");
  message?.setAttribute("data-testid", "chat-message");
  message?.querySelector("[data-user-message-bubble]")?.setAttribute("data-testid", "chat-message-bubble");
  message?.querySelector('[role="status"].sr-only')?.setAttribute("data-testid", "chat-message-waiting");
  message?.querySelector('[aria-label="Copy message text"]')?.setAttribute("data-testid", "chat-message-copy");
  message?.querySelector('[aria-label="Select prompt"]')?.setAttribute("data-testid", "chat-message-select");
  message?.querySelector('button[aria-label="preview.png"]')?.setAttribute("data-testid", "chat-message-image");
}

export function ChatMessageFixture() {
  const state = chatMessageState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [ready, setReady] = useState(false);
  const [apis] = useState(createWebAPIs);
  useEffect(() => {
    if (state.mobile) window.__OPENCHAMBER_SURFACE__ = "mobile";
    useUIStore.setState({ showReasoningTraces: !state.hideReasoning, userMessageRenderingMode: "plain" });
    if (state.cached) markCachedTranscript([state.entry]);
    if (state.selected) useMessageSelectionStore.getState().begin(messageSession, messageSelectionKey("prompt", state.entry.info.id));
    void (state.rtl ? useI18nStore.getState().setLocale("ar") : Promise.resolve()).then(() => setReady(true));
    return () => {
      useMessageSelectionStore.getState().end(messageSession);
    };
  }, [state]);
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={apis}>
        <SyncProvider sdk={sdk} directory={messageDirectory}>
          <TooltipProvider>
            <PortalsInFixture />
            <Tagger apply={tag} />
            <ChatColumnSessionContext.Provider value={{ sessionId: messageSession, directory: messageDirectory }}>
              <ChatSurfaceProvider mode={state.peek ? "peek" : "default"}>
                <div data-testid="fixture" dir={state.rtl ? "rtl" : "ltr"} className="bg-background px-2 text-foreground" style={{ width: state.width ?? 680, minHeight: 170 }}>
                  {ready ? (
                    <ChatMessage
                      message={state.entry} nextMessage={state.next} turnGroupingContext={state.group}
                      isInActiveTurn={Boolean(state.activePhase)} activeStreamingPhase={state.activePhase} animateUserOnMount={state.animate}
                    />
                  ) : null}
                </div>
              </ChatSurfaceProvider>
            </ChatColumnSessionContext.Provider>
          </TooltipProvider>
        </SyncProvider>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}
