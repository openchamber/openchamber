import { computed, host, platform, signal, Text, View } from "nsh";

import { createTimelineRevealGate } from "@/components/chat/timelineRevealGate";

import { Button } from "../../src/ui/button";
import { ChatViewport } from "../../src/ui/chat-viewport";
import { chatViewportDirectory, chatViewportError, chatViewportFixtureState, chatViewportForm, chatViewportMessages, chatViewportRecap, chatViewportStates } from "../../src/ui/chat-viewport.states";
import { probe } from "../probe";

export function ChatViewportFixture() {
  const state = chatViewportFixtureState(chatViewportStates.find(({ id }) => id === host.params.case)?.id);
  const { id } = state;
  const session = signal("viewport-original");
  const loading = signal(state.history === "loading");
  const revealed = signal(state.mode !== "pending");
  const activeTurn = signal<string | null>(null);
  const messages = computed(() => chatViewportMessages(state, session()));
  const turns = computed(() => messages().filter(({ info }) => info.role === "user").map(({ info }) => info.id));
  const previews = computed(() => new Map(messages().filter(({ info }) => info.role === "user").map(({ info, parts }) => [info.id, parts])));
  const gate = createTimelineRevealGate();
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start bg-background text-foreground">
      <View class="flex-row items-center">
        <Button testID={`${id}-switch`} size="xs" variant="ghost" label="Switch transcript" onPress={() => session.set(session() === "viewport-original" ? "viewport-next" : "viewport-original")} />
        {state.mode === "pending" ? <Button testID={`${id}-reveal`} size="xs" variant="ghost" label="Reveal transcript" onPress={() => revealed.set(true)} /> : null}
      </View>
      <View testID={`${id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
        <ChatViewport
          testID={id}
          placeholder={state.mode === "placeholder" ? <Text testID={`${id}-placeholder`}>Transcript is loading</Text> : state.mode === "hidden" ? null : undefined}
          currentSessionId={session()}
          currentSessionKey={session()}
          isDesktopExpandedInput={state.mode === "expanded"}
          desktop={state.desktop}
          isMobile={Boolean(state.mobile)}
          formsInChat={Boolean(state.forms)}
          tableExpansion={Boolean(state.tableExpansion)}
          floatingComposer={Boolean(state.floatingComposer)}
          composerInsets={state.floatingComposer ? { height: state.busy ? 170 : 124, tail: 204, floatingReserve: 0, floatingClearance: 0, recapOccluded: state.occluded } : undefined}
          statusRowClearance={state.busy ? 36 : 0}
          directory={chatViewportDirectory}
          registerList={(list, key) => { if (list) probe(`${id}:register:${key}`)(); }}
          captureOutgoingPosition={probe(`${id}:capture`)}
          onIsAtEndChange={(end) => probe(`${id}:end:${end}`)()}
          onListMetricsChange={() => {}}
          onTimelineDataChange={() => {}}
          renderedMessages={messages()}
          isLoadingOlder={loading()}
          sessionIsWorking={Boolean(state.busy)}
          streamingMessageId={state.busy ? `${session()}-reply` : null}
          activeStreamingPhase={state.busy ? "streaming" : null}
          retryOverlay={null}
          scrollToBottom={probe(`${id}:bottom`)}
          onScrollbarDrag={probe(`${id}:scrollbar-drag`)}
          endPinningReleased={Boolean(state.rail)}
          revealGate={gate}
          timelineRevealed={revealed()}
          isProgrammaticFollowActive={Boolean(state.busy)}
          showLoadOlderButton={Boolean(state.history)}
          onLoadOlder={() => { loading.set(true); probe(`${id}:older:${session()}`)(); }}
          promptRail={{ promptTurnIds: turns(), promptPreviewsByTurnId: previews(), railActiveTurnId: activeTurn() }}
          onSelectTurn={(turn) => { activeTurn.set(turn); probe(`${id}:turn:${turn}`)(); }}
          showPromptNavigator={Boolean(state.rail)}
          canLoadEarlierPrompts
          isLoadingOlderPrompts={state.rail === "loading"}
          onLoadEarlierPrompts={() => probe(`${id}:earlier-prompts:${session()}`)()}
          recap={{ visibleRecap: state.recap ? chatViewportRecap : null }}
          errorNotice={{ statusSnapshotReady: true, latestError: state.error ? { time: 2, error: { name: "ServerError", message: chatViewportError } } : null }}
          transcriptForms={{ forms: state.forms ? [chatViewportForm(session())] : [] }}
        />
      </View>
    </View>
  );
}
