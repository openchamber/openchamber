import { effect, Overlay, signal, Text, View } from "nsh";

import { DIRECTIONAL_ICONS } from "@/components/icon/directionalIcons";
import type { IconName as ReactIconName } from "@/components/icon/icons";
import { CONTEXT_SURFACES } from "@/lib/surfaces/registry";
import { CONTEXT_ZONES } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import type { ContextPanelMode } from "@/lib/surfaces/modes";

import { direction, t } from "../lib/i18n";
import { cx } from "./class-names";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import type { IconName } from "./icons";

export type ZoneRect = { left: number; top: number; width: number; height: number };

export type ZoneDrag = {
  mode: ContextPanelMode;
  label: string;
  icon?: ReactIconName;
  iconSrc?: string;
  from: ContextZone;
  targets: Record<ContextZone, ZoneRect>;
  frames: Record<ContextZone, ZoneRect>;
};

export type ZoneDropOverlayProps = {
  drag?: ZoneDrag | null;
  hovered?: ContextZone | null;
  inContextWindow?: boolean;
  pointer?: { x: number; y: number } | null;
  testID?: string;
};

const TARGET_LABEL_KEYS = {
  left: "contextPanel.zone.dropLeft",
  bottom: "contextPanel.zone.dropBottom",
  right: "contextPanel.zone.dropRight",
} as const;

const TARGET_ICONS = { left: "layout-left", bottom: "layout-bottom", right: "layout-right" } as const satisfies Record<ContextZone, IconName>;
const CHIP_SHADOW = "shadow-[0_1px_1.5px_0_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.14)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04),inset_0_0_0_0.5px_rgba(255,255,255,0.08),0_0_0_0.5px_rgba(0,0,0,0.55),0_1px_2px_0_rgba(0,0,0,0.4)]";

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);
const visibleRect = (rect: ZoneRect) => rect.width > 0 && rect.height > 0;

export function ZoneDropOverlay(props: ZoneDropOverlayProps) {
  const entered = signal(false);

  effect(() => {
    if (!props.drag) {
      entered.set(false);
      return;
    }
    const frame = requestAnimationFrame(() => entered.set(true));
    return () => cancelAnimationFrame(frame);
  });

  return () => {
    const drag = props.drag;
    if (!drag) return null;
    const inContextWindow = props.inContextWindow === true;
    const chipIcon = drag.icon ?? CONTEXT_SURFACES.find((surface) => surface.mode === drag.mode)?.icon;
    const pointerOffset = (axis: "x" | "y") => (props.pointer ? props.pointer[axis] + 12 : 0);

    return (
      <Overlay style={{ pointerEvents: "none", left: 0, top: 0, right: 0, bottom: 0, direction: direction() }}>
        <View testID={props.testID} class="absolute inset-0 z-[60] antialiased" style={{ pointerEvents: "none" }} accessibilityElementsHidden>
          <View
            testID={sub(props.testID, "scrim")}
            class={cx("absolute inset-0 bg-surface-overlay/40 transition-opacity duration-150 ease-out motion-reduce:transition-none", entered() ? "opacity-100" : "opacity-0")}
          />
          {inContextWindow && CONTEXT_ZONES.map((zone) => {
            const rect = drag.targets[zone];
            return visibleRect(rect) ? <View testID={sub(props.testID, `${zone}-plate`)} class="absolute bg-background" style={rect} /> : null;
          })}
          {CONTEXT_ZONES.map((zone) => {
            const rect = drag.frames[zone];
            if (!visibleRect(rect)) return null;
            const center = inContextWindow && zone === "bottom";
            const icon = center ? "layout-center" : TARGET_ICONS[zone];
            const active = () => props.hovered === zone;
            return (
              <View
                testID={sub(props.testID, zone)}
                class={cx(
                  "absolute flex-col items-center justify-center gap-2 rounded-[10px] border transition-colors duration-100 motion-reduce:transition-none",
                  active()
                    ? "border-primary bg-zone-drop-active text-foreground"
                    : "border-oc-edge-strong bg-zone-drop-idle text-muted-foreground",
                )}
                style={{ ...rect, borderStyle: active() ? "solid" : "dashed" }}
              >
                <Icon name={icon} class={cx("size-6", DIRECTIONAL_ICONS.has(icon) && "rtl:-scale-x-100", active() && "text-primary")} />
                <Text class="max-w-full truncate px-3 text-[13.5px] leading-[20px]">
                  {t(center ? "contextPanel.zone.dropCenter" : TARGET_LABEL_KEYS[zone])}
                </Text>
              </View>
            );
          })}
          <View
            testID={sub(props.testID, "chip")}
            class={`absolute flex-row items-center gap-1.5 rounded-[7px] border border-border bg-background px-2 py-1 text-[12.5px] leading-[18px] text-foreground ${CHIP_SHADOW}`}
            style={{ left: pointerOffset("x"), top: pointerOffset("y") }}
          >
            {chipIcon ? <GuestIcon icon={chipIcon} iconSrc={drag.iconSrc} class="size-3.5 shrink-0 text-muted-foreground" /> : null}
            <Text>{drag.label}</Text>
          </View>
        </View>
      </Overlay>
    );
  };
}
