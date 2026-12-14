import { host, platform, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { RevertedMessagesStrip } from "../../src/ui/reverted-messages-strip";
import { revertedBoundaryOf, revertedMessagesStripStates, revertedPromptID } from "../../src/ui/reverted-messages-strip.states";
import type { RevertedMessagesStripState, RevertedPrompt } from "../../src/ui/reverted-messages-strip.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function preview(prompt: RevertedPrompt) {
  switch (prompt.kind) {
    case "quote":
      return `${t("chat.message.context.chatQuote")}: ${prompt.value}`;
    case "file":
      return `[${prompt.value.split("/").at(-1)}]`;
    case "empty":
      return undefined;
    default:
      return prompt.value;
  }
}

function Frame({ state }: { state: RevertedMessagesStripState }) {
  const { id, width, direction, prompts } = state;
  const boundary = signal(revertedBoundaryOf(state));
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <RevertedMessagesStrip
        testID={id}
        sessionId={id}
        directory="/reverted-strip"
        revertMessageID={boundary()}
        items={prompts.map((prompt, index) => ({ id: revertedPromptID(index), text: preview(prompt) }))}
        takenBack={state.takenBack}
        defaultExpanded={state.expanded}
        restoring={state.restore === "pending"}
        onExpandedChange={(open) => probe(`${id}:${open ? "open" : "close"}`)()}
        clearStagedRevert={async (sessionId) => {
          probe(`${sessionId}:restore`)();
          if (state.restore === "fail") throw new Error("Fixture restore failed");
          if (host.params.holdRestore === "true") return new Promise<void>(() => undefined);
          boundary.set(undefined);
        }}
      />
    </View>
  );
}

export function RevertedMessagesStripFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = revertedMessagesStripStates.find(({ id }) => id === host.params.state);
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background px-4 pb-4 pt-12 text-foreground">
      {(selected ? [selected] : revertedMessagesStripStates).map((state) => <Frame state={state} />)}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": "reverted-messages-strip-error-toast" }} />
    </View>
  );
}
