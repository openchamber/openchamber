import { createMotion, effect, reduceMotion, signal, untracked, View } from "nsh";
import type { AnimatedValue, JSX, MotionFrame, ViewProps } from "nsh";

const TIMING = {
  standard: { enter: 140, exit: 100 },
  brief: { enter: 90, exit: 60 },
} as const;

export type GlassPopupMotionProps = Pick<ViewProps,
  "children" | "class" | "style" | "role" | "testID" | "accessibilityLabel" | "accessibilityElementsHidden" |
  "onPress" | "onKeyDown" | "onKeyUp" | "onFocus" | "onBlur" | "onMouseEnter" | "onMouseLeave"
> & {
  pace?: keyof typeof TIMING;
  open?: boolean;
  onExitComplete?: () => void;
  renderGlass?: (opacity: AnimatedValue) => JSX.Element;
  className?: string;
  id?: string;
  "data-testid"?: string;
  "aria-label"?: string;
  "aria-hidden"?: boolean | "true" | "false";
  onClick?: ViewProps["onPress"];
};

export function GlassPopupMotion(props: GlassPopupMotionProps) {
  const open = () => props.open ?? true;
  const mounted = signal(open());
  const animating = signal(false);
  const motion = createMotion();
  const finish = (entering: boolean) => {
    if (!entering) mounted.set(false);
    animating.set(false);
    if (!entering) untracked(() => props.onExitComplete?.());
  };

  effect(() => {
    const entering = open();
    if (!entering && !untracked(mounted)) return;

    const timing = TIMING[props.pace ?? "standard"];
    const reduced = reduceMotion();
    const fade = props.renderGlass !== undefined || "children" in props;
    if (reduced && !fade) {
      if (entering) mounted.set(true);
      finish(entering);
      return;
    }

    const startOpacity = entering ? 0 : 1;
    const startOffset = entering && !reduced ? 3 : 0;
    motion.translateY.set(startOffset);
    const from: MotionFrame = {};
    const to: MotionFrame = {};
    if (fade) {
      motion.opacity.set(startOpacity);
      from.opacity = startOpacity;
      to.opacity = entering ? 1 : 0;
    }
    if (!reduced) {
      from.translateY = startOffset;
      to.translateY = entering ? 0 : 2;
    }
    animating.set(true);
    if (entering) mounted.set(true);
    let active = true;
    void motion.play({
      keyframes: [from, to],
      duration: entering ? timing.enter : timing.exit,
      easing: entering ? "easeOut" : "easeIn",
      ignoreReduceMotion: true,
    }).then(({ finished }) => {
      if (active && finished) finish(entering);
    });
    return () => {
      active = false;
      motion.stop();
    };
  });

  return (
    <If when={mounted()}>
      <View
        nativeID={props.id}
        testID={props.testID ?? props["data-testid"]}
        class={props.className ?? props.class}
        role={props.role}
        accessibilityLabel={props.accessibilityLabel ?? props["aria-label"]}
        accessibilityElementsHidden={props.accessibilityElementsHidden ?? (props["aria-hidden"] === true || props["aria-hidden"] === "true")}
        onPress={props.onPress ?? props.onClick}
        onKeyDown={props.onKeyDown}
        onKeyUp={props.onKeyUp}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
        onMouseEnter={props.onMouseEnter}
        onMouseLeave={props.onMouseLeave}
        style={[
          props.style,
          animating() && !reduceMotion() && { translate: [0, motion.translateY] },
          animating() && props.renderGlass === undefined && { opacity: motion.opacity },
          !open() && { pointerEvents: "none" },
        ]}
      >
        {props.renderGlass ? props.renderGlass(motion.opacity) : props.children}
      </View>
    </If>
  );
}
