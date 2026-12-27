import { computed, inputModality, Text, untracked, View } from "nsh";
import type { JSX, PressEvent, TextStyle } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { memo } from "../state/bind";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rem } from "./root-size";
import { Tooltip, useKeyboardHint } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { useWorkStatusLead } from "./work-status-lead";
import { PressOverhang, usePressArea, useSmallTouchScreen } from "./work-status-press-area";
import { TOUCH_LABEL_TEXT, TOUCH_META_TEXT, TOUCH_MICRO_TEXT, WorkStatusTouch } from "./work-status-touch";

export { WorkStatusMeter, WorkStatusValue } from "./work-status-value-meter";

const HEADING_CLASS = "text-[13px] leading-[19.5px] font-medium text-foreground";
const TOUCH_HEADING_CLASS = `${TOUCH_META_TEXT} font-semibold text-muted-foreground`;
const SUMMARY_CLASS = "min-w-0 max-w-[60%] truncate text-end tabular-nums";
const SUMMARY_DESKTOP_CLASS = "text-[13px] leading-[19.5px] text-foreground";
const SUMMARY_TOUCH_CLASS = `${TOUCH_META_TEXT} text-muted-foreground`;
const PILL_CLASS = "px-1.5 py-px text-[11px] leading-4";
const PILL_TOUCH_CLASS = `px-2 py-0.5 ${TOUCH_MICRO_TEXT}`;
const TOOLTIP_CLASS = "max-w-[320px] text-start";
const AUTO: TextStyle = { writingDirection: "auto" };

type Tone = "default" | "warning" | "error" | "info";

const TONE_TOKEN = {
  warning: "status-warning",
  error: "status-error",
  info: "status-info",
} satisfies Record<Exclude<Tone, "default">, string>;

const isText = (node: JSX.Element): node is JSX.Element & (string | number) => Object(node) instanceof String || Object(node) instanceof Number;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const tokenOf = (color: string | undefined) => /^var\(--([\w-]+)\)$/.exec(color ?? "")?.[1];

const mixOf = (color: string | undefined) => {
  const match = /^color-mix\(in (?:srgb|oklab|oklch),\s*var\(--([\w-]+)\)\s+([\d.]+)%,\s*transparent\)$/.exec(color ?? "");
  return match ? `${match[1]}/${match[2]}` : undefined;
};

function Slot(props: { node: JSX.Element; class?: string; testID?: string; style?: TextStyle }) {
  const node = computed(() => props.node);
  const textual = memo(() => isText(node()));
  return () =>
    textual() ? (
      <Text testID={props.testID} class={props.class} style={props.style}>
        {String(node())}
      </Text>
    ) : (
      <View testID={props.testID} class={props.class}>
        {node()}
      </View>
    );
}

function TouchCard(props: { children: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-col rounded-xl bg-foreground/3 py-0.5">
      {props.children}
    </View>
  );
}

function StatusIcon(props: { name: IconName; color?: string; class: string; testID?: string }) {
  return () => {
    const token = tokenOf(props.color);
    return (
      <View testID={props.testID} class="shrink-0">
        <Icon name={props.name} class={cx(props.class, !props.color && "text-muted-foreground", token && `text-${token}`)} />
      </View>
    );
  };
}

export type WorkStatusSectionProps = {
  title: string;
  icon: IconName;
  subject?: JSX.Element;
  summary?: JSX.Element;
  children: JSX.Element;
  touch?: boolean;
  testID?: string;
};

