import { platform, Text, View } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";

import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { isChatCoveredByPage, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { select } from "../state/bind";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Tooltip, TooltipContent, TooltipView, useWebHeaderTooltip } from "./tooltip";
import { WindowsWindowControls } from "./windows-window-controls";
import { scaled } from "./root-size";

export type DesktopWindowControlsLayout = {
  usesFramelessChrome: boolean;
  side: "left" | "right";
};

export type TitlebarLeftControlsProps = {
  windowControls?: DesktopWindowControlsLayout;
  toggleSidebarShortcut?: string;
  newSessionShortcut?: string;
  onOpenAppMenu?: (point: Point) => void;
  height?: number;
  startInset?: number;
  onWidthChange?: (width: number) => void;
  leftSidebarWidth?: number;
  testID?: string;
};

const BROWSER_CHROME: DesktopWindowControlsLayout = { usesFramelessChrome: false, side: "right" };

const ICON_BUTTON_CLASS =
  "h-6 w-6 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 flex-row items-center justify-center gap-2 rounded-md text-[13.5px] leading-[20px] font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring transition-colors";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function TitlebarButton(props: {
  icon: IconName;
  label: string;
  tooltip: JSX.Element;
  onPress: () => void;
  pressed?: boolean;
  class?: string;
  testID?: string;
  sidebarAction?: boolean;
}) {
  const hint = useWebHeaderTooltip();
  const webSidebarAction = platform.os === "web" && props.sidebarAction;
  const tooltipID = props.sidebarAction ? part(props.testID, "tooltip") : undefined;
  const button = () => (
    <TooltipView
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={props.pressed === undefined ? undefined : { pressed: props.pressed }}
      onPress={() => {
        if (webSidebarAction) hint.close();
        props.onPress();
      }}
      // A controlled tooltip whose open flag was read once never re-opened on hover; the titlebar
      // buttons use the same uncontrolled hover tooltip as every other View in the app.
      tooltip={webSidebarAction ? (
        <TooltipContent side="bottom" testID={tooltipID}>{props.tooltip}</TooltipContent>
      ) : undefined}
      class={cx(ICON_BUTTON_CLASS, props.class)}
    >
      <Icon name={props.icon} class="size-4" />
    </TooltipView>
  );
  return webSidebarAction ? button() : (
    <Tooltip content={props.tooltip} triggerClass="shrink-0" testID={tooltipID}>{button()}</Tooltip>
  );
}

export function TitlebarLeftControls(props: TitlebarLeftControlsProps) {
  const isSidebarOpen = select(useUIStore, (state) => state.isSidebarOpen);
  const tabsShown = select(useUIStore, (state) => state.sessionTabsEnabled && !isChatCoveredByPage(state));
  const layout = () => props.windowControls ?? BROWSER_CHROME;
  let menuButton: ViewRef | null = null;
  const openAppMenu = async () => {
    const box = await menuButton?.measure();
    props.onOpenAppMenu?.(box ? { x: box.pagePosition.x, y: box.pagePosition.y + box.bounds.size.height } : { x: 0, y: 0 });
  };

  const handleNewSession = () => {
    guardGuestPageLeave(() => {
      useUIStore.getState().closeMainSurfaces();
      useSessionUIStore.getState().openNewSessionDraft();
    });
  };

  return (
    <View
      testID={props.testID}
      desktop={{ windowDrag: false }}
      class={cx("absolute start-0 top-0 z-30 flex-row items-center pe-2", isSidebarOpen() && props.leftSidebarWidth === undefined && "max-w-full")}
      style={{
        height: props.height ?? 48,
        paddingStart: props.startInset ?? scaled(12),
        maxWidth: isSidebarOpen() ? props.leftSidebarWidth : undefined,
      }}
    >
      <View
        testID={part(props.testID, "cluster")}
        class="min-w-0 flex-row items-center gap-2"
        onLayout={({ bounds }) => props.onWidthChange?.(bounds.size.width)}
      >
        {layout().usesFramelessChrome && layout().side === getInlineStartSide(direction()) ? (
          <WindowsWindowControls visible position={layout().side} />
        ) : null}

        {layout().usesFramelessChrome ? (
          <View ref={(node) => { menuButton = node; }}>
            <TitlebarButton
              testID={part(props.testID, "app-menu")}
              icon="menu-2"
              label={t("header.actions.openAppMenuAria")}
              tooltip={<Text>{t("header.actions.openAppMenu")}</Text>}
              onPress={() => void openAppMenu()}
            />
          </View>
        ) : null}

        <TitlebarButton
          sidebarAction
          testID={part(props.testID, "sidebar")}
          icon="panel-left"
          label={t("header.actions.openSessionsAria")}
          pressed={isSidebarOpen()}
          tooltip={<Text>{t("header.actions.openSessionsWithShortcut", { shortcut: props.toggleSidebarShortcut ?? "" })}</Text>}
          onPress={() => useUIStore.getState().toggleSidebar()}
          class={isSidebarOpen() ? "text-foreground" : undefined}
        />

        {tabsShown() ? null : (
          <TitlebarButton
            sidebarAction
            testID={part(props.testID, "new-session")}
            icon="edit-box"
            label={t("sessions.sidebar.header.actions.newSession")}
            tooltip={<TooltipLabelWithShortcut label={t("sessions.sidebar.header.actions.newSession")} shortcut={props.newSessionShortcut ?? ""} />}
            onPress={handleNewSession}
            class="-ms-1"
          />
        )}
      </View>
    </View>
  );
}
