import { signal, Text, untracked } from "nsh";

import type { SessionGoalPayload, SessionGoalStatus } from "@/lib/sessionGoalMetadata";

import { Icon } from "./icon";
import { SessionGoalDialog, type SessionGoalDialogProps } from "./session-goal-dialog";
import { plainToast as toast } from "./toast";
import { WorkStatusRow, WorkStatusRowAction } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";
import { t } from "../lib/i18n";

const STATUS_COLOR_CLASS = {
  active: "text-status-info",
  paused: "text-surface-muted-foreground",
  blocked: "text-status-warning",
  budgetLimited: "text-status-warning",
  complete: "text-status-success",
} satisfies Record<SessionGoalStatus, string>;

export type SessionGoalState = { goal: SessionGoalPayload | null; enabled: boolean };

export type WorkStatusGoalRowProps = Pick<SessionGoalDialogProps, "objectiveContent" | "goalCheckAvailable" | "setSessionGoal" | "clearSessionGoal"> & {
  sessionId: string | null;
  directory: string | null;
  sessionGoal?: SessionGoalState;
  onSetGoalStatus?: (sessionId: string, directory: string | undefined, status: "active" | "paused") => Promise<void>;
  testID?: string;
};

export function WorkStatusGoalRow(props: WorkStatusGoalRowProps) {
  const touch = WorkStatusTouch();
  const dialogOpen = signal(false);
  const busy = signal(false);
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const toggleStatus = async (next: "active" | "paused") => {
    const sessionId = props.sessionId;
    if (!sessionId || untracked(busy) || !props.onSetGoalStatus) return;
    busy.set(true);
    try {
      await props.onSetGoalStatus(sessionId, props.directory ?? undefined, next);
    } catch {
      toast.error(t("chat.workStatus.goal.updateFailed"));
    } finally {
      busy.set(false);
    }
  };

  return () => {
    const state = props.sessionGoal ?? { goal: null, enabled: false };
    const goal = state.goal;
    const sessionId = props.sessionId;
    if (!state.enabled || !goal || !sessionId) return null;
    const objective = goal.objectiveFile ? props.objectiveContent?.trim() : goal.objective?.trim();
    if (!objective && !goal.objectiveFile) return null;
    const canPause = goal.status === "active";
    const canResume = goal.status === "paused" || goal.status === "blocked" || goal.status === "budgetLimited";
    const actionLabel = canPause ? t("chat.workStatus.goal.pause") : t("chat.workStatus.goal.resume");
    return (
      <>
        <WorkStatusRow
          testID={props.testID}
          leading={
            <Icon
              testID={partID("icon")}
              name={goal?.status ? "target-fill" : "target"}
              class={`${touch ? "size-4" : "size-[0.8125rem]"} shrink-0 ${goal?.status ? STATUS_COLOR_CLASS[goal.status] : ""}`}
            />
          }
          label={objective || t("chat.goal.dialog.titleManage")}
          labelDir="auto"
          onClick={() => dialogOpen.set(true)}
          ariaLabel={t("chat.workStatus.goal.open")}
          value={
            canPause || canResume ? (
              <WorkStatusRowAction
                testID={partID("action")}
                tone={canPause ? "info" : "warning"}
                disabled={busy()}
                ariaLabel={actionLabel}
                onClick={() => void toggleStatus(canPause ? "paused" : "active")}
              >
                <Text>{actionLabel}</Text>
              </WorkStatusRowAction>
            ) : undefined
          }
        />
        <SessionGoalDialog
          open={dialogOpen()}
          onOpenChange={(open: boolean) => dialogOpen.set(open)}
          sessionId={sessionId}
          directory={props.directory ?? undefined}
          goal={goal}
          objectiveContent={props.objectiveContent}
          goalCheckAvailable={props.goalCheckAvailable}
          setSessionGoal={props.setSessionGoal}
          clearSessionGoal={props.clearSessionGoal}
        />
      </>
    );
  };
}