export function WorkStatusSection(props: WorkStatusSectionProps) {
  const inTouch = WorkStatusTouch();
  const isTouch = () => props.touch ?? inTouch;
  const leads = useWorkStatusLead();
  const trailing = computed(() => props.summary ?? props.subject);
  const hasTrailing = memo(() => trailing() !== undefined && trailing() !== null);
  return () => {
    const touch = isTouch();
    return (
      <View testID={props.testID} class="flex-col">
        <View testID={part(props.testID, "heading")} class={cx("flex-row items-center gap-2", touch ? "mb-1.5 min-h-6 px-2.5" : cx("mb-0.5 h-6", leads() ? "ps-1 pe-7" : "px-1"))}>
          {touch ? null : <Icon testID={part(props.testID, "icon")} name={props.icon} class="size-[0.8125rem] shrink-0 text-muted-foreground" />}
          <Text testID={part(props.testID, "title")} role="header" accessibilityLevel={3} class={cx(touch ? TOUCH_HEADING_CLASS : HEADING_CLASS, "min-w-0 flex-1 truncate")}>
            {props.title}
          </Text>
          {hasTrailing() ? (
            <Slot node={trailing()} testID={part(props.testID, "summary")} style={AUTO} class={cx(SUMMARY_CLASS, touch ? SUMMARY_TOUCH_CLASS : SUMMARY_DESKTOP_CLASS)} />
          ) : null}
        </View>
        {touch ? <TouchCard testID={part(props.testID, "card")}>{props.children}</TouchCard> : props.children}
      </View>
    );
  };
}

export type WorkStatusCollapsibleSectionProps = {
  id: string;
  title: string;
  icon?: IconName;
  iconNode?: JSX.Element;
  iconColor?: string;
  summary?: JSX.Element;
  titleAction?: JSX.Element;
  action?: JSX.Element;
  actionLayout?: "inline" | "below";
  defaultExpanded?: boolean;
  collapsedContent?: JSX.Element;
  children: JSX.Element;
  pressCoversBody?: boolean;
  touch?: boolean;
  testID?: string;
};

export function WorkStatusCollapsibleSection(props: WorkStatusCollapsibleSectionProps) {
  const inTouch = WorkStatusTouch();
  const isTouch = () => props.touch ?? inTouch;
  const leads = useWorkStatusLead();
  const expanded = computed(() => useUIStore((state) => state.workStatusExpandedSections[props.id]) ?? props.defaultExpanded ?? false);
  const actionLayout = () => props.actionLayout ?? "inline";
  const hasSummary = memo(() => props.summary !== undefined && props.summary !== null);
  const summaryText = () => hasSummary() && isText(props.summary) ? String(props.summary) : undefined;
  const chevron = () => expanded() ? "arrow-down-s" : "arrow-right-s";
  const press = usePressArea();
  const toggle = () => useUIStore.getState().setWorkStatusSectionExpanded(props.id, !untracked(expanded));
  return () => {
    const touch = isTouch();
    const hasIcon = Boolean(props.iconNode || props.icon);
    const leadingIcon = (size: string) =>
      props.iconNode ?? (props.icon ? <StatusIcon name={props.icon} color={props.iconColor} class={size} testID={part(props.testID, "icon")} /> : null);
    return (
      <View testID={props.testID} class="flex-col">
        <View
          testID={part(props.testID, "heading")}
          class={cx("flex-row items-center gap-1", touch ? "mb-1.5 min-h-9 ps-2.5" : "mb-0.5", actionLayout() === "inline" && !touch && "h-6", !touch && leads() && "pe-7")}
        >
          <View
            testID={part(props.testID, "toggle")}
            role="button"
            accessibilityLabel={props.title}
            accessibilityDescription={summaryText()}
            accessibilityState={{ expanded: expanded() }}
            onPress={toggle}
            onLayout={press.onLayout}
            hitSlop={press.hitSlop()}
            class={cx(
              "group relative min-w-0 flex-1 flex-row items-center gap-2 rounded-md text-start focus-visible:ring-1 focus-visible:ring-interactive-focus-ring",
              touch ? "min-h-9" : "px-1",
            )}
          >
            {touch ? (
              leadingIcon("size-3.5")
            ) : (
              <View class="relative size-[0.8125rem] shrink-0 items-center justify-center">
                {hasIcon ? (
                  <View class={cx("flex-row transition-opacity", expanded() ? "opacity-0" : "group-hover:opacity-0 group-focus-visible:opacity-0")}>{leadingIcon("size-[0.8125rem]")}</View>
                ) : null}
                <View
                  testID={part(props.testID, "chevron")}
                  class={cx(
                    "absolute inset-0 rtl:-scale-x-100 transition-opacity",
                    !hasIcon || expanded() ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
                  )}
                >
                  <Icon name={chevron()} class="size-[0.8125rem] text-muted-foreground" />
                </View>
              </View>
            )}
            <Text
              testID={part(props.testID, "title")}
              class={cx(touch ? TOUCH_HEADING_CLASS : HEADING_CLASS, "min-w-0 shrink truncate transition-colors group-hover:text-foreground")}
            >
              {props.title}
            </Text>
            {props.titleAction ? (
              <View testID={part(props.testID, "title-action")} class="-ms-1.5 shrink-0 flex-row items-center">
                {props.titleAction}
              </View>
            ) : null}
            <View class="flex-1" />
            {hasSummary() ? (
              <Slot node={props.summary} testID={part(props.testID, "summary")} style={AUTO} class={cx(SUMMARY_CLASS, touch ? SUMMARY_TOUCH_CLASS : SUMMARY_DESKTOP_CLASS)} />
            ) : null}
            {touch ? (
              <View testID={part(props.testID, "chevron")} class="me-2.5 shrink-0 rtl:-scale-x-100">
                <Icon name={chevron()} class="size-3.5 text-muted-foreground" />
              </View>
            ) : null}
          </View>
          {() => actionLayout() === "inline" ? props.action : null}
        </View>
        {() => actionLayout() === "below" ? props.action : null}
        {() => {
          const body = expanded() ? props.children : props.collapsedContent;
          if (!touch) return body;
          return body ? <TouchCard testID={part(props.testID, "card")}>{body}</TouchCard> : null;
        }}
        {() => props.pressCoversBody && !touch ? <PressOverhang testID={part(props.testID, "press-area")} class="top-6" height={press.overhang() - rem(0.125)} onPress={toggle} /> : null}
      </View>
    );
  };
}

