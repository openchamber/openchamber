import { host, View } from "nsh";

import { AssistantTurnActionButtons, TranscriptRowActions } from "../../src/ui/assistant-turn-action-buttons";
import { assistantTurnActionButtonsStates } from "../../src/ui/assistant-turn-action-buttons.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

export function AssistantTurnActionButtonsFixture() {
  const promptTime = String(host.params.promptTime ?? "");
  if (host.params.rowActions === "hidden") {
    return (
      <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
        <TranscriptRowActions visible={false} prompt selected={null} pinned={false} onSelect={probe("row-actions:select")} />
      </View>
    );
  }
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {promptTime ? (
        <TranscriptRowActions visible prompt timestamp={promptTime} selected={null} pinned={false} onSelect={() => undefined} />
      ) : null}
      {assistantTurnActionButtonsStates.map((state) => (
        <View testID={state.id} class="flex-row items-center gap-1" style={{ direction: state.direction }}>
          <AssistantTurnActionButtons
            testID={state.id}
            onCopyFooter={state.copy ? probe(`${state.id}:copy`) : undefined}
            hasCopyableText={state.hasCopyableText}
            isTouchContext={false}
            isFooterTTSPlaying={state.tts}
            stopFooterTTS={probe(`${state.id}:stop-tts`)}
            isMiniChatSurface={state.miniChat}
            isReviewSessionView={false}
            handleForkFromHere={probe(`${state.id}:fork`)}
            handleForkClick={probe(`${state.id}:new-session`)}
            canShowMultiRunAction={state.multiRun}
            turnId="msg_turn"
            handleAskOtherModels={probe(`${state.id}:ask-others`)}
            handleForkMultiRun={probe(`${state.id}:multi-run`)}
            onToggleContextPin={state.pin ? probe(`${state.id}:pin`) : undefined}
            contextPinned={state.pinned}
            contextPinPending={state.pinPending}
            footerMenuActions={state.moreActions ? [
              { id: "plan", label: "Save as plan", icon: <Icon name="file-text" class="size-3.5" />, onSelect: probe(`${state.id}:plan`) },
              { id: "speak", label: "Read aloud", icon: <Icon name="volume-up" class="size-3.5" />, disabled: true, onSelect: probe(`${state.id}:speak`) },
            ] : []}
            askOtherModelsSession={null}
            setAskOtherModelsSession={() => undefined}
            onMenuOpenChange={(open) => probe(`${state.id}:menu-open:${String(open)}`)()}
          />
        </View>
      ))}
    </View>
  );
}
