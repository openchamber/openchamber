import { cleanup, host, keymap, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { SessionGoalDialog } from "../../src/ui/session-goal-dialog";
import { goalFixtureDirectory, sessionGoalDialogState } from "../../src/ui/session-goal-dialog.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function SessionGoalDialogFixture() {
  const state = sessionGoalDialogState(String(host.params.state ?? host.params.unit));
  const localized = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((shown) => localized.set(shown));
  const open = signal(state.props.open);
  const goal = signal(state.props.goal);
  const objectiveContent = signal(state.props.objectiveContent);
  const id = state.id;
  const opened = probe(`${id}:open`);
  const closed = probe(`${id}:close`);
  const saved = probe(`${id}:save`);
  const cleared = probe(`${id}:clear`);
  const updateUsage = () => {
    const current = goal();
    if (current) goal.set({ ...current, tokensUsed: current.tokensUsed + 100, turnsUsed: current.turnsUsed + 1 });
  };
  const replaceGoal = () => {
    const current = goal();
    if (current) goal.set({ ...current, id: "goal-2", objective: "Their goal", tokensUsed: 0, turnsUsed: 0 });
  };
  const finishFile = () => objectiveContent.set("The objective has arrived.");
  let finishPending: () => void = () => undefined;
  cleanup(host.on("goal-dialog:usage", updateUsage));
  cleanup(host.on("goal-dialog:replace", replaceGoal));
  cleanup(host.on("goal-dialog:file", finishFile));
  cleanup(host.on("goal-dialog:finish", () => finishPending()));
  cleanup(keymap.bind({ "alt+shift+u": updateUsage, "alt+shift+r": replaceGoal, "alt+shift+f": finishFile }, { when: "always", overFocused: true }));

  const finish = async () => {
    if (state.action === "error") throw new Error("Fixture rejected the goal update");
    if (state.action === "pending") await new Promise<void>((resolve) => { finishPending = resolve; });
  };
  const changeOpen = (next: boolean) => {
    (next ? opened : closed)();
    open.set(next);
  };

  return (
    <View testID="fixture" class="flex-1 w-full bg-background antialiased" style={{ direction: state.direction }}>
      {!localized() || open() ? null : (
        <View
          testID={`${id}-open`}
          role="button"
          accessibilityLabel={t("chat.goal.button.manageAria")}
          class="absolute top-4 start-4 h-8 w-40"
          onPress={() => changeOpen(true)}
        />
      )}
      {localized() ? (
        <SessionGoalDialog
          testID={id}
          open={open()}
          onOpenChange={changeOpen}
          sessionId={id}
          directory={goalFixtureDirectory}
          goal={goal()}
          goalCheckAvailable={state.props.goalCheckAvailable}
          objectiveContent={objectiveContent()}
          isMobile={state.props.isMobile}
          setSessionGoal={async (sessionId, directory, input, existing) => {
            saved();
            probe(`${id}:save:${sessionId}:${directory}:${input.objective}:${input.tokenBudget}:${existing?.id ?? ""}`)();
            await finish();
          }}
          clearSessionGoal={async (sessionId, directory) => {
            cleared();
            probe(`${id}:clear:${sessionId}:${directory}`)();
            await finish();
          }}
        />
      ) : null}
      {state.action === "error" ? (
        <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": `${id}-toast` }} />
      ) : null}
    </View>
  );
}