export type WorkStatusRowProps = {
  icon?: IconName;
  iconColor?: string;
  leading?: JSX.Element;
  label: JSX.Element;
  value?: JSX.Element;
  detail?: JSX.Element;
  muted?: boolean;
  onClick?: (event: PressEvent) => void;
  ariaLabel?: string;
  expanded?: boolean;
  controlsId?: string;
  tooltip?: JSX.Element;
  class?: string;
  labelDir?: "auto" | "ltr";
  touch?: boolean;
  testID?: string;
};

export function WorkStatusRow(props: WorkStatusRowProps) {
  const inTouch = WorkStatusTouch();
  const isTouch = () => props.touch ?? inTouch;
  const hint = useKeyboardHint();
  const press = usePressArea();
  const smallTouch = useSmallTouchScreen();
  const label = computed(() => props.label);
  const value = computed(() => props.value);
  const hasValue = memo(() => value() !== undefined && value() !== null);
  const textValue = memo(() => isText(value()));
  const pressable = memo(() => Boolean(props.onClick));
  return () => {
    const touch = isTouch();
    const twoLines = props.detail !== undefined && props.detail !== null;
    const leadingNode = props.leading ?? (props.icon ? <StatusIcon name={props.icon} color={props.iconColor} class={touch ? "size-4" : "size-[0.8125rem]"} /> : null);
    const leadingSlot =
      touch && leadingNode ? (
        <View testID={part(props.testID, "leading")} class="size-5 shrink-0 items-center justify-center">
          {leadingNode}
        </View>
      ) : leadingNode ? (
        <View testID={part(props.testID, "leading")} class="shrink-0 flex-row items-center">
          {leadingNode}
        </View>
      ) : null;
    const pressPassesThrough = !pressable() && !props.tooltip && smallTouch();
    const labelStyle: TextStyle = {
      writingDirection: props.labelDir,
      pointerEvents: pressPassesThrough ? "none" : undefined,
    };
    const firstLine = (
      <>
        <Slot
          node={label()}
          testID={part(props.testID, "label")}
          style={labelStyle}
          class={cx(
            "min-w-0 flex-1 truncate",
            props.labelDir && "text-start",
            touch ? TOUCH_LABEL_TEXT : "text-[13px] leading-[19.5px]",
            props.muted && "text-muted-foreground",
          )}
        />
        {hasValue() ? (
          <View
            testID={part(props.testID, "value")}
            class={cx("shrink-0 flex-row items-center gap-1.5 tabular-nums text-foreground", touch ? `${TOUCH_LABEL_TEXT} font-medium` : "text-[13px] leading-[19.5px]")}
          >
            {textValue() ? <Text>{String(value())}</Text> : value()}
          </View>
        ) : null}
      </>
    );
    const body = twoLines ? (
      <>
        {leadingSlot ? <View class={cx("shrink-0 flex-row items-center", touch ? "h-6" : "h-5")}>{leadingSlot}</View> : null}
        <View class="min-w-0 flex-1 flex-col">
          <View class={cx("min-w-0 flex-row items-center", touch ? "h-6 gap-3" : "h-5 gap-2")}>{firstLine}</View>
          <Slot
            node={props.detail}
            testID={part(props.testID, "detail")}
            class={cx("min-w-0 truncate text-muted-foreground", touch ? TOUCH_META_TEXT : "text-[11px] leading-4")}
          />
        </View>
      </>
    ) : (
      <>
        {leadingSlot}
        {firstLine}
      </>
    );
    const shared = cx(
      "w-full flex-row text-start text-muted-foreground",
      twoLines ? "items-start" : "items-center",
      touch ? cx("min-h-11 gap-3 rounded-xl px-2.5", twoLines && "py-1.5") : cx("gap-2 rounded-md px-1", twoLines ? "py-[3px]" : "h-[1.625rem]"),
      props.class,
    );
    const name = () => {
      const text = label();
      return props.ariaLabel ?? (isText(text) ? String(text) : undefined);
    };
    const row = pressable() ? (
      <TooltipPressable
        testID={props.testID}
        role="button"
        accessibilityLabel={name()}
        accessibilityState={props.expanded === undefined ? undefined : { expanded: props.expanded }}
        onPress={(event) => {
          if (inputModality() !== "keyboard") hint.dismiss();
          props.onClick?.(event);
        }}
        onLayout={press.onLayout}
        hitSlop={press.hitSlop()}
        {...(props.tooltip ? hint.events : {})}
        class={cx(shared, "hover:text-foreground focus-visible:ring-1 focus-visible:ring-interactive-focus-ring transition-colors")}
      >
        {body}
      </TooltipPressable>
    ) : (
      <View testID={props.testID} style={pressPassesThrough ? { pointerEvents: "box-none" } : undefined} focusable={props.tooltip ? true : undefined} {...(props.tooltip ? hint.events : {})} class={shared}>
        {body}
      </View>
    );
    if (!props.tooltip) return row;
    return (
      <Tooltip testID={part(props.testID, "tooltip")} open={hint.open()} content={props.tooltip} side="top" sideOffset={4} delay={300} class={TOOLTIP_CLASS}>
        {row}
      </Tooltip>
    );
  };
}

