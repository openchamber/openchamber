import { computed, effect, keymap, signal, Text, View } from "nsh";
import type { GestureResponderEvent } from "nsh";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { useMarkOverRowPreview } from "./row-preview";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";

const PRESENTATION = {
  running: { icon: "circle", colorClass: "text-status-info", labelKey: "sessions.sidebar.session.status.active" },
  workflow: { icon: "flow-chart", colorClass: "text-status-info", labelKey: "sessions.sidebar.session.status.workflowRunning" },
  subagent: { icon: "robot-2", colorClass: "text-status-info", labelKey: "sessions.sidebar.session.status.backgroundSubagent" },
  shell: { icon: "terminal", colorClass: "text-status-info", labelKey: "sessions.sidebar.session.status.backgroundCommand" },
  image: { icon: "image", colorClass: "text-status-info", labelKey: "sessions.sidebar.session.status.backgroundImage" },
  pullRequest: { icon: "circle", colorClass: "text-status-info", labelKey: "sessions.sidebar.session.status.waitingOnPullRequest" },
  extensionWait: { icon: "timer", colorClass: "text-status-info", labelKey: "sessions.sidebar.session.status.waitingOnExtension" },
  failed: { icon: "error-warning", colorClass: "text-status-error", labelKey: "sessions.sidebar.session.status.failed" },
  unread: { icon: "checkbox-circle", colorClass: "text-status-success", labelKey: "sessions.sidebar.session.status.unread" },
} as const satisfies Record<string, { icon: IconName; colorClass: string; labelKey: string }>;

export type SessionActivityIndicatorProps = {
  state: keyof typeof PRESENTATION;
  className?: string;
  runningClassName?: string;
  tooltip?: boolean;
  animatedActivityIndicators?: boolean;
  testID?: string;
};

export function SessionActivityIndicator(props: SessionActivityIndicatorProps) {
  const presentation = computed(() => PRESENTATION[props.state]);
  const label = () => t(presentation().labelKey);
  const running = () => props.state !== "unread" && props.state !== "failed";
  const animated = computed(() => running() && props.animatedActivityIndicators === true);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const overPreview = useMarkOverRowPreview();
  const hoverOpen = signal(false);
  const touchOpen = signal(false);
  const dismissed = signal(false);
  let start: { x: number; y: number; identifier: number } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const cancelHold = () => {
    clearTimeout(holdTimer);
    start = undefined;
  };
  const touchStart = (event: GestureResponderEvent) => {
    if (event.pointerType === "mouse" || start) return;
    clearTimeout(closeTimer);
    start = { x: event.pageX, y: event.pageY, identifier: event.identifier };
    holdTimer = setTimeout(() => touchOpen.set(true), 600);
  };
  const touchMove = (event: GestureResponderEvent) => {
    if (start?.identifier !== event.identifier) return;
    if (Math.abs(event.pageX - start.x) > 10 || Math.abs(event.pageY - start.y) > 10) {
      clearTimeout(holdTimer);
    }
  };
  const touchEnd = (event: GestureResponderEvent) => {
    if (start?.identifier !== event.identifier) return;
    cancelHold();
    if (touchOpen()) closeTimer = setTimeout(() => touchOpen.set(false), 1600);
  };
  effect(() => {
    if (!props.tooltip) return;
    return () => {
      cancelHold();
      clearTimeout(closeTimer);
      touchOpen.set(false);
      hoverOpen.set(false);
      dismissed.set(false);
    };
  });
  effect(() => {
    if (!props.tooltip || (!touchOpen() && !hoverOpen())) return;
    return keymap.bind("escape", () => {
      cancelHold();
      clearTimeout(closeTimer);
      dismissed.set(hoverOpen());
      hoverOpen.set(false);
      touchOpen.set(false);
    }, { when: "always", overFocused: true });
  });
  const iconClass = () => cx(
    "size-3",
    presentation().colorClass,
    running() && props.runningClassName?.replace(/(^|\s)waiting-dim(?=\s|$)/g, "$1opacity-40 motion-reduce:opacity-100"),
  );

  return (
    <View
      testID={props.testID}
      class={cx("flex-row shrink-0 items-center justify-center", props.className)}
      accessible
      accessibilityLabel={label()}
      focusable={false}
      onMouseEnter={overPreview.onMouseEnter}
      onMouseLeave={(event) => {
        overPreview.onMouseLeave?.(event);
        if (props.tooltip) dismissed.set(false);
      }}
      onTouchStart={props.tooltip ? touchStart : undefined}
      onTouchMove={props.tooltip ? touchMove : undefined}
      onTouchEnd={props.tooltip ? touchEnd : undefined}
      onTouchCancel={props.tooltip ? touchEnd : undefined}
      tooltip={props.tooltip ? (
        <TooltipContent
          side="top"
          sideOffset={6}
          testID={id("tooltip")}
          open={touchOpen() || hoverOpen()}
          onOpenChange={(open) => {
            if (!touchOpen() && !dismissed()) hoverOpen.set(open);
          }}
        >
          <Text>{label()}</Text>
        </TooltipContent>
      ) : (
        <TooltipContent delay={500}><Text>{label()}</Text></TooltipContent>
      )}
    >
      {animated()
        ? <Spinner testID={id("spinner")} class="size-3 text-status-info" />
        : <Icon testID={id(presentation().icon)} name={presentation().icon} class={iconClass()} />}
    </View>
  );
}
