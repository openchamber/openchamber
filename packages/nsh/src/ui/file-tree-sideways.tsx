import { computed, Scroll, signal, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";
import { Scrollbar } from "nsh/base";

import { direction } from "../lib/i18n";
import { alwaysShowScrollbars } from "./overlay-scrollbar/overlay-scrollbar";
import { FileTreePaneProvider, ROW_END_FADE_WIDTH } from "./file-tree-row-parts";

export function createFileTreeSideways(options: { onScroll?: () => void } = {}) {
  const scroller = signal<ScrollRef | undefined>(undefined);
  const left = signal<number | null>(null);
  const hovered = signal(false);
  const paneWidth = signal(0);
  const treeWidth = signal(0);
  const reach = computed(() => treeWidth() - paneWidth());
  const overflows = computed(() => reach() > 1);
  const fade = computed(() => {
    const x = left();
    if (!overflows()) return ROW_END_FADE_WIDTH;
    const rest = x === null ? reach() : direction() === "rtl" ? x : reach() - x;
    return Math.max(0, Math.min(ROW_END_FADE_WIDTH, rest));
  });

  const Tree = (props: { children: JSX.Element }) => (
    <Scroll
      horizontal
      scrollbar={false}
      ref={scroller.set}
      scrollEventThrottle={0}
      onScroll={({ offset }) => {
        left.set(offset.x);
        options.onScroll?.();
      }}
      onLayout={({ bounds }) => paneWidth.set(bounds.size.width)}
      class="w-full"
    >
      <View class="w-max min-w-full" onLayout={({ bounds }) => treeWidth.set(bounds.size.width)}>
        <FileTreePaneProvider value={{ width: paneWidth(), fade: fade() }}>
          {props.children}
        </FileTreePaneProvider>
      </View>
    </Scroll>
  );

  const Bar = (props: { fullWidth?: boolean }) => (
    <If when={overflows()}>
      <Scrollbar
        scroll={scroller()}
        axis="horizontal"
        mode={hovered() || alwaysShowScrollbars() ? "always" : "scrolling"}
        motion={{ idle: 1000, enter: 200, exit: 200 }}
        minThumbLength={32}
        style={{ direction: "ltr" }}
        class={`absolute left-2 ${props.fullWidth ? "right-2" : "right-3.5"} bottom-0 h-2.5 py-[3px] hover:py-[2px]`}
        thumbClass="h-full rounded-full bg-oc-scrollbar-thumb opacity-80 transition-colors hover:bg-oc-scrollbar-thumb-hover hover:opacity-100 active:bg-oc-scrollbar-thumb-hover active:opacity-100"
      />
    </If>
  );

  return { Tree, Bar, paneWidth, onHoveredChange: (next: boolean) => hovered.set(next) };
}
