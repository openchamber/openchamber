import { List, signal, Text, View } from "nsh";
import type { Accessor } from "nsh";
import { Data, MessageText } from "openchamber-native";
import type { TranscriptState } from "openchamber-native";

import { sessions, status, transcript } from "../sources/desktop-data";

let rowRenders = 0;
const timingLine = signal("");

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
}

function readTiming() {
  const t = Data.timing();
  const deltas = t.deltas.reduce((a, b) => a + b, 0);
  const show = (values: number[]) => `${percentile(values, 0.5).toFixed(0)}/${percentile(values, 0.95).toFixed(0)}`;
  timingLine.set(
    `wakes ${t.wait.length} deltas ${deltas} wait ${show(t.wait)} apply ${show(t.apply)} render ${show(t.render)} µs p50/p95 rowRenders ${rowRenders}`,
  );
}

function Diagnostics() {
  return (
    <View class="flex-row items-center gap-3 border-t border-border px-4 py-1">
      <View testID="timing-read" role="button" onPress={readTiming}>
        <Text class="text-xs text-foreground">Timing</Text>
      </View>
      <View
        testID="timing-reset"
        role="button"
        onPress={() => {
          Data.resetTiming();
          rowRenders = 0;
          timingLine.set("");
        }}
      >
        <Text class="text-xs text-foreground">Reset</Text>
      </View>
      <Text testID="timing" class="text-xs text-foreground opacity-60">{timingLine()}</Text>
    </View>
  );
}

function SessionList() {
  return (
    <View testID="sessions" class="w-72 border-r border-border bg-background">
      <Text class="px-3 py-2 text-xs text-foreground opacity-60">{status().project || "No project"}</Text>
      <List
        each={sessions().items}
        keyExtractor={(session) => session.id}
        estimatedItemSize={36}
        style={{ flex: 1 }}
      >
        {(session) => (
          <View
            testID={`session-${session().id}`}
            role="button"
            onPress={() => Data.openSession(session().id)}
            class={`px-3 py-2 ${transcript().session === session().id ? "bg-btn-ghost-bg-hover" : ""}`}
          >
            <Text class="text-sm text-foreground whitespace-nowrap">{session().title || session().id}</Text>
          </View>
        )}
      </List>
    </View>
  );
}

function MessageRow(props: { row: () => import("openchamber-native").Row }) {
  rowRenders += 1;
  return (
    <View testID={`row-${props.row().id}`} class="gap-1 px-4 py-2">
      <Text class="text-xs text-foreground opacity-60">{props.row().role}</Text>
      <MessageText id={props.row().id} streaming={props.row().open} />
      <Each of={props.row().tools}>
        {(tool) => <Text class="text-xs text-foreground opacity-60">{`${tool().title} · ${tool().status}`}</Text>}
      </Each>
    </View>
  );
}

const NO_ROWS: TranscriptState = { session: "", rows: [], loaded: false };

function TranscriptView() {
  // The rows' own accessor converts every row on each change, so only this screen asks for it.
  const source = signal<{ read: Accessor<TranscriptState> } | null>(null);
  void Promise.resolve(Data.transcriptRows()).then((read) => source.set({ read }));
  const rows = () => (source()?.read() ?? NO_ROWS).rows;
  return (
    <View testID="transcript" class="flex-1">
      <View class="flex-row items-center justify-between border-b border-border px-4 py-2">
        <Text testID="status" class="text-xs text-foreground opacity-60">
          {`${status().state}${status().error ? ` · ${status().error}` : ""}`}
        </Text>
        <Text testID="row-count" class="text-xs text-foreground opacity-60">{`${rows().length} messages`}</Text>
      </View>
      <List
        each={rows()}
        keyExtractor={(row) => row.id}
        estimatedItemSize={80}
        alignment="bottom"
        style={{ flex: 1 }}
      >
        {(row) => <MessageRow row={row} />}
      </List>
      <Diagnostics />
    </View>
  );
}

export function DataScreen() {
  return (
    <View testID="data-screen" class="flex-1 flex-row bg-background">
      <SessionList />
      <TranscriptView />
    </View>
  );
}
