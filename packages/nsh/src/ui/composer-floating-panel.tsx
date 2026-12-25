import { cleanup, signal, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { GlassPopupMotion } from "./glass-popup-motion";
import { rem } from "./root-size";
import { inputColumnWidth } from "./chat-column-width";

const PANEL_GAP = 12;

export function composerColumnPadding(viewportWidth: number, parentWidth: number): number {
  return viewportWidth >= 1024
    ? Math.max(rem(1), Math.min(rem(1.5), parentWidth * 0.03))
    : Math.max(rem(0.75), Math.min(rem(1), viewportWidth * 0.025));
}

export type FloatingPanelClearance = { clearance: number; tailReserve: number };

export type ComposerFloatingPanelProps = {
  constrainAccessibleBounds?: boolean;
  header: JSX.Element;
  children?: JSX.Element;
  compact?: boolean;
  role?: "dialog" | "region";
  ariaLabel?: string;
  maxHeight?: number;
  holdReserve?: boolean;
  initialTailReserve?: number;
  onClearanceChange?: (clearance: FloatingPanelClearance | null) => void;
  testID?: string;
};

export function ComposerFloatingPanel(props: ComposerFloatingPanelProps) {
  let reserve = props.holdReserve ? props.initialTailReserve ?? 0 : 0;
  const width = signal(0);
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const update = (height: number) => {
    const clearance = Math.ceil(height + PANEL_GAP);
    reserve = props.holdReserve ? Math.max(reserve, clearance) : clearance;
    props.onClearanceChange?.({ clearance, tailReserve: reserve });
  };
  cleanup(() => props.onClearanceChange?.(null));

  return (
    <View
      testID={props.constrainAccessibleBounds ? undefined : props.testID}
      role={props.constrainAccessibleBounds ? undefined : props.role}
      accessibilityLabel={props.constrainAccessibleBounds ? undefined : props.ariaLabel}
      class="absolute bottom-full start-0 end-0 z-30 mb-3 items-center"
      onLayout={({ bounds }) => {
        width.set(bounds.size.width);
        update(bounds.size.height);
      }}
    >
      <View
        testID={props.constrainAccessibleBounds ? props.testID : undefined}
        role={props.constrainAccessibleBounds ? props.role : undefined}
        accessibilityLabel={props.constrainAccessibleBounds ? props.ariaLabel : undefined}
        class="w-full"
        style={{ maxWidth: inputColumnWidth(), paddingHorizontal: composerColumnPadding(windowSize().width, width()) }}
      >
        <GlassPopupMotion className="origin-bottom rounded-xl">
          <View
            testID={part("surface")}
            class={cx(
              "relative w-full min-w-0 overflow-hidden rounded-xl bg-oc-glass-popover text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px]",
              FLOATING_SHADOW,
              props.maxHeight !== undefined && "flex-col",
            )}
            style={{ maxHeight: props.maxHeight }}
          >
            <View
              testID={part("header")}
              class={cx("shrink-0 flex-row items-center gap-2 px-3", props.compact ? "min-h-8 py-0" : "py-1.5")}
            >
              {props.header}
            </View>
            {props.children}
          </View>
        </GlassPopupMotion>
      </View>
    </View>
  );
}
