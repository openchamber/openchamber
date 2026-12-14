import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ChatContainer } from "@/components/chat/ChatContainer";
import { ChatSurfaceContext } from "@/components/chat/chatSurfaceContextValue";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { useAuthSessionStore } from "@/lib/runtime-auth-expiry";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { useGlobalSyncStore } from "@/sync/global-sync-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import { chatContainerStates, chatDirectory, chatMessage, chatPart, chatSessionId } from "../../../src/ui/chat-container.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const frame = chatContainerStates.find(({ id }) => id === new URLSearchParams(location.search).get("state")) ?? chatContainerStates[0];
const { options, id } = frame;
const target = { directory: chatDirectory, sessionID: chatSessionId };
const selection = { directory: chatDirectory, sessionId: chatSessionId };
const apis = createWebAPIs();
const session = { id: chatSessionId, directory: chatDirectory, title: "Documentation", projectID: "fixture", version: "1", time: { created: 1, updated: 1 } };

function Frame() {
  const { t } = useI18n();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:chat-container";
    const sdk = OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json(session) });
    const messageLoader = new SessionMessageLoader(childStores, {
      sdk: {
        getSessionMessages: async () => {
          if (options.error) throw new Error("Transcript unavailable");
          if (options.hydration) return new Promise(() => undefined);
          return { items: [] };
        },
      },
      runtimeKey,
    });
    return { childStores, messageLoader, runtimeKey, directory: chatDirectory, sdk, currentDirectory: { get: () => chatDirectory, subscribe: () => () => undefined } };
  });

  useLayoutEffect(() => {
    let mounted = true;
    window.__OPENCHAMBER_SURFACE__ = options.mobile ? "mobile" : "desktop";
    const { openNewSessionDraft } = useSessionUIStore.getState();
    useSessionUIStore.setState({
      currentSessionId: options.session && !options.pinned ? chatSessionId : null,
      currentSessionDirectory: chatDirectory,
      openNewSessionDraft: options.auto ? () => undefined : openNewSessionDraft,
      newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: options.draft ?? false },
    });
    useGlobalSyncStore.getState().actions.set({ error: options.initError ? { type: "init", message: "Connection closed" } : undefined });
    const auth = useAuthSessionStore.getState();
    if (options.auth) auth.markExpired(); else auth.markAuthenticated();
    useUIStore.setState({ isExpandedInput: options.expanded ?? false, isTimelineDialogOpen: options.timeline ?? false, messageSearchEnabled: true });
    const child = sync.childStores.ensureChild(chatDirectory, { bootstrap: false });
    child.setState({ session: [session], session_status: options.working ? { [chatSessionId]: { type: "busy" } } : {} });
    if (options.session && !options.hydration) {
      sync.messageLoader.initializeCreatedSession(target);
      if (options.transcript) child.setState({ message: { [chatSessionId]: [chatMessage] }, part: { [chatMessage.id]: [chatPart] } });
    }
    if (options.error) void sync.messageLoader.ensure(target).finally(() => { if (mounted) setReady(true); });
    else setReady(true);
    return () => {
      mounted = false;
      useSessionUIStore.setState({ openNewSessionDraft });
      sync.messageLoader.dispose();
    };
  }, [sync]);

  return (
    <div className="flex flex-col items-start bg-background p-4 text-foreground">
      <div ref={setPortal} dir={frame.direction} data-testid={`${id}-frame`} style={{ width: frame.width, height: frame.height, position: "relative" }}>
        {ready && portal ? (
          <OverlayContainerContext.Provider value={portal}>
            <SyncRuntimeContext.Provider value={sync}>
              <SyncContext.Provider value={sync}>
                <ChatSurfaceContext.Provider value={options.mini ? "mini-chat" : "default"}>
                  <Tagger apply={() => {
                    portal.firstElementChild?.setAttribute("data-testid", id);
                    portal.querySelector("[data-composer-bound]")?.setAttribute("data-testid", `${id}-surface`);
                    portal.querySelector("[data-chat-hydration-skeleton]")?.setAttribute("data-testid", `${id}-hydration`);
                    for (const control of portal.querySelectorAll("button")) {
                      const text = control.textContent?.trim();
                      if (text === t("chat.container.sessionLoadError.retry")) control.setAttribute("data-testid", `${id}-retry`);
                      if (text === t("sessionAuth.expired.loginAction")) control.setAttribute("data-testid", `${id}-login`);
                    }
                  }} />
                  <ChatContainer autoOpenDraft={options.auto ?? false} readOnly={options.readOnly} active={!options.error}
                    pinnedSession={options.pinned ? selection : undefined} />
                </ChatSurfaceContext.Provider>
              </SyncContext.Provider>
            </SyncRuntimeContext.Provider>
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </div>
  );
}

export function ChatContainerFixture() {
  return <LogoProviders><RuntimeAPIContext.Provider value={apis}><Frame /></RuntimeAPIContext.Provider></LogoProviders>;
}
