import { effect, host, keymap, signal, View } from "nsh";

import { SourceBoardChecksDialog } from "../../src/ui/source-board-checks-dialog";
import { checkContext, checkPull, checksDialogState } from "../../src/ui/source-board-checks-dialog.states";
import { probe } from "../probe";

export function SourceBoardChecksDialogFixture() {
  const state = checksDialogState(String(host.params.state ?? ""));
  const open = signal(state.open);
  const ci = signal(state.ci);
  const pull = checkPull(state.number);
  let tick: (() => void) | undefined;
  let index = 0;
  effect(() => keymap.bind("f9", () => {
    const refresh = tick;
    if (!refresh) return;
    const next = state.next?.[index++];
    if (next !== undefined) ci.set(next);
    refresh();
  }, { when: "always", overFocused: true }));
  return () => (
    <View testID="fixture" class="h-[640px] w-[720px] bg-background text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <SourceBoardChecksDialog testID={state.id} pull={pull} context={checkContext} open={open()} onOpenChange={(next) => { open.set(next); probe(`open:${next}`)(); }}
        entry={{ result: state.loading ? null : { ci: ci() }, hasCIDetails: !state.loading, isLoading: state.loading, error: state.error ?? null }}
        ensure={(context, number, request) => probe(`ensure:${context.repositoryId}:${number}:${request.project.owner}/${request.project.name}:${request.includeCIDetails}:${request.force}`)()}
        scheduleRefresh={(callback, ms) => { tick = callback; probe(`schedule:${ms}`)(); return () => { tick = undefined; probe("unschedule")(); }; }}
        onAttachFailed={state.attach ? (runs) => probe(`attach:${runs.map((run) => run.id).join(",")}`)() : undefined} />
    </View>
  );
}
