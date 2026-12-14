import { host, mount, signal, Text, View } from "nsh";

import { useDiffViewScrollAlignment } from "../../../../../src/ported/components/views/diffView/useDiffViewScrollAlignment";
import type { DiffAlignmentScroller, DiffViewScrollAlignmentOptions } from "../../../../../src/ported/components/views/diffView/useDiffViewScrollAlignment";
import { useHook } from "../../../../../src/state/hooks/use-hook";
import { Button } from "../../../../../src/ui/button";

const file = "src/target.ts";

function Fixture() {
  const offset = signal(0);
  const pinned = signal<string | null>(null);
  const comparison = signal<string | null>(null);
  const context = signal("working");
  const pending: DiffViewScrollAlignmentOptions["pendingScrollTargetRef"] = { current: file };
  const request: DiffViewScrollAlignmentOptions["pendingScrollFrameRef"] = { current: null };
  const shouldPin = { current: true };
  let contentTop = 400;
  let maximum = host.params.clamped === "true" ? 0 : 5000;
  let hasSection = host.params.section !== "late";
  let listeners: { moved: () => void; readerInput: () => void } | undefined;

  const scroll: DiffAlignmentScroller = {
    readOffset: offset,
    scrollToOffset: (position) => {
      const next = Math.max(0, Math.min(maximum, position));
      if (next !== offset()) {
        offset.set(next);
        listeners?.moved();
      }
    },
    observe: (moved, readerInput) => {
      listeners = { moved, readerInput };
      return () => { listeners = undefined; };
    },
  };
  const scrollRef: DiffViewScrollAlignmentOptions["diffScrollRef"] = { current: host.params.scroller === "late" ? null : scroll };
  const getFileSection = (path: string) => path === file && hasSection ? { contentTop } : null;
  const publishPin: DiffViewScrollAlignmentOptions["setPinnedStackedTarget"] = (next) => pinned.set(next);

  useHook(() => useDiffViewScrollAlignment({
    getFileSection, diffScrollRef: scrollRef, pendingScrollTargetRef: pending,
    pendingScrollFrameRef: request, shouldPinAfterAlignRef: shouldPin, setPinnedStackedTarget: publishPin,
    scrollRequestNonce: 0, requestContextKey: context(), comparisonKey: comparison(),
    visible: true, pinSelectedFileHeaderToTopOnNavigate: host.params.pin === "true",
  }));

  const moveReader = () => { listeners?.readerInput(); offset.set(120); listeners?.moved(); };
  return (
    <View>
      <Text>{`offset:${offset()}`}</Text>
      <Text>{`pinned:${pinned() ?? ""}`}</Text>
      <Button testID="allow-scroll" label="Allow scrolling" onPress={() => { maximum = 5000; listeners?.moved(); }} />
      <Button testID="reveal-section" label="Mount section" onPress={() => { hasSection = true; }} />
      <Button testID="mount-scroller" label="Mount scroller" onPress={() => { scrollRef.current = scroll; }} />
      <Button testID="grow" label="Grow content" onPress={() => { contentTop += 200; listeners?.moved(); }} />
      <Button testID="other-writer" label="Other writer" onPress={() => { offset.set(0); listeners?.moved(); }} />
      <Button testID="reader-wheel" label="Wheel" onPress={moveReader} />
      <Button testID="reader-focus" label="Focus" onPress={moveReader} />
      <Button testID="change-scope" label="Change scope" onPress={() => context.set("branch")} />
      <Button testID="first-comparison" label="First comparison" onPress={() => comparison.set("first")} />
      <Button testID="pending-comparison" label="Pending comparison" onPress={() => comparison.set(null)} />
      <Button testID="second-comparison" label="Second comparison" onPress={() => comparison.set("second")} />
    </View>
  );
}

mount(Fixture);
