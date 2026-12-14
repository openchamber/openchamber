import { signal, View } from "nsh";

import type { SessionTreeMoveIntent } from "@/lib/worktrees/sessionWorktreeMove";

import { SessionFolderMissingRow } from "../../src/ui/session-folder-missing-row";
import { folderMissingStates, localCheckout, missingSession } from "../../src/ui/session-folder-missing-row.states";
import { probe } from "../probe";

function MissingCase({ state }: { state: typeof folderMissingStates[number] }) {
  const pending = signal(false);
  const root = missingSession(state.id, state.directory);
  const child = missingSession(`${state.id}-child`, state.directory, root.id);
  const id = `folder-missing-${state.id}`;
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, direction: "rtl" in state ? "rtl" : "ltr" }}>
      <SessionFolderMissingRow testID={id} sessionId={root.id} directory={state.directory} busy={state.busy}
        machineName={"machine" in state ? state.machine : undefined}
        moveHost={{
          nodeId: "nodeId" in state ? state.nodeId : null,
          machineCheckout: "checkout" in state ? state.checkout : null,
          get movePending() { return pending(); },
          readSession: (id: string) => id === root.id ? root : undefined,
          moveDescendants: () => [child],
          requestProjectMove: (intent: Omit<Extract<SessionTreeMoveIntent, { kind: "project" }>, "messages">) => {
            pending.set(true);
            probe(`move:${intent.root.id}:${intent.descendants[0]?.id}:${intent.sourceDirectory}:${intent.projectDirectory}`)();
          },
          dialogProps: { testID: `${id}-dialog`, projectsInSidebarOrder: [{ id: "fixture", path: localCheckout, displayName: "Fixture", displayPath: localCheckout }] },
        }} />
    </View>
  );
}

export function SessionFolderMissingRowFixture() {
  return <View testID="fixture" class="self-start gap-3 bg-background p-4">
    {folderMissingStates.map((state) => <MissingCase state={state} />)}
  </View>;
}
