import { mount, signal, Text, View } from "nsh";

import { useMessageSelectionClicks } from "../../../../../src/ported/components/chat/messageSelection/useMessageSelectionClicks";
import type { MessageSelectionClickSource, MessageSelectionPress } from "../../../../../src/ported/components/chat/messageSelection/useMessageSelectionClicks";
import { useHook } from "../../../../../src/state/hooks/use-hook";
import { Button } from "../../../../../src/ui/button";

function Fixture() {
  const enabled = signal(false);
  const hasDirectory = signal(true);
  const result = signal("");
  const source: MessageSelectionClickSource = {
    isSelecting: (sessionId) => enabled() && sessionId === "fixture-session",
    toggle: (sessionId, unitKey) => result.set(`toggle:${sessionId}:${unitKey}`),
    selectRange: (sessionId, unitKey, orderedKeys) => result.set(`range:${sessionId}:${unitKey}:${orderedKeys.join(",")}`),
    readLoadedUnitKeys: (directory, sessionId) => directory === "/workspace" && sessionId === "fixture-session"
      ? ["prompt:first", "answer:first", "prompt:unmounted", "answer:last"]
      : null,
  };
  const selection = useHook(() => useMessageSelectionClicks("fixture-session", hasDirectory() ? "/workspace" : null, source));
  const press = (event: MessageSelectionPress) => {
    if (!selection().onClickCapture?.(event)) result.set("normal child action");
  };
  return (
    <View>
      <Button testID="select" label="Start selecting" onPress={() => enabled.set(true)} />
      <Button testID="unit" label="Answer" onPress={() => press({ unitKey: "answer:last", shift: false })} />
      <Button testID="range" label="Shift Answer" onPress={() => press({ unitKey: "answer:last", shift: true })} />
      <Button testID="unmarked" label="Unmarked control" onPress={() => press({ unitKey: null, shift: false })} />
      <Button testID="no-directory" label="No directory" onPress={() => hasDirectory.set(false)} />
      <Text>{result()}</Text>
    </View>
  );
}

mount(Fixture);
