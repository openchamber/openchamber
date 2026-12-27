import "../../src/host/install";

import { effect, mount, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";

import { createTranscriptSelection } from "../../src/chat/live-selection";
import type { Row } from "../../src/chat/rows";
import { Button } from "../../src/ui/button";

const KEYS = ["a", "b", "c", "d"];
const ROWS = KEYS.map((key): Row => ({ kind: "text", key, turnId: "turn_1", depth: 0, partId: key, live: false }));
const top = signal(100);
const copied = signal("");
const place = signal("");
const container = signal<ViewRef | null>(null);

const selection = createTranscriptSelection({
  rows: () => ROWS,
  indexOfRowKey: ({ rowKey }) => KEYS.indexOf(rowKey),
  messageOfRow: () => "msg_1",
  select: copied.set,
  quotes: { capture: () => null },
});
const select = (text: string, from: string, to: string) =>
  selection.observe({ text, anchor: { key: from }, focus: { key: to }, dragging: false, pageBounds: { origin: { x: 10, y: 120 }, size: { width: 50, height: 20 } } });
const onContainer = (run: (view: ViewRef) => void) => () => {
  const view = untracked(container);
  if (view) run(view);
};

function SelectedRow(props: { name: string }) {
  const view = signal<ViewRef | null>(null);
  effect(() => {
    const node = view();
    if (node && selection.anchorKey() === props.name) untracked(() => selection.followAnchor(props.name, node));
  });
  return <View ref={view.set} class="h-10"><Text>{props.name}</Text></View>;
}

mount(() => (
  <View class="flex-1">
    <View ref={container.set} class="absolute" style={{ top: top() }}>
      <Each of={KEYS} key={(key) => key}>{(key) => <SelectedRow name={key()} />}</Each>
    </View>
    <Button testID="select" label="Select" onPress={() => select("first", "a", "a")} />
    <Button testID="select-other" label="Select other" onPress={() => select("second", "c", "d")} />
    <Button testID="deselect" label="Deselect" onPress={() => select("", "a", "a")} />
    <Button testID="comment" label="Comment" onPress={() => selection.driver.hold?.()} />
    <Button testID="close" label="Close" onPress={() => selection.driver.release?.()} />
    <Button testID="move" label="Move" onPress={() => top.set(60)} />
    <Button testID="scrolled" label="Scrolled" onPress={() => selection.scrolled()} />
    <Button testID="read" label="Read" onPress={onContainer((view) => place.set(String(selection.driver.measure(view)?.top)))} />
    <Text testID="place">{`place ${place()}`}</Text>
    <Text testID="held">{`held ${selection.held().join(",")}`}</Text>
    <Text testID="copied">{`copied ${copied()}`}</Text>
  </View>
));
