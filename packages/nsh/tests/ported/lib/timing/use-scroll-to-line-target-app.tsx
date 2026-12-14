import { Storage, Text, View, host, mount, signal } from "nsh";

import { useScrollToLineTarget } from "../../../../src/ported/lib/timing/useScrollToLineTarget";
import { useHook } from "../../../../src/state/hooks/use-hook";

import { SCROLL_TARGET_KEY } from "./use-scroll-to-line-target-keys";

const log: string[] = [];
const record = (entry: string) => {
  log.push(entry);
  void Storage.setItem(SCROLL_TARGET_KEY, JSON.stringify(log));
};

const renderAfter = Number(host.params.renderAfter ?? 3);
let attempts = 0;
const viewer = {
  scrollToLine: (target: { lineNumber: number; side: "additions" | "deletions"; align: "center" }) => {
    attempts += 1;
    record(`attempt:${target.lineNumber}:${target.side}:${target.align}`);
    return renderAfter >= 0 && attempts > renderAfter;
  },
};
const viewerRef = { current: viewer };
const onReached = () => record("reached");

function Target() {
  const target = signal<{ line: number; side: "additions" | "deletions"; nonce: number } | null>(null);
  useHook(() => {
    useScrollToLineTarget({ viewerRef, target: target(), revision: "diff", onReached });
    return null;
  });
  return (
    <View testID="go" role="button" accessibilityLabel="go" onPress={() => target.set({ line: 42, side: "deletions", nonce: 1 })}>
      <Text>go</Text>
    </View>
  );
}

mount(() => <Target />);
