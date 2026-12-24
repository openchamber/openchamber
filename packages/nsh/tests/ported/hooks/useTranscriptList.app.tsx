import { List, mount, signal, Text, View } from "nsh";

import type { TimelineRow } from "@/components/chat/lib/turns/timelineRows";

import { probe } from "../../../harness/probe";
import { useTranscriptList } from "../../../src/ported/hooks/useTranscriptList";
import type { NativeTimelineListHandle } from "../../../src/ported/hooks/useTranscriptList";
import { useHook } from "../../../src/state/hooks/use-hook";
import { Button } from "../../../src/ui/button";

type Handle = { current: NativeTimelineListHandle | null };
const item = (index: number): TimelineRow => {
  const key = `row-${index}`;
  return {
    kind: "ungrouped", key,
    entry: { kind: "ungrouped", key, message: { info: { id: key, sessionID: "fixture", role: "user", time: { created: index } }, parts: [] } },
  };
};
const initialRows = Array.from({ length: 8 }, (_, index) => item(index + 1));

function Fixture() {
  const sessionKey = signal("first");
  const rows = signal<readonly TimelineRow[]>(initialRows);
  const listRef: Handle = { current: null };
  const registerList = (list: NativeTimelineListHandle | null, key?: string) => probe(`list:${key}:${Boolean(list)}`)();
  const onIsAtEndChange = (atEnd: boolean) => probe(`end:${atEnd}`)();
  const binding = useHook(() => useTranscriptList({
    sessionKey: sessionKey(), rows: rows(), stickyRowIndices: undefined, endPinningReleased: false,
    listRef, registerList, onIsAtEndChange, onListMetricsChange: (metrics) => probe(`metrics:${metrics.headerSize}:${metrics.footerSize}`)(),
  }));
  return (
    <View class="w-80 gap-1">
      <Button testID="inspect" label="Inspect rows" onPress={() => probe(`rows:${listRef.current?.getState().data.length}`)()} />
      <Button testID="append" label="Append row" onPress={() => rows.set([...rows(), item(9)])} />
      <Button testID="end" label="Scroll to end" onPress={() => listRef.current?.scrollToEnd({ animated: false })} />
      <Button testID="switch" label="Switch session" onPress={() => sessionKey.set("second")} />
      <List {...binding().listProps} each={binding().listProps.each} testID="list" class="h-28" estimatedItemSize={32} ref={binding().setScroller}
        header={<View class="h-8" onLayout={binding().onHeaderLayout}><Text>Header</Text></View>}
        footer={<View class="h-6" onLayout={binding().onFooterLayout}><Text>Footer</Text></View>}>
        {(row) => <View testID={row().key} class="h-8"><Text>{row().key}</Text></View>}
      </List>
    </View>
  );
}

mount(Fixture);
