import { cleanup, computed, effect, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { GestureResponderEvent, JSX } from "nsh";

import { ACTIVITY_TITLE_KEY, isBuiltinActivityKey } from "@/components/session/sidebar/sessionSidebarActivityLabels";
import type { SessionSidebarActivityKey } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { TimelineDay } from "@/components/session/sidebar/timelineDates";

import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleDateString } from "../lib/i18n/intl";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { MachineStatusMark } from "./machine-status";
import { pressWithoutLift } from "./sortable-sidebar-section";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";

type HeaderProps = {
  label?: string;
  preview?: boolean;
  collapsed: boolean;
  alwaysShowActions: boolean;
  statusIndicator?: JSX.Element;
  onToggle: () => void;
  testID?: string;
};

type AddProjectProps = {
  requestDirectoryDialog?: () => void;
  addProjectShortcut?: string;
};

export type SessionSidebarActivityHeaderProps = HeaderProps & AddProjectProps & {
  activityKey: SessionSidebarActivityKey;
  loading?: boolean;
  onNewChat: () => void;
};

export type SessionSidebarCaptionProps = HeaderProps & AddProjectProps & {
  addsProjects: boolean;
};

export type SessionSidebarDateHeadingProps = {
  day: TimelineDay | null;
  inset: string | number;
  className?: string;
  formattedTimelineDate?: string;
  testID?: string;
};

const part = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;
const keyboardFocus = () => inputModality() !== "pointer";
const defaultAddProjectShortcut = platform.os === "macos" ? "⌘ + K, O" : "Ctrl + K, O";

function tooltipTrigger(closeWhilePointerRests = false) {
  const open = signal(false);
  let start: GestureResponderEvent | undefined;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let close: ReturnType<typeof setTimeout> | undefined;
  let suppressPress = false;
  let pointerRests = false;

  const cancelHold = () => {
    if (hold !== undefined) clearTimeout(hold);
    hold = undefined;
    start = undefined;
  };
  cleanup(() => {
    cancelHold();
    if (close !== undefined) clearTimeout(close);
  });

  effect(() => {
    if (open()) return keymap.bind("escape", () => open.set(false), { when: "always", overFocused: true, passThrough: true });
  });

  const end = () => {
    cancelHold();
    if (!suppressPress) return;
    close = setTimeout(() => {
      suppressPress = false;
      open.set(false);
    }, 1600);
  };

  return {
    open,
    change: (next: boolean) => {
      if (suppressPress || (next && pointerRests)) return;
      open.set(next);
    },
    press: (action?: () => void, pointer = false) => {
      if (takesTooltipPress()) return;
      if (suppressPress) {
        suppressPress = false;
        return;
      }
      if (closeWhilePointerRests && pointer) pointerRests = true;
      open.set(false);
      action?.();
    },
    release: () => {
      pointerRests = false;
    },
    touch: {
      onTouchStart(event: GestureResponderEvent) {
        if (event.pointerType === "mouse") return;
        cancelHold();
        if (close !== undefined) clearTimeout(close);
        start = event;
        hold = setTimeout(() => {
          suppressPress = true;
          open.set(true);
        }, 600);
      },
      onTouchMove(event: GestureResponderEvent) {
        if (start && (Math.abs(start.pageX - event.pageX) > 10 || Math.abs(start.pageY - event.pageY) > 10)) cancelHold();
      },
      onTouchEnd: end,
      onTouchCancel: end,
    },
  };
}

