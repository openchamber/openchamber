import { host, signal, Text, View } from "nsh";

import { DroppableFolderWrapper } from "../../src/ui/session-folder-dnd";
import { SessionFolderItem } from "../../src/ui/session-folder-item";
import { sessionFolder, sessionFolderItemStates } from "../../src/ui/session-folder-item.states";
import type { SessionFolderItemState } from "../../src/ui/session-folder-item.states";
import { probe } from "../probe";

function Item(props: { state: SessionFolderItemState }) {
  const state = props.state;
  const collapsed = signal(state.isCollapsed);
  const draft = signal(state.name);
  return () => (
    <SessionFolderItem
      testID={`${state.id}-item`}
      folder={sessionFolder(state)}
      sessions={state.sessions}
      isCollapsed={collapsed()}
      depth={state.depth}
      projectLabel={state.projectLabel}
      collapsedActivityState={state.activity}
      alwaysShowActions={state.alwaysShowActions}
      isDropTarget={state.isDropTarget}
      canExpand={state.canExpand}
      archivedBucket={state.archivedBucket}
      isRenaming={state.isRenaming}
      renameDraft={draft()}
      onRenameDraftChange={(value) => draft.set(value)}
      onRenameSave={probe(`${state.id}:rename-save`)}
      onRenameCancel={probe(`${state.id}:rename-cancel`)}
      onToggle={() => {
        probe(`${state.id}:toggle`)();
        collapsed.set(!collapsed());
      }}
      onRename={(name) => probe(`${state.id}:rename:${name}`)()}
      onDelete={probe(`${state.id}:delete`)}
      onNewSession={state.withNewSession ? probe(`${state.id}:new-session`) : undefined}
    >
      <View class="ps-8">
        {state.sessions.map((session) => (
          <Text class="py-1 text-[13.5px] leading-[20px] text-foreground">{session}</Text>
        ))}
      </View>
    </SessionFolderItem>
  );
}

function UpdatingItem() {
  const row = signal({ folder: { id: "updating", name: "Design reviews", sessionIds: ["a"], createdAt: 0 }, sessions: ["a"] });
  const update = () => {
    const sessions = [...row().sessions, "b"];
    row.set({ folder: { ...row().folder, sessionIds: sessions }, sessions });
  };
  return (
    <View testID="fixture" class="bg-background p-4" style={{ width: 280 }}>
      <View testID="update" role="button" class="h-6" onPress={update} />
      <DroppableFolderWrapper folderId={row().folder.id} scopeKey="scope" ownerKey={null}>
        {(ref, over) => (
          <SessionFolderItem
            testID="updating"
            folder={row().folder}
            sessions={row().sessions}
            isCollapsed
            isDropTarget={over}
            droppableRef={ref}
            onToggle={probe("updating:toggle")}
            onRename={(name) => probe(`updating:rename:${name}`)()}
            onDelete={probe("updating:delete")}
          />
        )}
      </DroppableFolderWrapper>
    </View>
  );
}

export function SessionFolderItemFixture() {
  if (host.params.updating === "true") return <UpdatingItem />;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sessionFolderItemStates.map((state) => (
        <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
          <Item state={state} />
        </View>
      ))}
    </View>
  );
}
