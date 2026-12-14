import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ChatSurfaceContext } from "@/components/chat/chatSurfaceContextValue";
import { AssistantMessageBody } from "@/components/chat/message/body/AssistantMessageBody";
import { MessageSliceContext } from "@/components/chat/message/messageSliceContext";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import { assistantMessageBodyStates, assistantMessageProps, assistantSlice } from "../../../src/ui/assistant-message-body.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const { id, width, direction, options } = assistantMessageBodyStates.find(({ id }) => id === new URLSearchParams(location.search).get("state")) ?? assistantMessageBodyStates[0];
const props = assistantMessageProps(options);
const apis = createWebAPIs();

function Frame() {
  const { t } = useI18n();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const [sync] = useState(() => {
    const directory = "/fixture/project";
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:assistant-message";
    return {
      childStores, directory, runtimeKey,
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      sdk: OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json({}) }),
      messageLoader: new SessionMessageLoader(childStores, { sdk: { getSessionMessages: async () => ({ items: [] }) }, runtimeKey }),
    };
  });
  useLayoutEffect(() => {
    useConfigStore.setState({ showMessageTTSButtons: false });
    useUIStore.setState({ showSplitAssistantMessageActions: options.split ?? false });
    return () => sync.messageLoader.dispose();
  }, [sync]);
  return (
    <div className="flex flex-col items-start bg-background p-4 text-foreground">
      <div ref={setPortal} data-testid={`${id}-frame`} dir={direction} style={{ width, position: "relative" }}>
        {portal ? (
          <OverlayContainerContext.Provider value={portal}>
            <SyncRuntimeContext.Provider value={sync}>
              <SyncContext.Provider value={sync}>
                <ChatSurfaceContext.Provider value={options.surface ?? "default"}>
                  <MessageSliceContext.Provider value={assistantSlice(options)}>
                    <Tagger apply={() => {
                      const root = portal.querySelector("[data-chat-quote-root]");
                      root?.setAttribute("data-testid", id);
                      root?.querySelector("[data-message-footer]")?.setAttribute("data-testid", `${id}-footer`);
                      root?.querySelector(`button[aria-label="${CSS.escape(t("chat.messageBody.actions.moreActions"))}"]`)?.setAttribute("data-testid", `${id}-footer-more`);
                      for (const control of portal.querySelectorAll("button")) {
                        const text = control.textContent?.trim();
                        if (text === t("chat.longError.expand") || text === t("chat.longError.collapse")) control.setAttribute("data-testid", `${id}-long-error-toggle`);
                        if (text === t("chat.errorDetails.show") || text === t("chat.errorDetails.hide")) control.setAttribute("data-testid", `${id}-details-trigger`);
                        if (text === t("chat.messageBody.actions.copyAnswer")) control.setAttribute("data-testid", `${id}-footer-sheet-copy`);
                      }
                    }} />
                    <AssistantMessageBody {...props} />
                  </MessageSliceContext.Provider>
                </ChatSurfaceContext.Provider>
              </SyncContext.Provider>
            </SyncRuntimeContext.Provider>
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </div>
  );
}

export function AssistantMessageBodyFixture() {
  return <LogoProviders><RuntimeAPIContext.Provider value={apis}><Frame /></RuntimeAPIContext.Provider></LogoProviders>;
}