function HeaderToggle(props: HeaderProps & {
  label: string;
  pagesAction?: string;
  hasAction: boolean;
  loading?: boolean;
  onFocused?: (focused: boolean) => void;
}) {
  const focused = signal(false);
  const hovered = signal(false);
  const tooltip = tooltipTrigger(true);
  const loading = computed(() => props.loading === true);
  const openOnFocus = () => {
    focused.set(true);
    props.onFocused?.(true);
    if (props.pagesAction && keyboardFocus()) {
      tooltip.release();
      tooltip.open.set(true);
    }
  };
  const closeOnBlur = () => {
    focused.set(false);
    props.onFocused?.(false);
    tooltip.open.set(false);
  };

  return (
    <View
      testID={part(props.testID, "toggle")}
      role="button"
      accessibilityLabel={props.pagesAction}
      accessibilityState={{ expanded: !props.collapsed }}
      class={cx("w-full max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1 py-1 ps-4 focus-visible:bg-interactive-hover", props.hasAction ? "pe-10" : "pe-3.5")}
      onPress={(event) => tooltip.press(props.onToggle, event.clickCount > 0)}
      onMouseEnter={(event) => hovered.set(event.pointerType !== "touch")}
      onMouseLeave={() => {
        hovered.set(false);
        tooltip.release();
      }}
      onFocus={openOnFocus}
      onBlur={closeOnBlur}
      {...(props.pagesAction ? tooltip.touch : {})}
      tooltip={props.pagesAction ? (
        <TooltipContent testID={part(props.testID, "tooltip")} side="top" open={tooltip.open()} onOpenChange={tooltip.change}>
          <Text>{props.pagesAction}</Text>
        </TooltipContent>
      ) : undefined}
    >
      <If when={Boolean(props.label)} else={<View />}>
        <Text class="min-w-0 shrink truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-muted-foreground">
          {props.label}
        </Text>
      </If>
      {props.preview ? (
        <Text testID={part(props.testID, "preview")} class="ms-1 shrink-0 rounded-full bg-interactive-selection px-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-interactive-selection-foreground">
          {t("sessions.sidebar.sections.previewMark")}
        </Text>
      ) : null}
      <View
        testID={part(props.testID, "chevron")}
        accessibilityElementsHidden
        class={cx(
          "size-3.5 shrink-0 text-muted-foreground",
          !(props.collapsed || props.alwaysShowActions || hovered() || focused() && keyboardFocus()) && "opacity-0",
        )}
      >
        <Icon name={props.collapsed ? "arrow-right-s" : "arrow-down-s"} class="size-3.5" />
      </View>
      {props.statusIndicator ? <View class="ms-0.5 shrink-0 flex-row items-center">{props.statusIndicator}</View> : null}
      {loading() ? (
        <Spinner
          testID={part(props.testID, "loading")}
          class="size-3 text-muted-foreground"
          accessibilityLabel={t("sessions.sidebar.group.empty.loadingSessions")}
        />
      ) : null}
    </View>
  );
}

function HeaderAction(props: AddProjectProps & {
  kind: "chat" | "project";
  visible: boolean;
  onPress?: () => void;
  onFocused?: (focused: boolean) => void;
  testID?: string;
}) {
  const tooltip = tooltipTrigger();
  const keepRow = pressWithoutLift(() => props.visible);
  const label = () => t(props.kind === "chat" ? "sessions.sidebar.header.actions.newSession" : "sessions.sidebar.header.actions.addProject");

  return (
    <View class="absolute inset-y-0 inset-e-0.5 z-10 w-6 max-[1025px]:pointer-coarse:w-9 justify-center" style={{ pointerEvents: "box-none" }}>
      <View
        testID={part(props.testID, "action")}
        role="button"
        focusable
        accessibilityLabel={label()}
        class="size-6 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
        style={{ opacity: props.visible ? 1 : 0 }}
        onPress={() => tooltip.press(props.onPress)}
        onFocus={() => {
          props.onFocused?.(true);
          if (props.kind === "project" && keyboardFocus()) tooltip.open.set(true);
        }}
        onBlur={() => {
          props.onFocused?.(false);
          tooltip.open.set(false);
        }}
        {...(props.kind === "project" ? tooltip.touch : {})}
        onTouchStart={(event) => {
          keepRow(event);
          if (props.kind === "project") tooltip.touch.onTouchStart(event);
        }}
        tooltip={props.kind === "project" ? (
          <TooltipContent testID={part(props.testID, "action-tooltip")} side="top" open={tooltip.open()} onOpenChange={tooltip.change}>
            <TooltipLabelWithShortcut label={label()} shortcut={props.addProjectShortcut ?? defaultAddProjectShortcut} />
          </TooltipContent>
        ) : undefined}
      >
        <View accessibilityElementsHidden class="size-4">
          <Icon name="add" class="size-4" />
        </View>
      </View>
    </View>
  );
}

