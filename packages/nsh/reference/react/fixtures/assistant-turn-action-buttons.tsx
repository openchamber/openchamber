import { Icon } from "@/components/icon/Icon";
import { AssistantTurnActionButtons } from "@/components/chat/message/body/AssistantTurnActionButtons";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { assistantTurnActionButtonsStates } from "../../../src/ui/assistant-turn-action-buttons.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

function tag(root: HTMLElement) {
  for (const state of assistantTurnActionButtonsStates) {
    const row = root.querySelector(`[data-testid="${state.id}"]`);
    if (!row) continue;
    const byLabel = (label: string, name: string) => row.querySelector(`button[aria-label="${label}"]`)?.setAttribute("data-testid", `${state.id}-${name}`);
    byLabel("Stop speaking", "stop-speaking");
    const names = [...(state.miniChat ? [] : ["branch"]), ...(state.moreActions ? ["more"] : [])];
    row.querySelectorAll("button[aria-haspopup]").forEach((button, index) => {
      const name = names[index];
      if (name) button.setAttribute("data-testid", `${state.id}-${name}`);
    });
    row.querySelector("button[aria-pressed]")?.setAttribute("data-testid", `${state.id}-pin`);
  }
}

export function AssistantTurnActionButtonsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {assistantTurnActionButtonsStates.map((state) => (
            <div key={state.id} data-testid={state.id} dir={state.direction} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <AssistantTurnActionButtons
                onCopyFooter={state.copy ? noop : undefined}
                hasCopyableText={state.hasCopyableText}
                isTouchContext={false}
                isFooterTTSPlaying={state.tts}
                stopFooterTTS={noop}
                isMiniChatSurface={state.miniChat}
                isReviewSessionView={false}
                handleForkFromHere={noop}
                handleForkClick={noop}
                canShowMultiRunAction={state.multiRun}
                turnId="msg_turn"
                handleAskOtherModels={noop}
                handleForkMultiRun={noop}
                onToggleContextPin={state.pin ? noop : undefined}
                contextPinned={state.pinned}
                contextPinPending={state.pinPending}
                footerMenuActions={state.moreActions ? [
                  { id: "plan", label: "Save as plan", icon: <Icon name="file-text" className="size-3.5" />, onSelect: noop },
                  { id: "speak", label: "Read aloud", icon: <Icon name="volume-up" className="size-3.5" />, disabled: true, onSelect: noop },
                ] : []}
                askOtherModelsSession={null}
                setAskOtherModelsSession={noop}
              />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
