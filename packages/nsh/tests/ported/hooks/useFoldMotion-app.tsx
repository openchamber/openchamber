import { mount, signal, Text, View } from "nsh";
import type { RenderRow, TurnEntry, ToggleTurnActivity } from "@/components/chat/timeline/types";

import { useFoldMotion } from "../../../src/ported/hooks/useFoldMotion";
import type { FoldMotionListHandle } from "../../../src/ported/hooks/useFoldMotion";
import { useHook } from "../../../src/state/hooks/use-hook";
import { Button } from "../../../src/ui/button";

const entry: TurnEntry = {
  key: "turn:sample", kind: "turn", isLastTurn: true,
  turn: {
    turnId: "sample", userMessageId: "prompt",
    userMessage: { parts: [], info: { role: "user", id: "prompt", sessionID: "session", time: { created: 1 } } },
    messages: [], assistantMessageIds: [], assistantMessages: [], activityParts: [], summary: {},
    hasTools: false, hasReasoning: false, stream: { isStreaming: false, isRetrying: false },
  },
};
const rowFields = { entry, gapBelow: false, sessionPrompt: false };
const open: RenderRow[] = [
  { ...rowFields, kind: "turn-fold", key: "line:sample", live: true, depth: 0 },
  { ...rowFields, kind: "turn-message", key: "work", messageId: "work", slice: null, depth: 1 },
];
const closed: RenderRow[] = [{ ...rowFields, kind: "turn-fold", key: "line:sample", live: false, depth: 0 }];
const expansion = new Map([["line:sample", true]]);

function Fixture() {
  const rows = signal(open);
  const session = signal("session");
  const above = signal(false);
  const capture = signal("");
  const replay = signal("");
  const options = signal("");
  const list: FoldMotionListHandle = {
    isAboveViewport: () => above(),
    captureFold: (key, inside) => {
      capture.set(`capture:${key}:${[...inside].join(",")}`);
      return () => replay.set(`replay:${key}`);
    },
    captureShift: () => null,
    stop: () => replay.set("motion stopped"),
  };
  const listRef = { current: list };
  const toggle: ToggleTurnActivity = (key, next) => {
    options.set(`toggle:${key}:${JSON.stringify(next)}`);
    rows.set(closed);
  };
  const motion = useHook(() => useFoldMotion(listRef, session(), rows(), expansion, toggle));
  const settle = () => {
    motion().captureSelfClosing(rows(), closed);
    rows.set(closed);
  };
  return (
    <View>
      <Button testID="manual" label="Close activity" onPress={() => motion().toggle("line:sample", { open: false })} />
      <Button testID="deep" label="Close descendants" onPress={() => motion().toggle("line:sample", { open: false, deep: true })} />
      <Button testID="settle" label="Settle" onPress={settle} />
      <Button testID="above" label="Settle above viewport" onPress={() => { above.set(true); settle(); }} />
      <Button testID="session" label="Switch session" onPress={() => session.set("another")} />
      <Text>{capture()}</Text><Text>{replay()}</Text><Text>{options()}</Text>
    </View>
  );
}

mount(Fixture);
