import { Text, View, mount, signal } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { createChatReadAloud } from "../../src/app/chat/chat-read-aloud";
import type { Row } from "../../src/chat/rows";
import type { createReadAloud } from "../../src/lib/voice/read-aloud";

type Answer = Extract<Row, { kind: "footer" }>;

const answer = (messageId: string): Answer => ({
  kind: "footer", key: messageId, turnId: messageId, messageId, created: 0, timestamp: 0, hasText: true, providerId: null, modelId: null,
  variant: null, agent: "build", durationMs: 1, error: null, changedPaths: [],
});

const session = signal("ses_a");
const rows = signal<Row[]>([answer("a1")]);
const loaded = signal(false);
const working = signal(false);
const reading = signal<string | null>(null);
const log = signal<string[]>([]);
const note = (line: string) => log.update((lines) => [...lines, line]);

let deliver: (() => void) | null = null;
let slow = false;

const player: ReturnType<typeof createReadAloud> = {
  available: true,
  enabled: () => true,
  isReading: (key) => reading() === key,
  play: (key, text, options) => {
    if (options?.canStart?.() === false) return Promise.resolve();
    reading.set(key);
    note(`play ${key}: ${text}`);
    return Promise.resolve();
  },
  stop: (key) => {
    if (reading() !== key) return;
    reading.set(null);
    note(`stop ${key}`);
  },
  stopOwn: () => {
    if (reading() === null) return;
    reading.set(null);
    note("left");
  },
};

useConfigStore.setState({ autoReadAloudEnabled: true });

function Page() {
  const readAloud = createChatReadAloud({
    sessionId: session, directory: () => "/work", rows, loaded, working,
    lastMessageId: () => {
      const last = rows().at(-1);
      return last?.kind === "footer" ? last.messageId : undefined;
    },
    scope: () => {
      const id = session();
      return { isCurrent: () => session() === id };
    },
    readText: (_scope, row) => slow
      ? new Promise<string>((resolve) => { deliver = () => resolve(`text of ${row.messageId}`); })
      : Promise.resolve(`text of ${row.messageId}`),
  }, player);
  const button = (id: string) => () => {
    const control = readAloud(answer(id));
    return <Button id={`${control?.playing ? "stop" : "read"}-${id}`} onPress={() => control?.toggle()} />;
  };
  return <View>{button("a1")}{button("a2")}</View>;
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress} class="h-6">
      <Text>{props.id}</Text>
    </View>
  );
}

const finish = (id: string) => {
  rows.update((current) => [...current, answer(id)]);
  working.set(false);
};

mount(() => (
  <View class="gap-2">
    <Page />
    <Button id="load" onPress={() => loaded.set(true)} />
    <Button id="run" onPress={() => working.set(true)} />
    <Button id="finish-a2" onPress={() => finish("a2")} />
    <Button id="other-chat" onPress={() => { loaded.set(false); session.set("ses_b"); rows.set([answer("b1")]); loaded.set(true); }} />
    <Button id="slow" onPress={() => { slow = true; }} />
    <Button id="deliver" onPress={() => deliver?.()} />
    <Text testID="log">{`log: ${log().join(" | ")}`}</Text>
  </View>
));
