import { View } from "nsh";

import { RunLaneCard } from "../../src/ui/run-lane-card";
import { runLaneCardStates } from "../../src/ui/run-lane-card.states";
import { probe } from "../probe";

export function RunLaneCardFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {runLaneCardStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, direction: state.direction }}>
          <RunLaneCard
            testID={state.id}
            session={state.session}
            providerID="anthropic"
            modelLabel={state.modelLabel}
            variantLabel={state.variantLabel}
            isFusion={state.isFusion}
            busy={state.busy}
            status={state.status}
            unread={state.unread}
            summary={state.summary}
            fuseSource={state.fuseSource}
            hasWorktree={state.hasWorktree}
            onToggleFuseSource={probe(`${state.id}-toggle`)}
            onKeep={state.keep ? probe(`${state.id}-keep`) : undefined}
            onDetach={probe(`${state.id}-detach`)}
            onArchive={probe(`${state.id}-archive`)}
            actionsDisabled={false}
            onOpenChat={probe(`${state.id}-chat`)}
            onOpenDiff={probe(`${state.id}-diff`)}
          />
        </View>
      ))}
    </View>
  );
}
