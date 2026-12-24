import { Image, Text, View } from "nsh";
import { windowState } from "nsh/desktop";

import type {
  DesktopWindowControlAction,
  DesktopWindowControlsSide,
} from "@/lib/desktop";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import checkboxBlank from "./icons/checkbox-blank.svg";
import fullscreenExit from "./icons/fullscreen-exit.svg";

export type WindowsWindowControlsProps = {
  visible: boolean;
  position?: DesktopWindowControlsSide;
  isMaximized?: boolean;
  onActivate?: (action: DesktopWindowControlAction) => void;
  windowControlsOrder?: readonly DesktopWindowControlAction[];
  testID?: string;
};

const LEFT_ORDER = ["close", "minimize", "maximize"] as const;
const RIGHT_ORDER = ["minimize", "maximize", "close"] as const;

const TRAFFIC_FILL = {
  close: "bg-window-control-traffic-close",
  minimize: "bg-window-control-traffic-minimize",
  maximize: "bg-window-control-traffic-maximize",
} satisfies Record<DesktopWindowControlAction, string>;

const TRAFFIC_ICON = {
  close: icons.close,
  minimize: icons.subtract,
  maximize: icons.add,
};

function Control(props: {
  action: DesktopWindowControlAction;
  isMaximized: boolean;
  isLeft: boolean;
  traffic: boolean;
  onActivate?: WindowsWindowControlsProps["onActivate"];
  testID?: string;
}) {
  const label = () => {
    if (props.action === "close") return t("header.windowControls.close");
    if (props.action === "minimize") return t("header.windowControls.minimize");
    return props.isMaximized ? t("header.windowControls.restore") : t("header.windowControls.maximize");
  };
  const icon = () => {
    if (props.action !== "maximize") return TRAFFIC_ICON[props.action];
    return props.isMaximized ? fullscreenExit : checkboxBlank;
  };
  const buttonClass = () => {
    if (props.traffic) return "h-8 w-[24px] rounded-[7px]";
    const size = props.isLeft ? "h-8 w-8 rounded-[7px]" : "h-12 w-11";
    const hover = props.action === "close"
      ? "hover:bg-status-error hover:text-status-error-foreground"
      : "hover:bg-interactive-hover hover:text-foreground transition-colors";
    return `${size} text-muted-foreground transition-colors ${hover}`;
  };
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      desktop={props.onActivate ? undefined : { windowControl: props.action }}
      onPress={props.onActivate ? () => props.onActivate?.(props.action) : undefined}
      tooltip={<Text class="rounded bg-popover px-1.5 py-0.5 text-xs text-popover-foreground">{label()}</Text>}
      class={`shrink-0 items-center justify-center ${FOCUS_FILL} ${buttonClass()}`}
    >
      {props.traffic ? (
        <View
          testID={props.testID && `${props.testID}-dot`}
          class={`relative size-3.5 items-center justify-center rounded-full ${TRAFFIC_FILL[props.action]} transition duration-75`}
          activeStyle={{ filter: "brightness(0.9)" }}
        >
          <View class="pointer-events-none absolute inset-0 rounded-full border-[0.5px] border-window-control-traffic-edge" />
          <Image
            testID={props.testID && `${props.testID}-icon`}
            src={TRAFFIC_ICON[props.action]}
            accessibilityElementsHidden
            class="size-[10px] shrink-0 opacity-0 tint-current text-window-control-traffic-glyph transition-opacity duration-75 group-hover:opacity-100"
          />
        </View>
      ) : (
        <Image
          testID={props.testID && `${props.testID}-icon`}
          src={icon()}
          accessibilityElementsHidden
          class={`shrink-0 tint-current ${props.action === "maximize" ? "size-3.5" : "size-4"}`}
        />
      )}
    </View>
  );
}

export function WindowsWindowControls(props: WindowsWindowControlsProps) {
  const isLeft = () => props.position === "left";
  const traffic = () => useUIStore((state) => state.desktopWindowControlsStyle) === "traffic-lights";
  const controlsClass = () => {
    if (traffic()) return isLeft() ? "group h-8 me-1" : "group h-8 ms-1 me-3";
    return isLeft() ? "h-8 me-1" : "h-12 ms-1";
  };
  return () => props.visible ? (
    <View
      testID={props.testID}
      desktop={{ windowDrag: false }}
      style={{ direction: "ltr" }}
      class={`flex-row shrink-0 items-center ${controlsClass()}`}
      accessibilityLabel={t("header.windowControls.groupAria")}
    >
      {(props.windowControlsOrder ?? (isLeft() ? LEFT_ORDER : RIGHT_ORDER)).map((action) => (
        <Control
          action={action}
          testID={props.testID && `${props.testID}-${action}`}
          isLeft={isLeft()}
          traffic={traffic()}
          isMaximized={props.isMaximized ?? windowState()?.mode === "maximized"}
          onActivate={props.onActivate}
        />
      ))}
    </View>
  ) : null;
}