export type WorkStatusRowActionProps = {
  children: JSX.Element;
  onClick: () => void;
  tone?: Tone;
  disabled?: boolean;
  ariaLabel?: string;
  touch?: boolean;
  testID?: string;
};

export function WorkStatusRowAction(props: WorkStatusRowActionProps) {
  const inTouch = WorkStatusTouch();
  const touch = () => props.touch ?? inTouch;
  return () => {
    const tone = props.tone ?? "default";
    const token = tone === "default" ? null : TONE_TOKEN[tone];
    const button = (
      <TooltipPressable
        testID={props.testID}
        role="button"
        accessibilityLabel={props.ariaLabel ?? (isText(props.children) ? String(props.children) : undefined)}
        accessibilityState={{ disabled: props.disabled === true }}
        disabled={props.disabled}
        onPress={() => props.onClick()}
        class={cx(
          "shrink-0 rounded-full font-medium transition-opacity hover:opacity-80 disabled:opacity-50",
          "items-center justify-center max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9",
          touch() ? PILL_TOUCH_CLASS : PILL_CLASS,
          token ? `bg-${token}/18 text-${token}` : "bg-interactive-hover text-muted-foreground",
        )}
      >
        {isText(props.children) ? <Text>{String(props.children)}</Text> : props.children}
      </TooltipPressable>
    );
    if (!props.ariaLabel) return button;
    return (
      <Tooltip content={props.ariaLabel} side="top" sideOffset={4} delay={300}>
        {button}
      </Tooltip>
    );
  };
}

