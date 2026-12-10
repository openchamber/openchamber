import type { JSX, ViewProps } from "nsh";

type SlotProps = Omit<ViewProps, "children">;

export function slotProps(child: SlotProps, slot: SlotProps): SlotProps {
  return {
    ...slot,
    ...child,
    class: [child.class, slot.class].filter(Boolean).join(" "),
    style: [child.style, slot.style],
    onPress: child.onPress && slot.onPress
      ? (event) => {
          child.onPress?.(event);
          slot.onPress?.(event);
        }
      : (child.onPress ?? slot.onPress),
  };
}

export function Slot(props: {
  slot: SlotProps;
  child: SlotProps;
  render: (props: SlotProps) => JSX.Element;
}) {
  return props.render(slotProps(props.child, props.slot));
}
