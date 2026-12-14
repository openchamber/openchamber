import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MoveSessionToMachineDialog } from "../../src/ui/move-session-to-machine-dialog";
import { moveFixtureState, movedSession, moveRejected } from "../../src/ui/move-session-to-machine-dialog.states";
import { probe } from "../probe";

export { moveSessionToMachineDialogVariants } from "../../src/ui/move-session-to-machine-dialog.states";

export function MoveSessionToMachineDialogFixture() {
  const state = moveFixtureState(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.locale === "en");
  const open = signal(true);
  const moved = signal(false);
  let moves = 0;
  if (!ready()) void showLocale(state.locale).then(ready.set);

  return (
    <View testID="fixture" class="flex-1 w-full bg-background" style={{ direction: state.direction }}>
      {ready() && open() ? (
        <MoveSessionToMachineDialog
          {...state.props}
          testID={state.id}
          machineName={state.machineName}
          sheet={state.sheet}
          planSessionMove={async (machineId, sessionId, source) => {
            probe(`plan:${machineId}:${sessionId}:${source ?? ""}`)();
            if (state.planError === "unknown") return { ok: false, error: {} };
            if (state.planError === "session_waiting_shared_page") {
              return { ok: false, error: { code: state.planError, messageKey: "machineWork.move.waitingSharedPage" } };
            }
            if (state.planError === "target_changed") return { ok: false, error: { code: state.planError, message: moveRejected } };
            if (state.planError) return { ok: false, error: { code: state.planError } };
            return state.plan ? { ok: true, value: state.plan } : new Promise(() => {});
          }}
          moveSessionToMachine={async (machineId, sessionId, source, { projectDirectory, push }) => {
            probe("move")();
            probe(`move:${machineId}:${sessionId}:${source ?? ""}:${projectDirectory}:${push}`)();
            moves += 1;
            if (state.move === "pending") return new Promise(() => {});
            if (state.move === "fail-once" && moves === 1) {
              return { ok: false, error: { code: "session_waiting_shared_page", messageKey: "machineWork.move.waitingSharedPage" } };
            }
            return { ok: true, value: movedSession(projectDirectory, push) };
          }}
          onClose={() => {
            probe("close")();
            open.set(false);
          }}
          setCurrentSession={(sessionId, key, { confirmedDirectory }) => {
            probe("current-session")();
            probe(`current-session:${sessionId}:${key}:${confirmedDirectory}`)();
            moved.set(true);
          }}
        />
      ) : null}
      {!open() ? <View testID={`${state.id}-closed`} class="size-px" /> : null}
      {moved() ? <View testID={`${state.id}-moved`} class="size-px" /> : null}
    </View>
  );
}
