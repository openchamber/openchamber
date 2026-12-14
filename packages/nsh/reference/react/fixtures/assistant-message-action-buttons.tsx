import { AssistantMessageActionButtons } from "@/components/chat/message/body/AssistantMessageActionButtons";
import { ChatSurfaceContext } from "@/components/chat/chatSurfaceContextValue";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import { assistantMessageActionButtonsStates } from "../../../src/ui/assistant-message-action-buttons.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

useConfigStore.setState({ voiceProvider: "openai", showMessageTTSButtons: true });

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = (root: HTMLElement) => {
  for (const state of assistantMessageActionButtonsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    const buttons = [...frame.querySelectorAll(":scope > button")];
    if (state.miniChat) continue;
    let index = (state.link ? 1 : 0) + (state.copy ? 1 : 0);
    if (state.review) tag(buttons[index++], `${state.id}-review-transfer`);
    tag(buttons[index++], `${state.id}-share-image`);
    if (state.hasCopyableText) tag(buttons[index], `${state.id}-tts`);
  }
};

export function AssistantMessageActionButtonsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {assistantMessageActionButtonsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <ChatSurfaceContext.Provider value={state.miniChat ? "mini-chat" : "default"}>
                <AssistantMessageActionButtons
                  hasCopyableText={state.hasCopyableText}
                  isTouchContext={false}
                  onCopyMessage={state.copy ? () => undefined : undefined}
                  onCopyLink={state.link ? () => undefined : undefined}
                  reviewTransferAction={state.review ? { ariaLabel: "Move to review", tooltip: "Move this answer to the review", onClick: () => undefined } : undefined}
                  onShareImage={async () => undefined}
                  ttsText={state.tts ? "Read this answer aloud." : ""}
                />
              </ChatSurfaceContext.Provider>
            </div>
          ))}
          <Tagger apply={tagAll} />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