export type WorkStatusPillProps = {
  children: JSX.Element;
  color?: string;
  background?: string;
  touch?: boolean;
  testID?: string;
};

export function WorkStatusPill(props: WorkStatusPillProps) {
  const inTouch = WorkStatusTouch();
  const touch = () => props.touch ?? inTouch;
  return () => {
    const colorToken = tokenOf(props.color);
    const backgroundClass = props.color ? (tokenOf(props.background) ? `bg-${tokenOf(props.background)}` : mixOf(props.background) ? `bg-${mixOf(props.background)}` : undefined) : undefined;
    const backgroundStyle = props.color && !backgroundClass ? props.background : undefined;
    return (
      <View
        testID={props.testID}
        class={cx("self-center rounded-full font-medium", touch() ? PILL_TOUCH_CLASS : PILL_CLASS, !props.color && "bg-interactive-hover text-muted-foreground", colorToken && `text-${colorToken}`, backgroundClass)}
        style={backgroundStyle ? { backgroundColor: backgroundStyle } : undefined}
      >
        {isText(props.children) ? (
          <Text style={props.color && !colorToken ? { color: props.color } : undefined}>{String(props.children)}</Text>
        ) : (
          props.children
        )}
      </View>
    );
  };
}

export type WorkStatusCalloutProps = {
  children: JSX.Element;
  touch?: boolean;
  testID?: string;
};

export function WorkStatusCallout(props: WorkStatusCalloutProps) {
  const inTouch = WorkStatusTouch();
  const touch = () => props.touch ?? inTouch;
  return () => (
    <View
      testID={props.testID}
      class={cx(
        "flex-row items-center gap-2 bg-status-warning-background font-medium text-status-warning",
        touch() ? `mx-1.5 my-1 rounded-lg px-2.5 py-2 ${TOUCH_LABEL_TEXT}` : "mx-1 mb-1 rounded-md px-2 py-1.5 text-[13px] leading-[19.5px]",
      )}
    >
      <Icon name="alert" class={cx("shrink-0", touch() ? "size-4" : "size-[0.8125rem]")} />
      <Slot node={props.children} testID={part(props.testID, "text")} class="min-w-0 shrink truncate" />
    </View>
  );
}

export type WorkStatusNoteProps = {
  children: JSX.Element;
  truncate?: boolean;
  tooltip?: string;
  touch?: boolean;
  testID?: string;
};

export function WorkStatusNote(props: WorkStatusNoteProps) {
  const inTouch = WorkStatusTouch();
  const touch = () => props.touch ?? inTouch;
  return () => {
    const note = (
      <Slot
        node={props.children}
        testID={props.testID}
        class={cx(
          "text-muted-foreground tabular-nums",
          touch() ? `mb-2 ms-[2.625rem] me-2.5 ${TOUCH_META_TEXT}` : "mx-1 mb-1 text-[11px] leading-4",
          (props.truncate || props.tooltip) && "truncate",
        )}
      />
    );
    if (!props.tooltip) return note;
    return (
      <Tooltip content={props.tooltip} side="top" sideOffset={4} delay={300} class={TOOLTIP_CLASS} triggerClass="flex-col">
        {note}
      </Tooltip>
    );
  };
}
