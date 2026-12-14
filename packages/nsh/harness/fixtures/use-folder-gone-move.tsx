import { signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Icon } from "../../src/ui/icon";
import { Tooltip } from "../../src/ui/tooltip";
import { useFolderGoneMove } from "../../src/ui/use-folder-gone-move";
import { folderGoneChild, folderGoneMoveStates, folderGoneRoot, goneDestination, goneSession } from "../../src/ui/use-folder-gone-move.states";
import { probe } from "../probe";

function MoveCase({ state }: { state: (typeof folderGoneMoveStates)[number] }) {
  const pending = signal(false);
  const id = `folder-gone-${state.id}`;
  const move = useFolderGoneMove(state.sessionId, state.directory, {
    nodeId: "nodeId" in state ? state.nodeId : null,
    machineCheckout: "checkout" in state ? state.checkout : null,
    get movePending() { return pending(); },
    readSession: (sessionId) => {
      if (sessionId === "missing-session") return undefined;
      return sessionId === folderGoneRoot.id ? folderGoneRoot : goneSession(sessionId, state.directory);
    },
    moveDescendants: (root) => root.id === folderGoneRoot.id ? [folderGoneChild] : [],
    requestProjectMove: ({ root, descendants, sourceDirectory, projectDirectory }) => {
      pending.set(true);
      probe(`${root.id}:${descendants.map((child) => child.id).join(",")}:${sourceDirectory}:${projectDirectory}`)();
    },
    dialogProps: {
      testID: `${id}-dialog`,
      projectsInSidebarOrder: [{ id: "project", path: goneDestination, displayName: "Destination", displayPath: "~/project" }],
    },
  });
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, height: 54, direction: "rtl" in state ? "rtl" : "ltr" }} class="flex-row items-center px-3">
      {move.run ? (
        <Tooltip triggerTestID={`${id}-trigger`} content={<Text>{t("contextTooltips.chat.moveSession")}</Text>}>
          <Button
            testID={`${id}-action`}
            variant="ghost"
            size="sm"
            disabled={move.moving}
            class="-my-1.5 shrink-0 text-primary-base/80 hover:bg-transparent hover:text-primary-base"
            accessibilityLabel={move.label}
            onPress={() => move.run?.()}
          >
            {move.moving ? <Icon name="loader-4" class="size-3 animate-spin" /> : null}
            <Text>{move.label}</Text>
          </Button>
        </Tooltip>
      ) : null}
      {move.dialog}
    </View>
  );
}

export function UseFolderGoneMoveFixture() {
  return (
    <View testID="fixture" class="w-[1060px] self-start flex-row flex-wrap gap-3 bg-background p-4">
      {folderGoneMoveStates.map((state) => <MoveCase state={state} />)}
    </View>
  );
}
