import { signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { useComposerRows } from "../../src/ui/use-composer-rows";
import { composerRowsDependencyFixture, composerRowsStates } from "../../src/ui/use-composer-rows.states";
import { probe } from "../probe";

function Frame({ frame }: { frame: (typeof composerRowsStates)[number] }) {
  const { id, options } = frame;
  const deps = composerRowsDependencyFixture(frame);
  const pending = signal(deps.sendAvailability.pendingFirstSend);
  const rows = useComposerRows({
    ...deps,
    testID: id,
    worktreeSetupPending: options.setup,
    sessionSuggestion: options.suggestion ? "Continue the review" : undefined,
    sendAvailability: {
      ...deps.sendAvailability,
      get pendingFirstSend() { return pending(); },
    },
    draftText: { setMessage: (text) => probe(`${id}:suggest:${text}`)() },
    editorState: { composerRef: { current: { focus: probe(`${id}:focus`) } } },
    mobileShell: { ...deps.mobileShell, mobileShell: { ...deps.mobileShell.mobileShell, expand: probe(`${id}:expand`) } },
    sessionLifecycle: { ...deps.sessionLifecycle, handleOpenMobilePanel: (panel) => probe(`${id}:panel:${panel}`)() },
    sessionScope: { ...deps.sessionScope, setReviewDialogOpen: (open) => probe(`${id}:review:${open}`)() },
  });
  return (
    <View testID={`${id}-frame`} style={{ width: frame.width, direction: frame.direction }} class="flex-col">
      {options.creating ? <Button size="xs" testID={`${id}-complete`} label="Finish fixture send" onPress={() => pending.set({ draftId: 1, sessionCreated: true })} /> : null}
      <View testID={id} class="flex-col">
        {rows.composerTopRows}
        {rows.contextRows}
        {rows.mobileModelAgentRow}
      </View>
    </View>
  );
}

export function UseComposerRowsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {composerRowsStates.map((frame) => <Frame frame={frame} />)}
    </View>
  );
}
