import { Image, Text, computed, createAnimatedValue, effect } from "nsh";

import type { ProjectActionRun } from "@/components/layout/useProjectActionsRunner";
import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type ProjectActionRunIndicatorProps = {
  run: ProjectActionRun | null;
  showIdle?: boolean;
  large?: boolean;
  className?: string;
  testID?: string;
};

export type ProjectActionAgentBadgeProps = {
  run: ProjectActionRun | null;
  startedByAgent?: boolean;
  testID?: string;
};

export function ProjectActionRunIndicator(props: ProjectActionRunIndicatorProps) {
  const waiting = computed(() => {
    const status = props.run?.status;
    return status === "stopping" || status === "waiting-for-preview";
  });
  const rotation = createAnimatedValue(0);
  effect(() => {
    if (!waiting()) return;
    void rotation.keyframes([0, 360], { duration: 1000, easing: "linear", iterations: "infinite" });
    return () => rotation.set(0);
  });

  return () => {
    const { run, showIdle, large, className } = props;
    if (!run && !showIdle) return null;

    const spinning = waiting();
    const name = spinning ? "loader-4" : run ? (large ? "stop-large" : "stop") : "play";
    return (
      <Image
        testID={props.testID}
        src={icons[name]}
        accessibilityElementsHidden
        class={cx("size-4 shrink-0 tint-current", spinning ? "text-status-warning" : run && "text-status-error", className)}
        style={spinning ? { transform: [{ rotate: rotation }] } : undefined}
      />
    );
  };
}

export function ProjectActionAgentBadge(props: ProjectActionAgentBadgeProps) {
  return () => {
    if (!props.run || !props.startedByAgent) return null;

    const title = () => t("projectActions.run.startedByAgent");
    return (
      <Text
        testID={props.testID}
        class="shrink-0 rounded-[4px] bg-surface-subtle px-1 pb-px text-[12px] leading-[12px] text-muted-foreground"
        accessibilityDescription={title()}
        tooltip={<TooltipContent><Text>{title()}</Text></TooltipContent>}
      >
        {t("projectActions.menu.agentBadge")}
      </Text>
    );
  };
}
