import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import MessageBody from "@/components/chat/message/MessageBody";
import { ChatSurfaceProvider } from "@/components/chat/useChatSurfaceMode";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api";
import { messageBodyStateOf } from "../../../src/ui/message-body.states";
import { Tagger } from "./tag";

const state = messageBodyStateOf(new URLSearchParams(location.search).get("state") ?? "");
const sdk = OpenCode.make({ baseUrl: "https://message-fixture.invalid", fetch: async () => Response.json({ data: [] }) });

function Frame() {
  const { t } = useI18n();
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector(`[data-testid="${state.id}"]`);
    const buttons = [...(frame?.querySelectorAll("button") ?? [])];
    const action = (part: string, label: string) => buttons.find((button) => button.getAttribute("aria-label") === label || button.textContent?.includes(label))?.setAttribute("data-testid", `${state.id}-${part}`);
    action("copy", t("chat.messageBody.actions.copyMessageAria"));
    action("expand", "Show more");
    action("collapse", "Show less");
    if (state.scenario === "provider-fallback") {
      const image = frame?.querySelector("[data-fact-model] img");
      if (image) image.dispatchEvent(new Event("error"));
    }
  };
  return (
    <div data-testid={state.id} dir={state.direction} style={{ width: state.width }}>
      <Tagger apply={tag} />
      <MessageBody {...state.props} onSaveAsSnippet={() => undefined} />
    </div>
  );
}

export function MessageBodyFixture() {
  const [ready, setReady] = useState(false);
  const [apis] = useState(createWebAPIs);
  useEffect(() => {
    const current = useUIStore.getState();
    useUIStore.setState({
      collapsibleUserMessages: true,
      customProviderIcons: state.scenario === "provider-icon" ? { sharellm: "server" } : {},
    });
    if (state.direction === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => useUIStore.setState({ collapsibleUserMessages: current.collapsibleUserMessages, customProviderIcons: current.customProviderIcons });
  }, []);
  return (
    <RuntimeAPIContext.Provider value={apis}>
      <ThemeSystemProvider>
        <SyncProvider sdk={sdk} directory="">
          <I18nProvider>
            <TooltipProvider>
              <ChatSurfaceProvider mode="default">
                <div className="inline-flex flex-col items-start bg-background p-4 text-foreground">
                  {ready ? <Frame /> : null}
                </div>
              </ChatSurfaceProvider>
            </TooltipProvider>
          </I18nProvider>
        </SyncProvider>
      </ThemeSystemProvider>
    </RuntimeAPIContext.Provider>
  );
}
