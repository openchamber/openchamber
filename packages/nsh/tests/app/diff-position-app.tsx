import { mount, signal, Text, View } from "nsh";
import React from "react";

import type { FileEntry } from "@/components/views/diffView/types";

import { createDiffScroller } from "../../src/app/diff/diff-scroller";
import { useDiffViewScrollAlignment } from "../../src/ported/components/views/diffView/useDiffViewScrollAlignment";
import { useReadingAnchor } from "../../src/ported/hooks/useReadingAnchor";
import { useHook } from "../../src/state/hooks/use-hook";
import { Button } from "../../src/ui/button";
import { ScrollableOverlay } from "../../src/ui/scrollable-overlay";
import { StackedDiffWindow } from "../../src/ui/stacked-diff-window";

// Changes' stacked list without Git: windowed rows of 50 points (36 until their row is near), the scroller DiffScreen
// feeds from layout, and the two hooks that own its position. "Target" asks for file 70 as a tab's target does;
// "Last" asks for the last file, which cannot reach the top until "Open last" makes it 900 points tall, as its diff does once read;
// "Rebuild" makes the list again, at its top, as leaving and reopening the panel's list does;
// "Grow" makes file 0, above the viewport, 500 points taller as a refresh of its diff does.
const FILES: FileEntry[] = Array.from({ length: 100 }, (_, index) => (
  { path: `file-${index}`, index: " ", working_dir: "M", insertions: 1, deletions: 0, isNew: false }
));
const NONE: ReadonlySet<string> = new Set();
const ignore = () => {};

function usePosition(nonce: number, target: string, scroller: ReturnType<typeof createDiffScroller>) {
  const diffScrollRef = React.useRef(scroller.alignment);
  const pendingScrollTargetRef = React.useRef<string | null>(null);
  const shouldPinAfterAlignRef = React.useRef(false);
  const pendingScrollFrameRef = React.useRef<number | null>(null);
  if (nonce > 0 && pendingScrollTargetRef.current === null) pendingScrollTargetRef.current = target;
  useReadingAnchor(scroller.anchor);
  useDiffViewScrollAlignment({
    getFileSection: scroller.section, diffScrollRef, pendingScrollTargetRef, shouldPinAfterAlignRef, setPinnedStackedTarget: ignore,
    pendingScrollFrameRef, scrollRequestNonce: nonce, requestContextKey: "fixture", comparisonKey: null, visible: true,
    pinSelectedFileHeaderToTopOnNavigate: false,
  });
}

function DiffPositionFixture() {
  const scroller = createDiffScroller();
  const nonce = signal(0);
  const target = signal("file-70");
  const extra = signal(0);
  const opened = signal(0);
  const builds = signal(0);
  const live = signal<ReadonlySet<string>>(NONE);
  useHook(() => usePosition(nonce(), target(), scroller));
  return (
    <View class="flex-1">
      <View class="h-10 flex-row gap-2">
        <Button testID="target" label="Target" onPress={() => nonce.update((value) => value + 1)} />
        <Button testID="grow" label="Grow" onPress={() => extra.set(500)} />
        <Button testID="last" label="Last" onPress={() => { target.set("file-99"); nonce.set(1); }} />
        <Button testID="open-last" label="Open last" onPress={() => opened.set(850)} />
        <Button testID="rebuild" label="Rebuild" onPress={() => builds.update((value) => value + 1)} />
        <Text testID="live">{`live ${live().size}`}</Text>
      </View>
      <View testID="viewport" class="min-h-0 flex-1" onLayout={(event) => scroller.setHeight(event.bounds.size.height)}>
        <Each of={[builds()]}>{() => <ScrollableOverlay ref={scroller.setNode} onScroll={scroller.setScroll} outerClass="min-h-0 h-full" disableHorizontal>
          <StackedDiffWindow
            testID="stack"
            files={FILES}
            windowed
            expandedFiles={NONE}
            pinnedFiles={new Set(["file-0"])}
            nearFiles={scroller.near()}
            registerPlaceholder={ignore}
            onActivate={ignore}
            onLiveChange={(path: string, on: boolean) => {
              const next = new Set(live());
              if (on) next.add(path);
              else next.delete(path);
              live.set(next);
            }}
            onRowLayout={scroller.setRow}
            renderEntry={(file: FileEntry) => (
              <View testID={file.path} style={{ height: 50 + (file.path === "file-0" ? extra() : file.path === "file-99" ? opened() : 0) }}><Text>{file.path}</Text></View>
            )}
          />
        </ScrollableOverlay>}</Each>
      </View>
    </View>
  );
}

mount(DiffPositionFixture);
