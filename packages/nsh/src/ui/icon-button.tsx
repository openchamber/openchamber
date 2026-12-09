import { View } from "nsh";

import { Icon } from "./icon";
import type { IconName } from "./icon";

export type IconButtonProps = {
  icon: IconName;
  label: string;
  pressed?: boolean;
  onPress?: () => void;
  class?: string;
  iconClass?: string;
};

export function IconButton(props: IconButtonProps) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed }}
      onPress={props.onPress}
      class={`size-6 shrink-0 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-interactive-hover aria-pressed:bg-oc-chat-background aria-pressed:bg-linear-to-b aria-pressed:from-interactive-selection aria-pressed:to-interactive-selection aria-pressed:text-foreground ${props.class ?? ""}`}
    >
      <Icon name={props.icon} class={props.iconClass} />
    </View>
  );
}
