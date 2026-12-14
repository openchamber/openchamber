import { host, signal, View } from "nsh";

import { ChatContainer } from "../../src/ui/chat-container";
import { chatContainerStates, chatDirectory, chatMessage, chatPart, chatSessionId } from "../../src/ui/chat-container.states";
import { probe } from "../probe";

export function ChatContainerFixture() {
  const { id, options, width, height, direction } = chatContainerStates.find((state) => state.id === host.params.state) ?? chatContainerStates[0];
  const selection = options.session ? { sessionId: chatSessionId, directory: chatDirectory } : null;
  const timeline = signal(options.timeline ?? false);
  const reauthenticating = signal(false);
  const retrying = signal(false);
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={`${id}-frame`} style={{ width, height, direction }}>
        <ChatContainer testID={id} currentSelection={selection} pinnedSession={options.pinned ? selection ?? undefined : undefined}
          draftOpen={options.draft} isExpandedInput={options.expanded} isMobile={options.mobile} chatSurfaceMode={options.mini ? "mini-chat" : "standard"}
          autoOpenDraft={options.auto ?? false} onAutoOpenDraft={probe(`${id}:auto-open`)}
          initError={options.initError ? { type: "init", message: "Connection closed" } : undefined}
          isSessionHydrating={options.hydration} loadStatus={options.error && !retrying() ? "error" : "loading"}
          authSessionExpired={options.auth} retrySessionLoad={() => { probe(`${id}:retry`)(); retrying.set(true); }}
          markReauthenticating={() => { if (!reauthenticating()) probe(`${id}:login`)(); reauthenticating.set(true); }}
          readOnly={options.readOnly} sessionIsWorking={options.working} sessionStatusType={options.working ? "busy" : "idle"}
          timelineDialogOpen={timeline()} setTimelineDialogOpen={(open) => { probe(`${id}:timeline:${open}`)(); timeline.set(open); }}
          messageSearchEnabled timeline={options.transcript ? { renderedMessages: [{ info: chatMessage, parts: [chatPart] }] } : undefined} />
      </View>
    </View>
  );
}
