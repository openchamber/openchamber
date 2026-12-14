import { Storage, Text, View, mount, signal } from "nsh";

import { useMarkdownTableMeasurement } from "../../../src/ported/hooks/useMarkdownTableMeasurement";
import type { MeasuredLayout } from "../../../src/ported/hooks/useMarkdownTableMeasurement";
import { useHook } from "../../../src/state/hooks/use-hook";

import { TABLE_MEASUREMENT_KEY } from "./use-markdown-table-measurement-keys";

const log: string[] = [];
const record = (entry: string) => {
  log.push(entry);
  void Storage.setItem(TABLE_MEASUREMENT_KEY, JSON.stringify(log));
};

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress} class="h-6">
      <Text>{props.id}</Text>
    </View>
  );
}

const read = (table: MeasuredLayout, container: MeasuredLayout, chat: MeasuredLayout | null) => {
  record(`read:${table.width}:${container.width}:${chat ? chat.width : "none"}`);
};

function Measured() {
  const width = signal(300);
  const settled = signal(false);
  const measureChat = signal(false);
  const table = signal<MeasuredLayout | null>(null);
  const container = signal<MeasuredLayout | null>(null);
  const chat = signal<MeasuredLayout | null>(null);
  const size = ({ bounds }: { bounds: { size: { width: number; height: number } } }) => ({ width: bounds.size.width, height: bounds.size.height });
  useHook(() => {
    useMarkdownTableMeasurement(table(), container(), settled(), measureChat(), read, chat());
    return null;
  });
  return (
    <View class="w-[600px] gap-2">
      <Button id="settle" onPress={() => settled.set(true)} />
      <Button id="widen" onPress={() => width.set(400)} />
      <Button id="chat" onPress={() => measureChat.set(true)} />
      <View class="w-[500px]" onLayout={(event) => chat.set(size(event))}>
        <View style={{ width: width() }} onLayout={(event) => container.set(size(event))}>
          <View class="w-[120px] h-6" onLayout={(event) => table.set(size(event))} />
        </View>
      </View>
    </View>
  );
}

mount(() => <Measured />);