export function SessionSidebarActivityHeader(props: SessionSidebarActivityHeaderProps) {
  const hovered = signal(false);
  const toggleFocused = signal(false);
  const actionFocused = signal(false);
  const chats = () => props.activityKey === "chats";
  const timeline = () => props.activityKey === "timeline";
  const label = () => props.label ?? (isBuiltinActivityKey(props.activityKey) ? t(ACTIVITY_TITLE_KEY[props.activityKey]) : "");
  const pagesAction = () => props.activityKey === "pages"
    ? t(props.collapsed ? "sessions.sidebar.pages.expand" : "sessions.sidebar.pages.collapse")
    : undefined;

  return (
    <View
      testID={props.testID}
      class="relative -ms-2.5 -me-2"
      onMouseEnter={(event) => hovered.set(event.pointerType !== "touch")}
      onMouseLeave={() => hovered.set(false)}
    >
      <HeaderToggle {...props} label={label()} pagesAction={pagesAction()} hasAction={chats() || timeline()} onFocused={toggleFocused.set} />
      <If when={chats()}>
        <HeaderAction
          testID={props.testID}
          kind="chat"
          visible={props.alwaysShowActions || hovered() || keyboardFocus() && (toggleFocused() || actionFocused())}
          onPress={props.onNewChat}
          onFocused={actionFocused.set}
        />
      </If>
      <If when={timeline()}>
        <HeaderAction
          testID={props.testID}
          kind="project"
          visible
          onPress={props.requestDirectoryDialog}
          addProjectShortcut={props.addProjectShortcut}
        />
      </If>
    </View>
  );
}

export function SessionSidebarCaption(props: SessionSidebarCaptionProps) {
  return (
    <View testID={props.testID} class="relative -ms-2.5 -me-2">
      <HeaderToggle {...props} label={props.label ?? t("sessions.sidebar.activity.projectsTitle")} hasAction={props.addsProjects} />
      <If when={props.addsProjects}>
        <HeaderAction
          testID={props.testID}
          kind="project"
          visible
          onPress={props.requestDirectoryDialog}
          addProjectShortcut={props.addProjectShortcut}
        />
      </If>
    </View>
  );
}

export function SessionSidebarComputerHeading(props: {
  nodeId: string | null;
  label: string | undefined;
  collapsed: boolean;
  alwaysShowActions: boolean;
  statusIndicator?: JSX.Element;
  onToggle: () => void;
  testID?: string;
}) {
  const focused = signal(false);
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityState={{ expanded: !props.collapsed }}
      class="group -ms-2.5 -me-2 max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1.5 py-1 ps-4 pe-3.5 focus-visible:bg-interactive-hover"
      onPress={() => props.onToggle()}
      onFocus={() => focused.set(true)}
      onBlur={() => focused.set(false)}
    >
      <Icon name={props.nodeId ? "server" : "computer"} class="size-4 shrink-0 text-muted-foreground" />
      <Text class="min-w-0 shrink truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{props.label}</Text>
      {props.nodeId ? <MachineStatusMark nodeId={props.nodeId} /> : null}
      <View
        testID={part(props.testID, "chevron")}
        accessibilityElementsHidden
        class={cx(
          "size-3.5 shrink-0 text-muted-foreground",
          !(props.collapsed || props.alwaysShowActions || focused() && keyboardFocus()) && "opacity-0 group-hover:opacity-100",
        )}
      >
        <Icon name={props.collapsed ? "arrow-right-s" : "arrow-down-s"} class="size-3.5" />
      </View>
      {props.statusIndicator ? <View class="shrink-0 flex-row items-center">{props.statusIndicator}</View> : null}
    </View>
  );
}

export function SessionSidebarDateHeading(props: SessionSidebarDateHeadingProps) {
  const inset = () => {
    const value = props.inset;
    return value === Number(value) ? `${value}px` : String(value).replaceAll(" ", "_");
  };
  const label = () => {
    const day = props.day;
    if (day === null) return t("sessions.sidebar.timeline.noSessionsYet");
    if (day.relation === "today") return t("common.date.today");
    if (day.relation === "yesterday") return t("common.date.yesterday");
    return props.formattedTimelineDate ?? dateToLocaleDateString(Date.parse(day.dayKey), currentIntlLocale(), {
      month: "short",
      day: "numeric",
      year: day.sameYear ? undefined : "numeric",
      timeZone: "UTC",
    });
  };

  return (
    <View
      testID={props.testID}
      class={cx("pe-2", props.className, `ps-[${inset()}]`)}
    >
      <Text class="truncate text-start text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-muted-foreground">{label()}</Text>
    </View>
  );
}
