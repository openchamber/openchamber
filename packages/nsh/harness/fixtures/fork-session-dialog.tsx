import { host, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { ForkSessionDialog } from "../../src/ui/fork-session-dialog";
import { FORK_SESSION_DIALOG_ID, FORK_SESSION_FRAME, FORK_SESSION_PROJECT, forkSessionSeed } from "../../src/ui/fork-session-dialog.states";
import { probe } from "../probe";

export function ForkSessionDialogFixture() {
  useConfigStore.setState(JSON.parse(JSON.stringify(forkSessionSeed)));
  if (host.params.model === "mini") useConfigStore.setState({ currentModelId: "gpt-5.5-mini", currentVariant: undefined });
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={FORK_SESSION_FRAME}>
      <ForkSessionDialog
        testID={FORK_SESSION_DIALOG_ID}
        open
        onOpenChange={(open) => probe(`onOpenChange:${open}`)()}
        projectDirectory={FORK_SESSION_PROJECT}
        sourceSessionId={null}
        worktreeProjectDirectory={FORK_SESSION_PROJECT}
        canCreateWorktree
        submitting={host.params.submitting === "true"}
        isVSCodeRuntime={host.params.vscode === "true"}
        onConfirm={(execution) => {
          probe(`confirm:${execution.providerID}/${execution.modelID}:${execution.variant}:${execution.agent}:${execution.runAsGoal === true}`)();
          probe(`worktree:${execution.createWorktree === true}`)();
          probe(`instructions:${execution.instructions}`)();
        }}
      />
    </View>
  );
}
