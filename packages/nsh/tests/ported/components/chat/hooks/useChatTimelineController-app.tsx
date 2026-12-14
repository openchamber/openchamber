import { host, mount, signal, Text, View } from "nsh";
import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";

import { probe } from "../../../../../harness/probe";
import { useChatTimelineController } from "../../../../../src/ported/components/chat/hooks/useChatTimelineController";
import { useHook } from "../../../../../src/state/hooks/use-hook";

const record = (id: string, created: number): ChatMessageEntry => ({
  info: { id, sessionID: "session", role: "user", time: { created } }, parts: [],
});

function modelFor(messages: ChatMessageEntry[]) {
  const ids = messages.map(({ info }) => info.id);
  return {
    turnIds: ids,
    turnCount: ids.length,
    turnMessageStartIndexes: ids.map((_, index) => index),
    turnIndexById: new Map(ids.map((id, index) => [id, index])),
    messageToTurnId: new Map(ids.map((id) => [id, id])),
    messageToTurnIndex: new Map(ids.map((id, index) => [id, index])),
  };
}

function Fixture() {
  const scenario = host.params.scenario;
  const key = signal("A");
  const messages = signal([record("msg_9", 9)]);
  const firstLoading = signal(scenario === "initial");
  const found = signal<string | null>(null);
  let calls = 0;
  let searchIsCurrent = true;
  const held = new Map<string, () => void>();
  const viewport = () => ({ offset: 100, contentHeight: 600 + messages().length * 100, height: 400 });
  const controller = useHook(() => useChatTimelineController({
    sessionId: key(),
    sessionKey: key(),
    messages: messages(),
    turnWindowModel: modelFor(messages()),
    historyMeta: { limit: messages().length, complete: firstLoading() || scenario === "complete", loading: firstLoading() },
    scrollRef: { current: null },
    readViewport: viewport,
    viewportRevision: messages().length,
    messageListRef: { current: {
      scrollToTurnId: () => false,
      scrollToMessageId: () => false,
      captureViewportAnchor: () => ({ messageId: `anchor-${key()}`, offsetTop: 11 }),
      restoreViewportAnchor: (anchor) => { probe(`restore:${anchor.messageId}:${anchor.offsetTop}`)(); return true; },
      isHistoryVirtualized: () => false,
      hasMessageRow: (id) => (scenario !== "unmounted-row" || calls >= 2) && messages().some(({ info }) => info.id === id),
    } },
    isPinned: false,
    showScrollButton: false,
    goToBottom: () => {},
    releaseAutoFollow: probe("release"),
    loadMoreMessages: async (session, direction) => {
      const call = ++calls;
      probe(`load:${session}:${direction}`)();
      if (scenario === "held") {
        await new Promise<void>((resolve) => { held.set(session, resolve); });
        return;
      }
      const id = scenario === "initial" || call === 2 ? "msg_1" : `page_${call}`;
      if (scenario === "cancel") searchIsCurrent = false;
      messages.set([record(id, 9 - call), ...messages()]);
    },
  }));
  const search = (id: string) => {
    void controller().loadHistoryUntilMessage(id, { maxBatches: 3, shouldContinue: () => searchIsCurrent })
      .then((result) => found.set(String(result)));
  };
  return (
    <View>
      <Text testID="result">{found() ?? "Waiting"}</Text>
      <Text testID="loading">{controller().isLoadingOlder ? "Loading" : "Idle"}</Text>
      <View testID="search" role="button" onPress={() => search("msg_1")}><Text>Search</Text></View>
      <View testID="cached" role="button" onPress={() => search("msg_9")}><Text>Search cached row</Text></View>
      <View testID="absent" role="button" onPress={() => search("missing")}><Text>Search for missing row</Text></View>
      <View testID="initial" role="button" onPress={() => firstLoading.set(false)}><Text>Finish initial page</Text></View>
      <View testID="earlier" role="button" onPress={() => void controller().loadEarlier()}><Text>Load earlier</Text></View>
      <View testID="move" role="button" onPress={() => key.set("B")}><Text>Change timeline</Text></View>
      <View testID="return" role="button" onPress={() => key.set("A")}><Text>Return to first timeline</Text></View>
      <View testID="finish-a" role="button" onPress={() => held.get("A")?.()}><Text>Finish first request</Text></View>
      <View testID="prepend" role="button" onPress={() => {
        messages.set([record("msg_1", 1), ...messages()]);
        held.get(key())?.();
      }}><Text>Publish older rows</Text></View>
    </View>
  );
}

mount(Fixture);
