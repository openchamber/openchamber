import { host, signal, Text, View } from "nsh";
import type { Bounds, ViewRef } from "nsh";

import type { ChatQuoteHighlightStore, ChatQuoteMark } from "@/components/chat/hooks/chatQuoteHighlightStore";

import { ChatQuoteHighlightLayer } from "../../src/ui/chat-quote-highlight-layer";
import type { ChatQuoteHighlightSurface } from "../../src/ui/chat-quote-highlight-layer";
import { chatQuoteHighlightLayerStates, COMMENT, highlightID, MESSAGE_ID, quoteAnchor } from "../../src/ui/chat-quote-highlight-layer.states";
import { probe } from "../probe";

function HighlightFrame({ state }: { state: typeof chatQuoteHighlightLayerStates[number] }) {
  const id = highlightID(state.id);
  let comment = COMMENT;
  let hasMark = state.marked === true;
  const anchor = quoteAnchor(state.text, state.page ? { kind: "ui", partId: "page" } : undefined);
  const paint = signal(false);
  const paintFocus = signal(false);
  const flash = signal(false);
  const body = signal(state.pending ? "" : state.text);
  const scope = signal("first");
  const mounted = signal(true);
  const listeners = new Set<() => void>();
  let reveal: Parameters<ChatQuoteHighlightStore["setRevealHandler"]>[0] = null;
  let pointer: Parameters<ChatQuoteHighlightSurface["subscribeMarksPointer"]>[0] | undefined;
  let ref: { measure: () => Promise<{ bounds: Bounds; pagePosition: Bounds["origin"] } | null> } | undefined;
  let tapTarget: ViewRef | undefined;
  let resolveListener: (() => void) | undefined;
  let navigationListener: (() => void) | undefined;
  let finishLoad: ((loaded: boolean) => void) | undefined;
  const emit = () => { for (const listener of listeners) listener(); };
  const mark = (): ChatQuoteMark => ({
    id: "mark", messageId: MESSAGE_ID, anchor, comment,
    updateComment: (value) => { comment = value; emit(); probe(`${id}:comment:${value}`)(); return true; },
    remove: () => { hasMark = false; emit(); probe(`${id}:remove`)(); },
  });
  const store: ChatQuoteHighlightStore = {
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setRevealHandler: (handler) => { reveal = handler; },
    getMarks: () => hasMark ? [mark()] : [],
    getChipFocus: () => state.focused ? "mark" : null,
    focusMark: () => undefined,
    publishMarks: () => undefined,
    reveal: (message, request) => reveal?.(message, request),
  };
  const surface: ChatQuoteHighlightSurface = {
    syncMarks: (marks) => {
      const matched = marks.find((mark) => mark.anchor.text === body());
      paint.set(matched !== undefined);
      paintFocus.set(matched?.focused ?? false);
    },
    resolveQuote: (message, requested) => {
      probe(`${id}:resolve:${message}`)();
      if (!body()) return { kind: "waiting" };
      if (body() !== requested.text) return { kind: "missing" };
      return { kind: "found", reveal: () => probe(`${id}:reveal:${requested.text}`)() };
    },
    flashQuote: (quote) => flash.set(quote !== null),
    subscribeQuote: (_message, _anchor, callback) => {
      resolveListener = callback;
      return () => { resolveListener = undefined; };
    },
    subscribeNavigationIntent: (callback) => {
      navigationListener = callback;
      return () => { navigationListener = undefined; };
    },
    subscribeMarksPointer: (handlers) => {
      pointer = handlers;
      return () => { pointer = undefined; };
    },
    markAt: async ({ x, y }) => {
      const target = await tapTarget?.measure();
      if (!target) return null;
      const { pagePosition, bounds } = target;
      return x >= pagePosition.x && x <= pagePosition.x + bounds.size.width && y >= pagePosition.y && y <= pagePosition.y + bounds.size.height ? "mark" : null;
    },
  };
  const hit = (kind: "hover" | "press") => {
    void ref?.measure().then((measurement) => {
      if (measurement && paint()) pointer?.[kind]("mark", { origin: measurement.pagePosition, size: measurement.bounds.size });
    });
  };
  const sourceChanged = (value: string) => { body.set(value); resolveListener?.(); };
  return (
    <View testID={id} class="gap-2 p-4" style={{ width: state.width, direction: state.direction ?? "ltr" }}>
      <View
        testID={`${id}-quote`}
        ref={(node) => { ref = node; }}
        class="self-start"
        onMouseEnter={() => hit("hover")}
        onMouseLeave={() => pointer?.leave()}
      >
        <Text class="text-[14px] leading-6">
          <Text class={paint() || flash() ? "bg-oc-text-selection" : undefined}>
            {paintFocus() ? <Text class="bg-oc-text-selection">{body() || "…"}</Text> : body() || "…"}
          </Text>
        </Text>
      </View>
      {mounted() ? (
        <ChatQuoteHighlightLayer
          store={store}
          scrollNode={surface}
          sessionKey={scope()}
          loadHistoryUntilMessage={async (message) => {
            probe(`${id}:load:${message}`)();
            if (message === "failed") throw new Error("Fixture load failed");
            if (message === "held") return new Promise((resolve) => { finishLoad = resolve; });
            return message !== "missing";
          }}
          scrollToMessage={async (message) => { probe(`${id}:scroll:${message}`)(); return true; }}
        />
      ) : null}
      {host.params.only && !host.params.state ? (
        <View class="flex-row flex-wrap gap-2">
          <View role="button" testID="reveal" onPress={() => store.reveal(MESSAGE_ID, anchor)}><Text>Reveal</Text></View>
          <View role="button" testID="supersede" onPress={() => store.reveal("replacement", quoteAnchor("Replacement"))}><Text>Replace reveal</Text></View>
          <View role="button" testID="held" onPress={() => store.reveal("held", anchor)}><Text>Hold load</Text></View>
          <View role="button" testID="missing" onPress={() => store.reveal("missing", anchor)}><Text>Missing</Text></View>
          <View role="button" testID="failed" onPress={() => store.reveal("failed", anchor)}><Text>Failed</Text></View>
          <View role="button" testID="finish-load" onPress={() => finishLoad?.(true)}><Text>Finish load</Text></View>
          <View role="button" testID="ready" onPress={() => sourceChanged(state.text)}><Text>Ready</Text></View>
          <View role="button" testID="changed" onPress={() => sourceChanged("Changed text")}><Text>Changed text</Text></View>
          <View role="button" testID="unrelated" onPress={probe(`${id}:unrelated`)}><Text>Unrelated stream</Text></View>
          <View role="button" testID="interrupt" onPress={() => navigationListener?.()}><Text>Scroll intent</Text></View>
          <View role="button" testID="switch" onPress={() => scope.set("second")}><Text>Switch session</Text></View>
          <View role="button" testID="unmount" onPress={() => mounted.set(false)}><Text>Unmount</Text></View>
          <View role="button" testID="tap-mark" ref={(node: ViewRef) => { tapTarget = node; }} onPress={() => hit("press")}><Text>Touch mark</Text></View>
        </View>
      ) : null}
    </View>
  );
}

export function ChatQuoteHighlightLayerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {chatQuoteHighlightLayerStates.filter(({ id }) => !host.params.only || id === host.params.only).map((state) => <HighlightFrame state={state} />)}
    </View>
  );
}
