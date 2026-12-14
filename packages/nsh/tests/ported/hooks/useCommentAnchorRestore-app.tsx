import { mount, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { useCommentAnchorRestore } from "../../../src/ported/hooks/useCommentAnchorRestore";
import type { CommentAnchorRestoreOptions, RestoredCommentAnchor } from "../../../src/ported/hooks/useCommentAnchorRestore";
import { useHook } from "../../../src/state/hooks/use-hook";
import { Button } from "../../../src/ui/button";

const anchor = { text: "selected", start: 0, prefix: "", suffix: " text" };
const pageBounds = { origin: { x: 12, y: 34 }, size: { width: 40, height: 16 } };

function Fixture() {
  const mounted = signal(false);
  const active = signal(true);
  const requested = signal(0);
  const result = signal("");
  const scopeRef: CommentAnchorRestoreOptions["scopeRef"] = { current: null };
  const pendingRef: CommentAnchorRestoreOptions["pendingRef"] = { current: null };
  let oldAttached = true;
  let notify: (() => void) | undefined;
  let deliver: ((value: RestoredCommentAnchor | null) => void) | undefined;
  const observeScope = (_scope: ViewRef, changed: () => void) => {
    notify = changed;
    return () => { notify = undefined; };
  };
  const resolveRange = (_scope: ViewRef, messageId: string, quote: typeof anchor) => {
    result.set(`target:${messageId}:${quote.text}`);
    requested.update((count) => count + 1);
    return new Promise<RestoredCommentAnchor | null>((resolve) => { deliver = resolve; });
  };

  useHook(() => useCommentAnchorRestore({
    active: mounted() && active(), answers: true, scopeRef, pendingRef, messageId: "assistant-message", anchor,
    observeScope, resolveRange,
    onRestored: (bounds) => result.set(`restored:${bounds.origin.x}:${bounds.origin.y}:${bounds.size.width}`),
  }));

  return (
    <View ref={(node) => {
      scopeRef.current = node;
      pendingRef.current = { range: { start: node, end: node, attached: () => oldAttached } };
      mounted.set(true);
    }}>
      <Button testID="notify" label="Notify" onPress={() => notify?.()} />
      <Button testID="detach" label="Detach" onPress={() => { oldAttached = false; notify?.(); notify?.(); }} />
      <Button testID="disable" label="Disable" onPress={() => active.set(false)} />
      <Button testID="finish" label="Finish" onPress={() => {
        const current = scopeRef.current;
        if (current) deliver?.({ range: { start: current, end: current, attached: () => true }, pageBounds });
      }} />
      <Text>{`requested:${requested()}`}</Text>
      <Text>{result()}</Text>
    </View>
  );
}

mount(Fixture);
