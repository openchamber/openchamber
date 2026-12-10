import { effect, List, untracked, View } from "nsh";
import type { ListRef, ScrollEvent } from "nsh";
import { Perf } from "openchamber-native";

import type { TranscriptStore } from "../stores/transcript";
import type { Row } from "./rows";
import { FoldRow, FooterRow, GroupRow, ReasoningRow, TextRow, ToolRow, UserRow } from "./TranscriptRows";

const asUser = (row: Row) => (row.kind === "user" ? row : null);
const asFold = (row: Row) => (row.kind === "fold" ? row : null);
const asGroup = (row: Row) => (row.kind === "group" ? row : null);
const asTool = (row: Row) => (row.kind === "tool" ? row : null);
const asReasoning = (row: Row) => (row.kind === "reasoning" ? row : null);
const asText = (row: Row) => (row.kind === "text" ? row : null);
const asFooter = (row: Row) => (row.kind === "footer" ? row : null);

const TAIL_RESERVE = 208;

export function Transcript(props: { store: TranscriptStore; topInset?: number; tailReserve?: number; gutter?: string }) {
  const store = props.store;
  let list: ListRef | undefined;
  effect(() => {
    const sent = store.sentPrompt();
    if (!sent) return;
    const index = untracked(() => store.rows().findIndex((row) => row.kind === "user" && row.messageId === sent));
    if (index >= 0) list?.scrollToIndex({ index, animated: false, viewPosition: 0 });
  });

  effect(() => {
    const request = store.scrollRequest();
    if (!request) return;
    if ("end" in request) list?.scrollToEnd({ animated: false });
    else list?.scrollToIndex({ index: request.index, animated: false, viewPosition: 0 });
  });

  const flags = Perf.flags();
  let travelled = 0;
  let last: number | null = null;
  let logged = 0;
  const onScroll = flags.scrollLog
    ? (event: ScrollEvent) => {
        const y = event.offset.y;
        if (last !== null) travelled += Math.abs(y - last);
        last = y;
        const now = Date.now();
        if (now - logged >= 250) {
          logged = now;
          Perf.log(`scroll ${Math.round(travelled)} ${Math.round(y)}`);
        }
      }
    : undefined;

  return (
    <List
      ref={(node: ListRef) => (list = node)}
      each={store.rows()}
      keyExtractor={(row: Row) => row.key}
      stickyHeaderIndices={store.sticky()}
      estimatedItemSize={96}
      initialScrollAtEnd
      onScroll={onScroll}
      scrollEventThrottle={flags.scrollLog ? 100 : undefined}
      testID="transcript"
      class="flex-1"
      contentStyle={{ paddingTop: props.topInset ?? 48, paddingBottom: props.tailReserve ?? TAIL_RESERVE }}
    >
      {(row: () => Row) => (
        <View class="w-full items-center bg-background">
          <View class={`w-full max-w-[768px] ${props.gutter ?? "px-6"}`}>
            <If when={asUser(row())}>{(r) => <UserRow row={r} />}</If>
            <If when={asFold(row())}>{(r) => <FoldRow row={r} onToggle={() => store.toggle(r())} />}</If>
            <If when={asGroup(row())}>{(r) => <GroupRow row={r} onToggle={() => store.toggle(r())} />}</If>
            <If when={asTool(row())}>{(r) => <ToolRow row={r} onToggle={() => store.toggle(r())} />}</If>
            <If when={asReasoning(row())}>{(r) => <ReasoningRow row={r} onToggle={() => store.toggle(r())} />}</If>
            <If when={asText(row())}>{(r) => <TextRow row={r} onSelect={store.select} />}</If>
            <If when={asFooter(row())}>{(r) => <FooterRow row={r} />}</If>
          </View>
        </View>
      )}
    </List>
  );
}
