import { host, signal, View } from "nsh";
import { resolveAttachmentOpenTarget } from "@/lib/messages/attachmentPreview";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import ChatMessage from "../../src/ui/chat-message";
import { chatMessageState } from "../../src/ui/chat-message.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function ChatMessageFixture() {
  const state = chatMessageState(String(host.params.state ?? ""));
  const ready = signal(!state.rtl);
  const selected = signal<boolean | null>(state.selected ? true : null);
  if (state.rtl) void showLocale("ar").then(() => ready.set(true));
  useUIStore.setState({ showReasoningTraces: !state.hideReasoning, userMessageRenderingMode: "plain" });
  return (
    <View testID="fixture" class="self-start bg-background px-2 text-foreground" style={{ width: state.width ?? 680, minHeight: 170, direction: state.rtl ? "rtl" : "ltr" }}>
      {ready() ? (
        <ChatMessage
          testID="chat-message" message={state.entry} nextMessage={state.next} turnGroupingContext={state.group}
          isInActiveTurn={Boolean(state.activePhase)} activeStreamingPhase={state.activePhase}
          isMobile={state.mobile} hasTouchInput={state.mobile} animateUserOnMount={state.animate}
          onUserAnimationConsumed={(messageID) => probe(`animated:${messageID}`)()}
          cachedTranscript={state.cached} showSteerWait={state.wait} peek={state.peek}
          selection={state.peek ? undefined : {
            promptUnitKey: state.entry.info.role === "user" ? `prompt:${state.entry.info.id}` : null,
            selected: selected(),
            select: () => { selected.set(true); probe(`select:${state.entry.info.id}`)(); },
            toggle: () => selected.update((before) => !before),
          }}
          copyText={async (text) => { probe(`copy:${text}`)(); return true; }}
          copyAssistantText={async (text) => { probe(`copy-answer:${text}`)(); return true; }}
          onSaveAsSnippet={(text) => probe(`snippet:${text}`)()}
          onFork={(session, message) => probe(`fork:${session}:${message}`)()}
          onRevert={(session, message) => probe(`revert:${session}:${message}`)()}
          setPinnedIntoContext={async (entry, value) => probe(`pin:${entry.sessionID}:${entry.id}:${entry.role}:${String(value)}`)()}
          focusColumnInput={probe("focus-composer")}
          bodyInputs={{ userBody: { messageFilesProps: { describeAttachment: (file) => ({
            name: file.filename ?? "", issueLinkKind: null, openTarget: resolveAttachmentOpenTarget(file, [file]),
          }) } } }}
        />
      ) : null}
      <Toaster />
    </View>
  );
}
