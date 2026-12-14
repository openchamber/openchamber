import { computed, signal, View } from "nsh";
import type { JSX } from "nsh";

import { cx } from "./class-names";
import { scrollEdges } from "./scroll-shadow";
import { ScrollableOverlay } from "./scrollable-overlay";

const TOP_FADE = { maskImage: "linear-gradient(to bottom, #000 0%, transparent 100%)" };
const BOTTOM_FADE = { maskImage: "linear-gradient(to top, #000 0%, transparent 100%)" };

export type SettingsSidebarLayoutProps = {
  header?: JSX.Element;
  footer?: JSX.Element;
  children: JSX.Element;
  className?: string;
  variant?: "sidebar" | "background";
  isVSCode?: boolean;
  testID?: string;
};

export function SettingsSidebarLayout(props: SettingsSidebarLayoutProps) {
  const at = signal(0);
  const content = signal(0);
  const viewport = signal(0);
  const background = () => props.variant === "background" || props.isVSCode === true;
  const fade = () => background() ? "bg-surface-background" : "bg-surface-muted";
  const edges = computed(() => {
    const height = content();
    const visible = viewport();
    if (visible === 0 || height <= visible + 1) return { before: false, after: false };
    return scrollEdges({ at: Math.min(at(), height - visible), content: height, viewport: visible }, 0);
  }, { equals: (a, b) => a !== undefined && a.before === b.before && a.after === b.after });
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class={cx("flex h-full flex-col", background() ? "bg-background" : "bg-sidebar", props.className)}>
      {props.header}
      <View
        class="relative flex flex-1 min-h-0 flex-col"
        onLayout={({ bounds }) => viewport.set(bounds.size.height)}
      >
        <ScrollableOverlay
          testID={id("scroll")}
          outerClass="flex-1 min-h-0"
          disableHorizontal
          onScroll={({ offset }) => at.set(offset.y)}
        >
          <View class="gap-0.5 px-3 py-2" onLayout={({ bounds }) => content.set(bounds.size.height)}>
            {props.children}
          </View>
        </ScrollableOverlay>
        {edges().before && (
          <View
            testID={id("top-shadow")}
            accessibilityElementsHidden
            class={`pointer-events-none absolute inset-x-0 top-0 h-4 ${fade()}`}
            style={TOP_FADE}
          />
        )}
        {edges().after && (
          <View
            testID={id("bottom-shadow")}
            accessibilityElementsHidden
            class={`pointer-events-none absolute inset-x-0 bottom-0 h-6 ${fade()}`}
            style={BOTTOM_FADE}
          />
        )}
      </View>
      {props.footer}
    </View>
  );
}
