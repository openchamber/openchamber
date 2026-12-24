import { computed, View } from "nsh";
import type { Bounds, JSX, ViewStyle } from "nsh";

import type { ContextZone } from "@/lib/workspace/zones";

export type MovablePaneProps = {
  zone: ContextZone;
  children: JSX.Element;
  zoneHosts?: Readonly<Partial<Record<ContextZone, Bounds | null>>>;
};

export function MovablePane(props: MovablePaneProps) {
  const inZone = computed(() => props.zoneHosts === undefined);
  const host = () => props.zoneHosts?.[props.zone];
  const style = (): ViewStyle => {
    const bounds = host();
    return bounds
      ? {
          position: "absolute",
          left: bounds.origin.x,
          top: bounds.origin.y,
          width: bounds.size.width,
          height: bounds.size.height,
        }
      : { display: "none" };
  };

  return () => inZone() ? props.children : (
    <View
      class="min-h-0 min-w-0 overflow-hidden"
      style={style()}
      disabled={!host()}
      accessibilityElementsHidden={!host()}
    >
      {props.children}
    </View>
  );
}
