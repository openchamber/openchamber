import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { SessionGoalRow } from "../../src/ui/session-goal-row";
import type { SessionGoalRowProps } from "../../src/ui/session-goal-row";
import { sessionGoalRowStates } from "../../src/ui/session-goal-row.states";
import type { SessionGoalRowState } from "../../src/ui/session-goal-row.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function GoalFrame({ state }: { state: SessionGoalRowState }) {
  const { id, width, direction, props, actionResult } = state;
  const goal = signal(props.goal);
  const activity = signal(props.waitingForSubagents ? "child" : "");

  if (id === "session-goal-row-evaluating") {
    host.on("session-goal-row:activity", (change) => activity.set(String(change)));
  }

  const setStatus: NonNullable<SessionGoalRowProps["setSessionGoalStatus"]> = async (sessionId, directory, next) => {
    probe(`${id}:${sessionId}:${directory}:${next}`)();
    if (actionResult === "failure") throw new Error("Goal write failed");
    if (actionResult === "pending") return new Promise<void>(() => {});
    const current = goal();
    if (current) goal.set({ ...current, status: next });
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SessionGoalRow
        {...props}
        testID={id}
        goal={goal()}
        enabled={host.params.goalsDisabled === "true" ? false : props.enabled}
        waitingForSubagents={activity() === "child"}
        setSessionGoalStatus={setStatus}
      />
    </View>
  );
}

export function SessionGoalRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("fr");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-4 pt-12 pb-4 text-foreground antialiased">
      {locale() === "fr" ? sessionGoalRowStates.map((state) => <GoalFrame state={state} />) : null}
      <Toaster
        closeLabel={t("dialog.common.actions.close")}
        testIDs={{ "toast-1": "session-goal-row-action-failed" }}
      />
    </View>
  );
}
