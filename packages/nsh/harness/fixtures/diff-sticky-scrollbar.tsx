import { Scroll, signal, View } from "nsh";
import type { ScrollRef, ViewRef } from "nsh";

import { t } from "../../src/lib/i18n";
import { DiffStickyScrollbar } from "../../src/ui/diff-sticky-scrollbar";
import {
  diffBodyHeight,
  diffScrollLabelKey,
  diffScrollOffset,
  diffSplitColumns,
  diffSplitLabelKey,
  diffStickyScrollbarStates,
  diffViewportHeight,
  diffWrapLabelKey,
} from "../../src/ui/diff-sticky-scrollbar.states";
import type { DiffStickyScrollbarState } from "../../src/ui/diff-sticky-scrollbar.states";
import { probe } from "../probe";

type ContainerRef = { current: ViewRef | null };

function DiffFrame({ state }: { state: DiffStickyScrollbarState }) {
  const { id, width, direction, tall, interactive } = state;
  const columns = signal(state.columns);
  const mounted = signal(false);
  const containerRef: ContainerRef = { current: null };
  const refs = signal<Readonly<Record<string, ScrollRef>>>({});
  const offset = signal(0);
  const bodyHeight = tall ? 100 : diffBodyHeight;
  const isUnified = () => columns()?.[0]?.id === "unified";

  const scroll = () => {
    probe("diff-scroll")();
    if (isUnified()) refs().unified?.scrollTo({ x: diffScrollOffset, animated: false });
  };
  const split = () => {
    probe("diff-split")();
    offset.set(0);
    columns.set(diffSplitColumns);
  };
  const wrap = () => {
    probe("diff-wrap")();
    offset.set(0);
    columns.set([]);
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <Scroll scrollbar={false} focusable={false} style={{ height: diffViewportHeight }} contentClass="w-full">
        <View class="relative w-full" style={{ direction: "ltr" }}>
          <View ref={(ref) => {
            if (!state.columns) return;
            containerRef.current = ref;
            mounted.set(true);
          }} style={{ height: bodyHeight }}>
            <Each of={columns()} key={(column) => column.id}>
              {(column) => (
                <Scroll
                  horizontal
                  scrollbar={false}
                  focusable={false}
                  ref={(ref) => refs.set({ ...refs(), [column().id]: ref })}
                  onScroll={interactive && column().id === "unified" ? (event) => offset.set(Math.round(event.offset.x)) : undefined}
                  class="absolute top-0"
                  style={{ left: column().left, width: column().clientWidth, height: bodyHeight }}
                  contentClass="flex-row"
                >
                  <View class="shrink-0 bg-muted" style={{ width: column().scrollWidth, height: bodyHeight }} />
                </Scroll>
              )}
            </Each>
            {interactive && isUnified() && offset() > 0 && (
              <View
                testID={`${id}-offset`}
                class="pointer-events-none absolute top-0 start-0 h-1 bg-foreground"
                style={{ width: Math.min(width, offset()) }}
              />
            )}
          </View>
          <DiffStickyScrollbar
            testID={id}
            containerRef={containerRef}
            columns={mounted() ? columns()?.map((column) => ({ ...column, scroll: refs()[column.id] ?? null })) : undefined}
          />
        </View>
      </Scroll>
      {interactive && (
        <View class="flex-row gap-2">
          <View testID={`${id}-scroll`} class="size-6 bg-muted" role="button" accessibilityLabel={t(diffScrollLabelKey)} onPress={scroll} />
          <View testID={`${id}-split`} class="size-6 bg-muted" role="button" accessibilityLabel={t(diffSplitLabelKey)} onPress={split} />
          <View testID={`${id}-wrap`} class="size-6 bg-muted" role="button" accessibilityLabel={t(diffWrapLabelKey)} onPress={wrap} />
        </View>
      )}
    </View>
  );
}

export function DiffStickyScrollbarFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {diffStickyScrollbarStates.map((state) => <DiffFrame state={state} />)}
    </View>
  );
}
