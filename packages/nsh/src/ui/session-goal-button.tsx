import { computed, signal, Text } from "nsh";

import { SESSION_GOAL_OBJECTIVE_CHAR_LIMIT } from "@/lib/sessionGoalMetadata";
import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";
import { sessionGoalStatusColor } from "@/lib/sessionGoalPresentation";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Icon } from "./icon";
import { KeepFieldFocus } from "./keep-field-focus";
import { SessionGoalDialog, type SessionGoalDialogProps } from "./session-goal-dialog";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type SessionGoalButtonProps = Pick<SessionGoalDialogProps, "objectiveContent" | "setSessionGoal" | "clearSessionGoal" | "isMobile"> & {
  sessionId: string | null;
  directory?: string;
  draftOpen?: boolean;
  footerIconButtonClass: string;
  iconSizeClass: string;
  withTooltip?: boolean;
  goal?: SessionGoalPayload | null;
  goalCheckAvailable?: boolean;
  armed?: boolean;
  onArmedChange?: (armed: boolean) => void;
  vscodeRuntime?: boolean;
  testID?: string;
};

export type SessionGoalObjectiveCounterProps = {
  length: number;
  armed?: boolean;
  testID?: string;
};

const tokenClass = (cssVar: string | undefined) => {
  const token = cssVar?.match(/^var\(--(.+)\)$/)?.[1];
  return token ? `text-${token}` : "";
};

export function SessionGoalButton(props: SessionGoalButtonProps) {
  const enabled = select(useUIStore, (state) => state.sessionGoalEnabled);
  const ownArmed = signal(false);
  const armed = () => props.armed ?? ownArmed();
  const setArmed = (next: boolean) => {
    if (props.armed === undefined) ownArmed.set(next);
    props.onArmedChange?.(next);
  };
  const dialogOpen = signal(false);
  const goal = () => props.goal ?? null;
  const canCheck = () => props.goalCheckAvailable ?? true;
  const cannotCheck = () => !canCheck() && !goal();
  const hidden = computed(() => props.vscodeRuntime === true || !enabled() || (!props.sessionId && props.draftOpen !== true));

  const liveGoal = () => {
    const current = goal();
    return current && current.status !== "complete" ? current : null;
  };
  const isEngaged = () => armed() || Boolean(liveGoal());
  const colorClass = () => {
    const current = goal();
    return tokenClass(current ? sessionGoalStatusColor[current.status] : armed() ? "var(--status-info)" : undefined);
  };

  const label = () =>
    goal()
      ? t("chat.goal.button.manageAria")
      : cannotCheck()
        ? t("chat.goal.button.noSmallModel")
        : armed()
          ? t("chat.goal.button.disarmAria")
          : t("chat.goal.button.armAria");

  const handlePress = () => {
    if (goal()) {
      dialogOpen.set(true);
      return;
    }
    if (cannotCheck()) {
      snapshot(useUIStore).openSettingsAt("sessions", "sessions.small-model");
      return;
    }
    setArmed(!armed());
  };

  const button = () => (
    <KeepFieldFocus off={Boolean(goal())}>
      <TooltipPressable
        testID={props.testID}
        role="button"
        accessibilityLabel={label()}
        accessibilityState={{ selected: isEngaged() }}
        onPress={handlePress}
        class={`${props.footerIconButtonClass} ${cannotCheck() ? "opacity-50" : ""} ${colorClass()}`}
      >
        {isEngaged() || goal() ? (
          <Icon name="target-fill" class={`${props.iconSizeClass} text-current`} />
        ) : (
          <Icon name="target" class={`${props.iconSizeClass} text-current`} />
        )}
      </TooltipPressable>
    </KeepFieldFocus>
  );

  return (
    <>
      {hidden() ? null : props.withTooltip ? (
        <Tooltip side="top" sideOffset={6} content={<Text>{label()}</Text>}>
          {button()}
        </Tooltip>
      ) : (
        button()
      )}
      {!hidden() && props.sessionId ? (
        <SessionGoalDialog
          open={dialogOpen()}
          onOpenChange={(open: boolean) => dialogOpen.set(open)}
          sessionId={props.sessionId}
          directory={props.directory}
          isMobile={props.isMobile}
          goal={goal()}
          objectiveContent={props.objectiveContent}
          goalCheckAvailable={canCheck()}
          setSessionGoal={props.setSessionGoal}
          clearSessionGoal={props.clearSessionGoal}
        />
      ) : null}
    </>
  );
}

export function SessionGoalObjectiveCounter(props: SessionGoalObjectiveCounterProps) {
  const over = () => props.length > SESSION_GOAL_OBJECTIVE_CHAR_LIMIT;
  return (
    <>
      {props.armed !== true || props.length === 0 ? null : (
        <Text
          testID={props.testID}
          accessibilityLabel={t("chat.goal.counter.aria")}
          class={`shrink-0 self-center text-[12px] leading-[17px] tabular-nums ${over() ? "text-status-error" : "text-muted-foreground"}`}
        >
          {`${props.length}/${SESSION_GOAL_OBJECTIVE_CHAR_LIMIT}`}
        </Text>
      )}
    </>
  );
}
