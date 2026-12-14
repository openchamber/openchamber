import { host, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { AssistantMessageActionButtons } from "../../src/ui/assistant-message-action-buttons";
import { assistantMessageActionButtonsStates } from "../../src/ui/assistant-message-action-buttons.states";
import { probe } from "../probe";

export function AssistantMessageActionButtonsFixture() {
  useConfigStore.setState({ voiceProvider: "openai", showMessageTTSButtons: true });
  const playing = host.params.playing === "1";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {assistantMessageActionButtonsStates.map((state) => (
          <View testID={`${state.id}-frame`} class="flex-row items-center gap-1" style={{ direction: state.direction }}>
            <AssistantMessageActionButtons
              testID={state.id}
              hasCopyableText={state.hasCopyableText}
              isTouchContext={false}
              onCopyMessage={state.copy ? probe(`${state.id}:copy`) : undefined}
              onCopyLink={state.link ? probe(`${state.id}:link`) : undefined}
              reviewTransferAction={state.review ? { ariaLabel: "Move to review", tooltip: "Move this answer to the review", onClick: probe(`${state.id}:review`) } : undefined}
              onShareImage={async () => probe(`${state.id}:share`)()}
              ttsText={state.tts ? "Read this answer aloud." : ""}
              chatSurfaceMode={state.miniChat ? "mini-chat" : "default"}
              tts={{ isPlaying: playing, play: async (text) => probe(`${state.id}:play:${text}`)(), stop: probe(`${state.id}:stop`) }}
            />
          </View>
      ))}
    </View>
  );
}
