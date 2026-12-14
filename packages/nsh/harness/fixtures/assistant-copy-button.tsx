import { host, signal, View } from "nsh";

import { AssistantCopyButton } from "../../src/ui/assistant-copy-button";
import { assistantCopyButtonIds, assistantCopyButtonStates } from "../../src/ui/assistant-copy-button.states";
import { probe } from "../probe";

type CopyPhase = "ready" | "no-text" | "unmounted";

export function AssistantCopyButtonFixture() {
  const state = assistantCopyButtonStates.find(({ id }) => id === host.params.state) ?? assistantCopyButtonStates[0];
  const phase = signal<CopyPhase>("ready");
  host.on("assistant-copy.phase", (next) => {
    if (next === "ready" || next === "no-text" || next === "unmounted") phase.set(next);
  });

  const recordCopy = probe("copy-message");
  const recordVisible = probe("copy-visible");
  const recordHidden = probe("copy-hidden");

  return (
    <View testID="fixture" class="relative h-28 w-48 shrink-0 items-center justify-center bg-background antialiased">
      <If when={phase() !== "unmounted"}>
        <AssistantCopyButton
          ids={assistantCopyButtonIds(state.id)}
          hasCopyableText={phase() !== "no-text" && state.hasCopyableText !== false}
          isTouchContext={state.isTouchContext ?? false}
          onCopyMessage={() => {
            recordCopy();
            return Promise.resolve(state.copyResult ?? true);
          }}
          onVisibilityChange={(visible) => (visible ? recordVisible : recordHidden)()}
        />
      </If>
      <View testID="assistant-copy-away" focusable class="absolute start-0 top-0 size-px" />
    </View>
  );
}
