import { mount, signal, Text, View } from "nsh";
import type { RefObject } from "react";
import type { MessageListHandle } from "@/components/chat/timeline/types";

import { useMessageListHandle } from "../../../../../src/ported/components/chat/timeline/useMessageListHandle";
import type { TimelineListSurface } from "../../../../../src/ported/components/chat/timeline/useMessageListHandle";
import { useHook } from "../../../../../src/state/hooks/use-hook";

const positions = [
  { key: "u1", top: 0 }, { key: "a1", top: 60 }, { key: "u2", top: 560 },
  { key: "step-tool", top: 620 }, { key: "step-prose", top: 660 }, { key: "a2", top: 1160 },
  { key: "u3", top: 1660 }, { key: "a3", top: 1720 }, { key: "fold", top: 2200 },
];
const rowIndexByKey = new Map(positions.map(({ key }, index) => [key, index]));
const indexes = {
  rowIndexByKey,
  messageIndexMap: new Map([...rowIndexByKey, ["step", 3], ["quoted", 8]]),
  turnIndexMap: new Map([["u1", 0], ["u2", 2], ["u3", 6]]),
  foldKeysByMessageId: new Map([["quoted", ["outer", "tools"]]]),
  turnByAssistantMessageId: new Map([["quoted", "u3"]]),
};

function Fixture() {
  const session = signal("session-a");
  const offset = signal(1920);
  const growth = signal(0);
  const reported = signal("");
  const folds = signal<string[]>([]);
  const indexJumps = signal<number[]>([]);
  const userListeners = new Set<() => void>();
  const ref: RefObject<MessageListHandle | null> = { current: null };

  const row: TimelineListSurface["row"] = (key) => {
    const entry = positions.find((position) => position.key === key);
    if (!entry) return null;
    return { top: entry.top + (entry.top > 60 ? growth() : 0), height: key.startsWith("u") ? 60 : 500 };
  };
  const list: TimelineListSurface = {
    row,
    viewport: () => ({ offset: offset(), height: 800, maxOffset: 3000 }),
    message: (id) => id === "quoted" ? folds().includes("tools") ? row("fold") : null : row(id),
    turn: (id) => row(id),
    mountedMessages: () => positions.flatMap(({ key }) => {
      const box = row(key);
      return box ? [{ messageId: key, top: box.top, height: box.height }] : [];
    }),
    scrollToOffset: (value) => offset.set(value),
    scrollToIndex: (index) => {
      indexJumps.update((before) => [...before, index]);
      offset.set(row(positions[index].key)?.top ?? 0);
    },
    scrollToEnd: () => offset.set(3000),
    onUserScrollIntent: (listener) => {
      userListeners.add(listener);
      return () => { userListeners.delete(listener); };
    },
  };
  const listRef = { current: list };
  const expandTurnActivity = (key: string) => {
    folds.update((before) => [...before, key]);
    return true;
  };
  useHook(() => useMessageListHandle(ref, {
    sessionKey: session(), listRef, rows: positions, indexes, expandTurnActivity, unreadReply: null,
  }));
  const grow = () => growth.update((value) => value + 150);
  const action = (id: string, run: () => void) => <View testID={id} role="button" onPress={run}><Text>{id}</Text></View>;
  return (
    <View>
      <Text>{`Offset: ${offset()}`}</Text>
      <Text>{`Report: ${reported()}`}</Text>
      <Text>{`Folds: ${folds().join(",")}`}</Text>
      <Text>{`Index jumps: ${indexJumps().join(",")}`}</Text>
      {action("message-a2", () => reported.set(String(ref.current?.scrollToMessageId("a2"))))}
      {action("grow-first", grow)}
      {action("wheel", () => { for (const listener of [...userListeners]) listener(); })}
      {action("change-session", () => session.set("session-b"))}
      {action("quote", () => reported.set(String(ref.current?.scrollToMessageId("quoted"))))}
      {action("missing", () => reported.set(String(ref.current?.scrollToMessageId("unloaded"))))}
      {action("capture", () => reported.set(JSON.stringify(ref.current?.captureViewportAnchor())))}
      {action("restore", () => reported.set(ref.current?.alignViewportAnchor({ messageId: "a2", offsetTop: 76 }) ?? "missing"))}
      {action("turn", () => reported.set(String(ref.current?.scrollToTurnId("u2", { behavior: "smooth" }))))}
      {action("bottom", () => ref.current?.scrollToBottom())}
    </View>
  );
}

mount(() => <Fixture />);
