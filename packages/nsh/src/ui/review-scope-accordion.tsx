import { computed, effect, signal, View } from "nsh";
import type { JSX, ScrollEvent, ScrollRef, ViewRef } from "nsh";

import type { FileEntry } from "@/components/views/diffView/types";

import { isFindRevealFor } from "./diff-data";
import { ScrollableOverlay } from "./scrollable-overlay";
import { STACKED_DIFF_WINDOW_THRESHOLD, StackedDiffWindow } from "./stacked-diff-window";
import type { StackedEntryHandles } from "./stacked-diff-window";

export type { StackedEntryHandles };

export type ReviewScrollRef = { current: ScrollRef | null };

export type ReviewScopeAccordionProps = {
  listKey: string;
  files: FileEntry[];
  expandedFiles: ReadonlySet<string>;
  findRevealKey: string | null;
  registerSectionRef: (path: string, node: ViewRef | null) => void;
  onToggle: (path: string, expanded: boolean) => void;
  onLiveChange: (path: string, live: boolean) => void;
  renderEntry: (file: FileEntry, handles: StackedEntryHandles) => JSX.Element;
  attachReadingAnchor?: (scroller: ScrollRef) => (() => void) | void;
  nearFiles?: ReadonlySet<string>;
  onScroll?: (event: ScrollEvent) => void;
  testID?: string;
};

export function ReviewScopeAccordion(props: ReviewScopeAccordionProps) {
  const scroller = signal<ScrollRef | null>(null);
  const windowed = () => props.files.length >= STACKED_DIFF_WINDOW_THRESHOLD;
  const revealPath = () =>
    props.findRevealKey === null ? null : props.files.find(({ path }) => isFindRevealFor(path, props.findRevealKey ?? ""))?.path ?? null;
  const pinnedFiles = computed(() => {
    const path = revealPath();
    return new Set(path ? [path] : []);
  });

  effect(() => {
    const node = scroller();
    if (!node || windowed()) return;
    return props.attachReadingAnchor?.(node) ?? undefined;
  });

  return (
    <ScrollableOverlay
      testID={props.testID}
      ref={(node) => scroller.set(node)}
      outerClass="flex-1 min-h-0"
      disableHorizontal
      onScroll={props.onScroll}
    >
      <View testID={props.testID ? `${props.testID}-content` : undefined} class="flex-col pb-4">
        <Each of={[props.listKey]} key={(key: string) => key}>
          {() => (
            <StackedDiffWindow
              testID={props.testID}
              files={props.files}
              windowed={windowed()}
              nearFiles={props.nearFiles}
              expandedFiles={props.expandedFiles}
              pinnedFiles={pinnedFiles()}
              registerPlaceholder={props.registerSectionRef}
              onActivate={props.onToggle}
              onLiveChange={props.onLiveChange}
              renderEntry={props.renderEntry}
            />
          )}
        </Each>
      </View>
    </ScrollableOverlay>
  );
}
