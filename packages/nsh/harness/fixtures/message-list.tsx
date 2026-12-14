import { host, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MessageList } from "../../src/ui/message-list";
import type { MessageListHandle } from "../../src/ui/message-list";
import {
  messageListDirectory, messageListFooterText, messageListHeaderText, messageListSession, messageListState,
} from "../../src/ui/message-list.states";
import { probe } from "../probe";

export function MessageListFixture() {
  const state = messageListState(String(host.params.state ?? ""));
  const { id } = state;
  const ready = signal(!state.locale);
  const atEnd = signal(true);
  let handle: MessageListHandle | null = null;
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  useUIStore.setState({ stickyUserHeader: true, userMessageRenderingMode: "plain" });
  const first = state.messages[0]?.info.id ?? "missing";
  return (
    <View testID="fixture" class="self-start items-start bg-background text-foreground">
      <View class="flex-row items-center">
        <Button testID={`${id}-jump-first`} size="xs" variant="ghost" label="Jump to first" onPress={() => probe(`jump:${first}:${String(handle?.scrollToMessageId(first) ?? false)}`)()} />
        <Button testID={`${id}-jump-missing`} size="xs" variant="ghost" label="Jump to missing" onPress={() => probe(`jump:missing:${String(handle?.scrollToMessageId("missing") ?? false)}`)()} />
        <Button testID={`${id}-jump-end`} size="xs" variant="ghost" label="Jump to end" onPress={() => handle?.scrollToBottom()} />
        <Button testID={`${id}-capture`} size="xs" variant="ghost" label="Capture anchor" onPress={() => probe(`anchor:${handle?.captureViewportAnchor()?.messageId ?? "none"}`)()} />
        <View testID={atEnd() ? `${id}-at-end` : `${id}-away`}>
          <Text>{atEnd() ? "At end" : "Scrolled up"}</Text>
        </View>
      </View>
      <View testID={`${id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
        {ready() ? (
          <MessageList
            testID={id}
            ref={(next) => { handle = next; }}
            sessionKey={messageListSession}
            directory={messageListDirectory}
            messages={state.messages}
            sessionIsWorking={Boolean(state.working)}
            activeStreamingMessageId={state.streamingId ?? null}
            activeStreamingPhase={state.streamingId ? "streaming" : null}
            retryOverlay={state.retry ?? null}
            isLoadingOlder={false}
            stickyUserHeader={state.sticky}
            endPinningReleased={Boolean(state.released)}
            scrollToBottom={probe(`${id}:bottom`)}
            registerList={(list) => probe(`${id}:register:${list ? "list" : "null"}`)()}
            onIsAtEndChange={(end) => { atEnd.set(end); probe(`${id}:end:${end}`)(); }}
            onListMetricsChange={() => {}}
            onTimelineDataChange={probe(`${id}:data`)}
            listHeader={state.header ? <View testID={`${id}-header-content`} class="h-12 items-center justify-center"><Text class="text-sm text-muted-foreground">{messageListHeaderText}</Text></View> : undefined}
            listFooter={state.footer ? <View testID={`${id}-footer-content`} class="h-10 items-center justify-center"><Text class="text-sm text-muted-foreground">{messageListFooterText}</Text></View> : undefined}
            scrollContainerProps={{ focusable: true }}
          />
        ) : null}
      </View>
    </View>
  );
}
