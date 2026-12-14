import { View } from "nsh";

import { ReferenceBranchRow } from "../../src/ui/reference-branch-row";
import { referenceBranchContext, referenceBranchRowStates } from "../../src/ui/reference-branch-row.states";
import { probe } from "../probe";

export function ReferenceBranchRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {referenceBranchRowStates.map((state) => (
        <View testID={state.id} class="flex-row items-center gap-x-4" style={{ width: state.width, direction: state.direction }}>
          <ReferenceBranchRow
            testID={`${state.id}-row`}
            reference={state.reference}
            branchHeads={state.branchHeads}
            directory={state.directory}
            branchWriteAccess={state.branchWriteAccess}
            onChanged={state.withOnChanged ? async () => probe(`${state.id}:changed`)() : undefined}
            descriptor={state.descriptor}
            readContext={state.bound && state.directory ? referenceBranchContext(state.directory, state.reference.provider) : null}
          />
        </View>
      ))}
    </View>
  );
}
